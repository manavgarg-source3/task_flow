import React, { useEffect } from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useChatParticipantPresence,
  useChatTyping,
  useChatUnreadSummary,
  useConversationMessages,
  useConversationRealtimeSync,
  useOptimisticSendMessage,
} from '../src/features/chat/hooks/useChatQueries';
import {
  applyChatDeliveryUpdatedToCache,
  applyChatMessageNewToCache,
  applyChatPresenceUpdated,
  applyChatReadUpdatedToCache,
  applyChatTypingUpdated,
  applyChatUnreadUpdatedToCache,
  attachChatListenersToSocket,
  getChatPresenceForUser,
  getTypingUsersForConversation,
  joinChatConversation,
  reconcileChatAfterReconnect,
  resetChatRealtimeState,
  setActiveChatUserId,
} from '../src/features/chat/realtime/chatRealtimeClient';
import {
  ChatConversation,
  ChatMessage,
  ChatUnreadSummary,
} from '../src/features/chat/types/chatTypes';
import {
  formatChatPresenceLabel,
  parseSystemTaskMessage,
} from '../src/features/chat/utils/chatHelpers';
import { apiClient } from '../src/services/apiClient';
import { queryKeys } from '../src/services/queryKeys';
import * as socketClient from '../src/services/socketClient';
import { setAccessToken } from '../src/services/tokenStorage';

const mockEmit = jest.fn();
const mockOff = jest.fn();
const mockHandlers: Record<string, (payload: unknown) => void> = {};
const mockSocket = {
  connected: true,
  auth: {} as Record<string, unknown>,
  emit: mockEmit,
  off: mockOff,
  on: jest.fn((evt: string, fn: (payload: unknown) => void) => {
    mockHandlers[evt] = fn;
  }),
  connect: jest.fn(),
  disconnect: jest.fn(),
  removeAllListeners: jest.fn(),
  io: {
    on: jest.fn(),
    removeAllListeners: jest.fn(),
  },
};

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => mockSocket),
}));

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { gcTime: 0, retry: false },
      mutations: { gcTime: 0, retry: false },
    },
  });
}

function makeServerMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'srv-msg-1',
    conversationId: 'conv-p2',
    senderId: 'admin-1',
    senderType: 'USER',
    messageType: 'TEXT',
    clientMessageId: 'cli-1',
    content: 'Build verified.',
    metadata: null,
    replyToMessageId: null,
    sender: {
      id: 'admin-1',
      fullName: 'Alice Admin',
      jobTitle: null,
      role: 'ADMIN',
    },
    deliveryState: 'SENT',
    deliverySummary: {
      state: 'SENT',
      totalRecipients: 1,
      deliveredCount: 0,
      readCount: 0,
      deliveredAt: null,
      readAt: null,
    },
    editedAt: null,
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
    ...overrides,
  };
}

function extractText(
  node: ReactTestRenderer.ReactTestRendererJSON | ReactTestRenderer.ReactTestRendererJSON[] | null,
): string {
  if (!node) return '';
  const collect = (item: unknown): string => {
    if (typeof item === 'string' || typeof item === 'number') {
      return String(item);
    }
    if (Array.isArray(item)) {
      return item.map(collect).join(' ');
    }
    if (item && typeof item === 'object' && 'children' in item) {
      return collect((item as { children?: unknown[] }).children);
    }
    return '';
  };
  return collect(node).replace(/\s+/g, ' ').trim();
}

describe('Mobile Chat Phase 2 Real-Time Layer', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockEmit.mockClear();
    mockOff.mockClear();
    for (const k of Object.keys(mockHandlers)) {
      delete mockHandlers[k];
    }
    resetChatRealtimeState();
  });

  afterEach(() => {
    socketClient.disconnectAvailabilitySocket();
    resetChatRealtimeState();
    setAccessToken(null);
  });

  it('deduplicates socket events, emits delivered ACK for remote messages, and updates delivery/read/unread/presence caches', () => {
    const qc = makeQueryClient();
    setActiveChatUserId('emp-1');
    setAccessToken('initial-jwt-token');
    socketClient.connectAvailabilitySocket(qc);

    const existingConv: ChatConversation = {
      id: 'conv-p2',
      type: 'DIRECT',
      taskId: null,
      lastMessageAt: null,
      lastReadAt: null,
      unreadCount: 0,
      otherParticipant: {
        id: 'admin-1',
        fullName: 'Alice Admin',
        jobTitle: null,
        role: 'ADMIN',
        isActive: true,
        isOnline: false,
        lastSeenAt: null,
      },
      participants: [],
      task: null,
      lastMessage: null,
      createdAt: '2026-12-08T10:00:00.000Z',
      updatedAt: '2026-12-08T10:00:00.000Z',
    };

    qc.setQueryData(queryKeys.chatConversations({ limit: 20 }), {
      conversations: [existingConv],
      meta: { limit: 20, hasMore: false, nextCursor: null },
    });
    qc.setQueryData(queryKeys.chatConversationMessages('conv-p2', {}), {
      messages: [],
      meta: { limit: 30, hasMore: false, nextCursor: null },
    });

    const msg = makeServerMessage();
    const applied1 = applyChatMessageNewToCache(qc, {
      eventId: 'evt-new-1',
      timestamp: '2026-12-08T12:00:01.000Z',
      conversationId: 'conv-p2',
      message: msg,
    });
    const appliedDup = applyChatMessageNewToCache(qc, {
      eventId: 'evt-new-1',
      timestamp: '2026-12-08T12:00:01.000Z',
      conversationId: 'conv-p2',
      message: msg,
    });

    expect(applied1).toBe(true);
    expect(appliedDup).toBe(false);
    expect(mockEmit).toHaveBeenCalledWith('chat:message:delivered', {
      conversationId: 'conv-p2',
      messageIds: ['srv-msg-1'],
    });

    const cachedMsgs = qc.getQueryData<{ messages: ChatMessage[] }>(
      queryKeys.chatConversationMessages('conv-p2', {}),
    );
    expect(cachedMsgs?.messages).toHaveLength(1);

    // Delivery update SENT -> DELIVERED -> READ
    applyChatDeliveryUpdatedToCache(qc, {
      eventId: 'evt-del-1',
      timestamp: '2026-12-08T12:00:05.000Z',
      conversationId: 'conv-p2',
      recipientId: 'emp-1',
      updates: [
        {
          messageId: 'srv-msg-1',
          deliveryState: 'DELIVERED',
          deliverySummary: {
            state: 'DELIVERED',
            totalRecipients: 1,
            deliveredCount: 1,
            readCount: 0,
            deliveredAt: '2026-12-08T12:00:05.000Z',
            readAt: null,
          },
        },
      ],
    });
    expect(
      qc.getQueryData<{ messages: ChatMessage[] }>(
        queryKeys.chatConversationMessages('conv-p2', {}),
      )?.messages[0].deliveryState,
    ).toBe('DELIVERED');

    applyChatReadUpdatedToCache(qc, {
      eventId: 'evt-read-1',
      timestamp: '2026-12-08T12:01:00.000Z',
      conversationId: 'conv-p2',
      readerId: 'emp-1',
      lastReadAt: '2026-12-08T12:01:00.000Z',
      updatedMessageIds: ['srv-msg-1'],
    });

    applyChatUnreadUpdatedToCache(qc, {
      eventId: 'evt-unread-1',
      timestamp: '2026-12-08T12:00:02.000Z',
      conversationId: 'conv-p2',
      unreadCount: 3,
      totalUnreadCount: 5,
    });
    const summary = qc.getQueryData<ChatUnreadSummary>(
      queryKeys.chatUnreadSummary,
    );
    expect(summary?.totalUnreadCount).toBe(5);
    expect(summary?.byConversation['conv-p2']).toBe(3);

    applyChatPresenceUpdated(qc, {
      eventId: 'evt-pres-1',
      timestamp: '2026-12-08T12:01:00.000Z',
      userId: 'admin-1',
      isOnline: true,
      lastSeenAt: '2026-12-08T12:01:00.000Z',
    });
    expect(getChatPresenceForUser('admin-1')?.isOnline).toBe(true);
    expect(formatChatPresenceLabel(true, null)).toBe('Online');
  });

  it('handles optimistic SENDING -> SENT transition, FAILED state with retry reusing clientMessageId, and parses system events', async () => {
    const qc = makeQueryClient();
    setActiveChatUserId('admin-1');
    qc.setQueryData(queryKeys.chatConversationMessages('conv-opt', {}), {
      messages: [],
      meta: { limit: 30, hasMore: false, nextCursor: null },
    });

    const postSpy = jest
      .spyOn(apiClient, 'post')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            message: makeServerMessage({
              id: 'srv-retried',
              conversationId: 'conv-opt',
              clientMessageId: 'cli-retry-key',
              content: 'Retry succeeds',
              deliveryState: 'SENT',
            }),
          },
        },
      });

    let hookApi!: ReturnType<typeof useOptimisticSendMessage>;

    function Probe() {
      const msgs = useConversationMessages('conv-opt', {}, false);
      const senderHook = useOptimisticSendMessage('conv-opt', {
        id: 'admin-1',
        fullName: 'Alice Admin',
        role: 'ADMIN',
      });
      hookApi = senderHook;
      return (
        <Text>
          {(msgs.data?.messages ?? [])
            .map(m => `${m.id}:${m.deliveryState}:${m.content}`)
            .join('|')}
        </Text>
      );
    }

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <QueryClientProvider client={qc}>
              <Probe />
            </QueryClientProvider>
          </SafeAreaProvider>,
        );
      });

      // Failed send enters FAILED state (never marked SENT)
      await act(async () => {
        await expect(
          hookApi.sendText('Retry succeeds', 'cli-retry-key'),
        ).rejects.toMatchObject({ code: 'UNKNOWN_ERROR' });
      });
      expect(extractText(renderer.toJSON())).toContain('FAILED:Retry succeeds');

      // Retry reuses same clientMessageId and replaces temp item cleanly
      const failedRow = qc.getQueryData<{ messages: ChatMessage[] }>(
        queryKeys.chatConversationMessages('conv-opt', {}),
      )!.messages[0];

      await act(async () => {
        await hookApi.retryFailedMessage(failedRow);
      });
      await act(async () => {
        await new Promise<void>(resolve => setTimeout(resolve, 20));
      });
      expect(postSpy).toHaveBeenCalledTimes(2);
      expect(postSpy).toHaveBeenLastCalledWith(
        '/conversations/conv-opt/messages',
        { content: 'Retry succeeds', clientMessageId: 'cli-retry-key' },
      );
      expect(extractText(renderer.toJSON())).toBe(
        'srv-retried:SENT:Retry succeeds',
      );
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      qc.clear();
    }

    // System message parsing
    const parsed = parseSystemTaskMessage(
      makeServerMessage({
        senderId: null,
        senderType: 'SYSTEM',
        messageType: 'SYSTEM_EVENT',
        deliveryState: null,
        deliverySummary: null,
        content: 'Alice Admin approved this task.',
        metadata: {
          eventType: 'TASK_APPROVED',
          taskId: 't-1',
          actorId: 'admin-1',
          actorName: 'Alice Admin',
          actorRole: 'ADMIN',
        },
      }),
    );
    expect(parsed?.eventType).toBe('TASK_APPROVED');
    expect(parsed?.text).toBe('Alice Admin approved this task.');
  });

  it('reconciles missed messages cleanly on reconnect, tracks typing/presence hooks, and resets state on disconnect/token refresh', async () => {
    const qc = new QueryClient({
      defaultOptions: {
        queries: { gcTime: 60_000, retry: false },
        mutations: { gcTime: 60_000, retry: false },
      },
    });
    setActiveChatUserId('emp-1');
    setAccessToken('initial-jwt-token');
    socketClient.connectAvailabilitySocket(qc);

    const existing = makeServerMessage({
      id: 'srv-1',
      clientMessageId: 'cli-1',
      createdAt: '2026-12-08T12:00:00.000Z',
    });
    const missed = makeServerMessage({
      id: 'srv-2',
      clientMessageId: 'cli-2',
      senderId: 'admin-1',
      content: 'Caught up after reconnect',
      createdAt: '2026-12-08T12:05:00.000Z',
    });

    qc.setQueryData(queryKeys.chatConversationMessages('conv-p2', {}), {
      messages: [existing],
      meta: { limit: 30, hasMore: false, nextCursor: null },
    });

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/conversations/unread-summary') {
        return {
          data: {
            success: true,
            data: {
              totalUnreadCount: 1,
              unreadConversationCount: 1,
              byConversation: { 'conv-p2': 1 },
            },
          },
        };
      }
      if (url === '/conversations') {
        return {
          data: {
            success: true,
            data: { conversations: [] },
            meta: { limit: 20, hasMore: false, nextCursor: null },
          },
        };
      }
      if (url === '/conversations/conv-p2/messages') {
        return {
          data: {
            success: true,
            data: { messages: [missed] },
            meta: { limit: 100, hasMore: false, nextCursor: null },
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    joinChatConversation('conv-p2');
    await reconcileChatAfterReconnect(qc);

    const synced = qc.getQueryData<{ messages: ChatMessage[] }>(
      queryKeys.chatConversationMessages('conv-p2', {}),
    );
    expect(synced?.messages.map(m => m.id)).toEqual(['srv-1', 'srv-2']);
    expect(mockEmit).toHaveBeenCalledWith('chat:message:delivered', {
      conversationId: 'conv-p2',
      messageIds: ['srv-2'],
    });

    // Attach listeners + typing/presence hooks render cleanly
    attachChatListenersToSocket(mockSocket as never, qc);
    expect(mockSocket.on).toHaveBeenCalledWith(
      'chat:message:new',
      expect.any(Function),
    );

    applyChatTypingUpdated({
      eventId: 'evt-typ-1',
      timestamp: '2026-12-08T12:05:00.000Z',
      conversationId: 'conv-p2',
      userId: 'admin-1',
      fullName: 'Alice Admin',
      role: 'ADMIN',
      isTyping: true,
      expiresAt: new Date(Date.now() + 5000).toISOString(),
    });

    function RealtimeHooksProbe() {
      useConversationRealtimeSync('conv-p2', 'emp-1');
      const { typingText, notifyTypingActivity } = useChatTyping(
        'conv-p2',
        'DIRECT',
      );
      const presence = useChatParticipantPresence('admin-1', true, null);
      const unread = useChatUnreadSummary(false);

      useEffect(() => {
        notifyTypingActivity();
      }, [notifyTypingActivity]);

      return (
        <Text>{`${typingText ?? ''}|${presence.presenceLabel}|unread:${unread.data?.totalUnreadCount ?? 0}`}</Text>
      );
    }

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <QueryClientProvider client={qc}>
              <RealtimeHooksProbe />
            </QueryClientProvider>
          </SafeAreaProvider>,
        );
      });

      expect(extractText(renderer.toJSON())).toContain('Admin is typing...|Online|unread:1');
      expect(mockEmit).toHaveBeenCalledWith('chat:typing:start', {
        conversationId: 'conv-p2',
      });

      // Token refresh updates socket auth
      socketClient.refreshSocketAuthToken('rotated-jwt-token');
      expect(mockSocket.auth).toEqual({ token: 'rotated-jwt-token' });
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      socketClient.disconnectAvailabilitySocket();
      expect(getTypingUsersForConversation('conv-p2')).toEqual([]);
      expect(getChatPresenceForUser('admin-1')).toBeUndefined();
      qc.clear();
    }
  });
});
