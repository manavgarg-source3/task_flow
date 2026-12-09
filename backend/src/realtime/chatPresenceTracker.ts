import { UserRole } from '@prisma/client';
import { prisma } from '../database/prisma';

export const CHAT_TYPING_TIMEOUT_MS = 6000;

interface SocketChatState {
  lastHeartbeatAt: number;
  joinedConversations: Set<string>;
}

interface TypingEntry {
  userId: string;
  fullName: string;
  role: UserRole;
  expiresAt: string;
  timer: ReturnType<typeof setTimeout>;
}

export interface ChatPresenceSnapshot {
  userId: string;
  organizationId: string;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface ChatTypingTransition {
  changed: boolean;
  conversationId: string;
  userId: string;
  fullName: string;
  role: UserRole;
  isTyping: boolean;
  expiresAt: string | null;
}

export class ChatPresenceTracker {
  private readonly userSockets = new Map<string, Map<string, SocketChatState>>();
  private readonly lastDbSeenWriteAt = new Map<string, number>();
  private readonly typingByConversation = new Map<
    string,
    Map<string, TypingEntry>
  >();

  async reconcileOnStartup(): Promise<number> {
    const result = await prisma.chatPresence.updateMany({
      where: { isOnline: true },
      data: { isOnline: false },
    });
    return result.count;
  }

  getActiveSocketCount(userId: string): number {
    return this.userSockets.get(userId)?.size ?? 0;
  }

  isUserOnline(userId: string): boolean {
    return this.getActiveSocketCount(userId) > 0;
  }

  isUserViewingConversation(userId: string, conversationId: string): boolean {
    const sockets = this.userSockets.get(userId);
    if (!sockets) return false;
    for (const state of sockets.values()) {
      if (state.joinedConversations.has(conversationId)) {
        return true;
      }
    }
    return false;
  }

  markConversationJoined(
    userId: string,
    socketId: string,
    conversationId: string,
  ): void {
    const state = this.userSockets.get(userId)?.get(socketId);
    if (state) {
      state.joinedConversations.add(conversationId);
    }
  }

  markConversationLeft(
    userId: string,
    socketId: string,
    conversationId: string,
  ): ChatTypingTransition | null {
    const state = this.userSockets.get(userId)?.get(socketId);
    if (state) {
      state.joinedConversations.delete(conversationId);
    }

    if (!this.isUserViewingConversation(userId, conversationId)) {
      return this.stopTyping(conversationId, userId);
    }
    return null;
  }

  async registerConnection(
    userId: string,
    organizationId: string,
    socketId: string,
  ): Promise<{ changed: boolean; snapshot: ChatPresenceSnapshot }> {
    let sockets = this.userSockets.get(userId);
    const wasEmpty = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Map();
      this.userSockets.set(userId, sockets);
    }

    const nowMs = Date.now();
    sockets.set(socketId, {
      lastHeartbeatAt: nowMs,
      joinedConversations: new Set(),
    });

    const now = new Date(nowMs);
    const updated = await prisma.chatPresence.upsert({
      where: { userId },
      create: {
        userId,
        organizationId,
        isOnline: true,
        lastSeenAt: now,
      },
      update: {
        organizationId,
        isOnline: true,
        lastSeenAt: now,
      },
    });
    this.lastDbSeenWriteAt.set(userId, nowMs);

    return {
      changed: wasEmpty,
      snapshot: {
        userId: updated.userId,
        organizationId: updated.organizationId,
        isOnline: updated.isOnline,
        lastSeenAt: updated.lastSeenAt ? updated.lastSeenAt.toISOString() : null,
      },
    };
  }

  async recordHeartbeat(userId: string, socketId: string): Promise<void> {
    const nowMs = Date.now();
    const state = this.userSockets.get(userId)?.get(socketId);
    if (state) {
      state.lastHeartbeatAt = nowMs;
    }

    const lastWrite = this.lastDbSeenWriteAt.get(userId) ?? 0;
    if (nowMs - lastWrite < 15_000) {
      return;
    }

    this.lastDbSeenWriteAt.set(userId, nowMs);
    await prisma.chatPresence.updateMany({
      where: { userId },
      data: {
        isOnline: true,
        lastSeenAt: new Date(nowMs),
      },
    });
  }

  async unregisterConnection(
    userId: string,
    organizationId: string,
    socketId: string,
  ): Promise<{
    changed: boolean;
    snapshot: ChatPresenceSnapshot | null;
    clearedTyping: ChatTypingTransition[];
  }> {
    const sockets = this.userSockets.get(userId);
    const joinedConvIds = sockets?.get(socketId)
      ? Array.from(sockets.get(socketId)!.joinedConversations)
      : [];

    if (sockets) {
      sockets.delete(socketId);
      if (sockets.size === 0) {
        this.userSockets.delete(userId);
      }
    }

    const clearedTyping: ChatTypingTransition[] = [];
    for (const convId of joinedConvIds) {
      if (!this.isUserViewingConversation(userId, convId)) {
        const stopRes = this.stopTyping(convId, userId);
        if (stopRes?.changed) {
          clearedTyping.push(stopRes);
        }
      }
    }

    if ((this.userSockets.get(userId)?.size ?? 0) > 0) {
      return { changed: false, snapshot: null, clearedTyping };
    }

    const now = new Date();
    // Guard against reconnect completing before DB write
    if ((this.userSockets.get(userId)?.size ?? 0) > 0) {
      return { changed: false, snapshot: null, clearedTyping };
    }

    const updatedRows = await prisma.chatPresence.updateMany({
      where: { userId },
      data: {
        isOnline: false,
        lastSeenAt: now,
      },
    });
    if (updatedRows.count === 0) {
      return { changed: false, snapshot: null, clearedTyping };
    }

    return {
      changed: true,
      snapshot: {
        userId,
        organizationId,
        isOnline: false,
        lastSeenAt: now.toISOString(),
      },
      clearedTyping,
    };
  }

  startTyping(
    conversationId: string,
    actor: { userId: string; fullName: string; role: UserRole },
    onExpire: (transition: ChatTypingTransition) => void,
    timeoutMs: number = CHAT_TYPING_TIMEOUT_MS,
  ): ChatTypingTransition {
    let convMap = this.typingByConversation.get(conversationId);
    if (!convMap) {
      convMap = new Map();
      this.typingByConversation.set(conversationId, convMap);
    }

    const existing = convMap.get(actor.userId);
    if (existing) {
      clearTimeout(existing.timer);
    }

    const expiresAt = new Date(Date.now() + timeoutMs).toISOString();
    const timer = setTimeout(() => {
      const current = this.typingByConversation
        .get(conversationId)
        ?.get(actor.userId);
      if (current && current.timer === timer) {
        this.typingByConversation.get(conversationId)?.delete(actor.userId);
        if (this.typingByConversation.get(conversationId)?.size === 0) {
          this.typingByConversation.delete(conversationId);
        }
        onExpire({
          changed: true,
          conversationId,
          userId: actor.userId,
          fullName: actor.fullName,
          role: actor.role,
          isTyping: false,
          expiresAt: null,
        });
      }
    }, timeoutMs);
    timer.unref();

    convMap.set(actor.userId, {
      userId: actor.userId,
      fullName: actor.fullName,
      role: actor.role,
      expiresAt,
      timer,
    });

    return {
      changed: true,
      conversationId,
      userId: actor.userId,
      fullName: actor.fullName,
      role: actor.role,
      isTyping: true,
      expiresAt,
    };
  }

  stopTyping(
    conversationId: string,
    userId: string,
  ): ChatTypingTransition | null {
    const convMap = this.typingByConversation.get(conversationId);
    const existing = convMap?.get(userId);
    if (!existing) {
      return null;
    }

    clearTimeout(existing.timer);
    convMap!.delete(userId);
    if (convMap!.size === 0) {
      this.typingByConversation.delete(conversationId);
    }

    return {
      changed: true,
      conversationId,
      userId,
      fullName: existing.fullName,
      role: existing.role,
      isTyping: false,
      expiresAt: null,
    };
  }

  clearAllTypingTimers(): void {
    for (const convMap of this.typingByConversation.values()) {
      for (const entry of convMap.values()) {
        clearTimeout(entry.timer);
      }
    }
    this.typingByConversation.clear();
  }
}
