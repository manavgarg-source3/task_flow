import { useEffect, useState } from 'react';
import { QueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';
import { queryClient } from '../app/providers/AppProviders';
import { getSocketBaseUrl } from '../config/env';
import {
  AdminAvailabilityListResponse,
  AdminEmployeeAvailabilityDetailResponse,
  AvailabilityRealtimeEventName,
  AvailabilityRealtimeEventPayload,
  MyAvailabilityResponse,
} from '../types/domain';
import { registerTokenRefreshedHandler } from './apiClient';
import { queryKeys } from './queryKeys';
import { getAccessToken } from './tokenStorage';

const HEARTBEAT_INTERVAL_MS = 30_000;
const MAX_SEEN_EVENT_IDS = 200;

export type SocketConnectionState =
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'disconnected';

let socketInstance: Socket | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let activeSessionRevokedHandler: ((reason?: string) => void) | null = null;
let currentConnectionState: SocketConnectionState = 'disconnected';
const connectionListeners = new Set<(state: SocketConnectionState) => void>();
const seenEventIds: string[] = [];
const seenEventSet = new Set<string>();

export interface SocketExtensionHooks {
  onAttachListeners?: (socket: Socket, client: QueryClient) => void;
  onConnectOrReconnect?: (socket: Socket, client: QueryClient) => void;
  onCleanup?: () => void;
}

const extensionHooks = new Set<SocketExtensionHooks>();

export function registerSocketExtensionHooks(
  hooks: SocketExtensionHooks,
): () => void {
  extensionHooks.add(hooks);
  if (socketInstance) {
    hooks.onAttachListeners?.(socketInstance, queryClient);
  }
  return () => {
    extensionHooks.delete(hooks);
  };
}

export function getSocketInstance(): Socket | null {
  return socketInstance;
}

export function refreshSocketAuthToken(newToken?: string): void {
  const token = newToken ?? getAccessToken();
  if (!socketInstance || !token) return;
  socketInstance.auth = { token };
  if (!socketInstance.connected) {
    socketInstance.connect();
  }
}

registerTokenRefreshedHandler(newToken => {
  refreshSocketAuthToken(newToken);
});

function updateConnectionState(nextState: SocketConnectionState): void {
  if (currentConnectionState === nextState) return;
  currentConnectionState = nextState;
  for (const listener of connectionListeners) {
    listener(nextState);
  }
}

export function getSocketConnectionState(): SocketConnectionState {
  return currentConnectionState;
}

export function setSocketConnectionStateForTest(state: SocketConnectionState): void {
  updateConnectionState(state);
}

export function subscribeSocketConnectionState(
  listener: (state: SocketConnectionState) => void,
): () => void {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
}

export function useSocketConnectionState(): SocketConnectionState {
  const [state, setState] = useState<SocketConnectionState>(currentConnectionState);

  useEffect(() => {
    setState(currentConnectionState);
    return subscribeSocketConnectionState(setState);
  }, []);

  return state;
}

export function registerSocketSessionRevokedHandler(
  handler: ((reason?: string) => void) | null,
): void {
  activeSessionRevokedHandler = handler;
}

export function resetAvailabilityEventDedupe(): void {
  seenEventIds.length = 0;
  seenEventSet.clear();
}

function recordEventIdIfNew(eventId: string | undefined): boolean {
  if (!eventId) return true;
  if (seenEventSet.has(eventId)) {
    return false;
  }
  seenEventSet.add(eventId);
  seenEventIds.push(eventId);
  if (seenEventIds.length > MAX_SEEN_EVENT_IDS) {
    const oldest = seenEventIds.shift();
    if (oldest) {
      seenEventSet.delete(oldest);
    }
  }
  return true;
}

function isIncomingStatusOlder(
  currentStatusUpdatedAt: string | null | undefined,
  incomingStatusUpdatedAt: string | null | undefined,
): boolean {
  if (!currentStatusUpdatedAt || !incomingStatusUpdatedAt) {
    return false;
  }
  const currMs = Date.parse(currentStatusUpdatedAt);
  const nextMs = Date.parse(incomingStatusUpdatedAt);
  if (Number.isNaN(currMs) || Number.isNaN(nextMs)) {
    return false;
  }
  return nextMs < currMs;
}

function pickFresherIso(
  a: string | null | undefined,
  b: string | null | undefined,
): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (Number.isNaN(aMs)) return b;
  if (Number.isNaN(bMs)) return a;
  return bMs >= aMs ? b : a;
}

function recomputeAdminSummary(
  employees: AdminAvailabilityListResponse['employees'],
): AdminAvailabilityListResponse['summary'] {
  return {
    totalEmployees: employees.length,
    availableCount: employees.filter(e => e.workStatus === 'AVAILABLE').length,
    onBreakCount: employees.filter(e => e.workStatus === 'ON_BREAK').length,
    unconfirmedCount: employees.filter(e => e.workStatus === 'UNCONFIRMED').length,
    onlineCount: employees.filter(e => e.connectionStatus === 'ONLINE').length,
    connectionLostCount: employees.filter(
      e => e.connectionStatus === 'CONNECTION_LOST',
    ).length,
    offlineCount: employees.filter(e => e.connectionStatus === 'OFFLINE').length,
  };
}

export function applyAvailabilityEventToCaches(
  client: QueryClient,
  payload: AvailabilityRealtimeEventPayload,
): boolean {
  if (!recordEventIdIfNew(payload.eventId)) {
    return false;
  }

  // Update employee's own availability cache when matching (rejecting out-of-order stale events)
  client.setQueryData<MyAvailabilityResponse | undefined>(
    queryKeys.myAvailability,
    prev => {
      if (!prev || prev.availability.userId !== payload.employeeId) {
        return prev;
      }
      const isStaleStatus = isIncomingStatusOlder(
        prev.availability.statusUpdatedAt,
        payload.statusUpdatedAt,
      );
      if (isStaleStatus) {
        return {
          ...prev,
          availability: {
            ...prev.availability,
            connectionStatus: payload.connectionStatus,
            lastSeenAt: pickFresherIso(prev.availability.lastSeenAt, payload.lastSeenAt),
            ...(payload.sessionStartedAt !== undefined
              ? { sessionStartedAt: payload.sessionStartedAt }
              : {}),
            ...(payload.lastHeartbeatAt !== undefined
              ? { lastHeartbeatAt: payload.lastHeartbeatAt }
              : {}),
          },
        };
      }
      return {
        availability: {
          userId: payload.employeeId,
          workStatus: payload.workStatus,
          connectionStatus: payload.connectionStatus,
          lastSeenAt: pickFresherIso(prev.availability.lastSeenAt, payload.lastSeenAt),
          statusUpdatedAt: payload.statusUpdatedAt,
          sessionStartedAt:
            payload.sessionStartedAt !== undefined
              ? payload.sessionStartedAt
              : prev.availability.sessionStartedAt,
          lastHeartbeatAt:
            payload.lastHeartbeatAt !== undefined
              ? payload.lastHeartbeatAt
              : prev.availability.lastHeartbeatAt,
        },
        activeBreak: payload.activeBreak ?? null,
      };
    },
  );

  // Update all matching Admin availability list query caches immediately
  client.setQueriesData<AdminAvailabilityListResponse | undefined>(
    { queryKey: ['admin', 'availability'] },
    prev => {
      if (!prev || !Array.isArray(prev.employees)) {
        return prev;
      }
      const existingIdx = prev.employees.findIndex(
        emp => emp.employeeId === payload.employeeId,
      );
      if (existingIdx === -1) {
        return prev;
      }

      const nextEmployees = prev.employees.map(emp => {
        if (emp.employeeId !== payload.employeeId) {
          return emp;
        }
        const isStaleStatus = isIncomingStatusOlder(
          emp.statusUpdatedAt,
          payload.statusUpdatedAt,
        );
        if (isStaleStatus) {
          return {
            ...emp,
            connectionStatus: payload.connectionStatus,
            lastSeenAt: pickFresherIso(emp.lastSeenAt, payload.lastSeenAt),
            ...(payload.sessionStartedAt !== undefined
              ? { sessionStartedAt: payload.sessionStartedAt }
              : {}),
            ...(payload.lastHeartbeatAt !== undefined
              ? { lastHeartbeatAt: payload.lastHeartbeatAt }
              : {}),
          };
        }
        return {
          ...emp,
          workStatus: payload.workStatus,
          connectionStatus: payload.connectionStatus,
          lastSeenAt: pickFresherIso(emp.lastSeenAt, payload.lastSeenAt),
          statusUpdatedAt: payload.statusUpdatedAt,
          ...(payload.sessionStartedAt !== undefined
            ? { sessionStartedAt: payload.sessionStartedAt }
            : {}),
          ...(payload.lastHeartbeatAt !== undefined
            ? { lastHeartbeatAt: payload.lastHeartbeatAt }
            : {}),
          activeBreak: payload.activeBreak ?? null,
        };
      });

      return {
        employees: nextEmployees,
        summary: recomputeAdminSummary(nextEmployees),
      };
    },
  );

  // Update Admin detail snapshot if currently cached
  client.setQueriesData<AdminEmployeeAvailabilityDetailResponse | undefined>(
    { queryKey: ['admin', 'availability', 'detail', payload.employeeId] },
    prev => {
      if (!prev) return prev;
      const isStaleStatus = isIncomingStatusOlder(
        prev.employee.statusUpdatedAt,
        payload.statusUpdatedAt,
      );
      if (isStaleStatus) {
        return {
          ...prev,
          employee: {
            ...prev.employee,
            connectionStatus: payload.connectionStatus,
            lastSeenAt: pickFresherIso(prev.employee.lastSeenAt, payload.lastSeenAt),
          },
        };
      }
      return {
        ...prev,
        employee: {
          ...prev.employee,
          workStatus: payload.workStatus,
          connectionStatus: payload.connectionStatus,
          lastSeenAt: pickFresherIso(prev.employee.lastSeenAt, payload.lastSeenAt),
          statusUpdatedAt: payload.statusUpdatedAt,
          activeBreak: payload.activeBreak ?? null,
        },
      };
    },
  );

  // When a break starts or ends, refresh historical lists from authoritative backend
  if (
    payload.eventType === 'employee:break:started' ||
    payload.eventType === 'employee:break:ended'
  ) {
    client.invalidateQueries({ queryKey: ['availability', 'me', 'history'] });
    client.invalidateQueries({
      queryKey: ['admin', 'availability', 'detail', payload.employeeId],
    });
  }

  // Keep Admin Employees and Team Details synced in real time without manual refresh
  client.invalidateQueries({ queryKey: ['admin', 'employees'] });
  client.invalidateQueries({ queryKey: ['admin', 'teams', 'detail'] });

  return true;
}

export function reconcileAvailabilityAfterReconnect(
  client: QueryClient = queryClient,
): void {
  client.invalidateQueries({ queryKey: ['availability'] });
  client.invalidateQueries({ queryKey: ['admin', 'availability'] });
  client.invalidateQueries({ queryKey: ['admin', 'employees'] });
  client.invalidateQueries({ queryKey: ['admin', 'teams', 'detail'] });
}

function clearHeartbeatTimer(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

export function sendPresenceHeartbeat(): void {
  if (socketInstance && socketInstance.connected) {
    socketInstance.emit('presence:heartbeat');
  }
}

export function connectAvailabilitySocket(client: QueryClient = queryClient): Socket | null {
  const token = getAccessToken();
  if (!token) {
    updateConnectionState('disconnected');
    return null;
  }

  if (socketInstance) {
    if (!socketInstance.connected) {
      updateConnectionState('reconnecting');
      socketInstance.auth = { token };
      socketInstance.connect();
    } else {
      updateConnectionState('connected');
    }
    return socketInstance;
  }

  updateConnectionState('connecting');

  const socketUrl = getSocketBaseUrl();

  const socket = io(socketUrl, {
    auth: cb => {
      cb({ token: getAccessToken() });
    },
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 15000,
    extraHeaders: {
      'ngrok-skip-browser-warning': 'true',
    },
  });

  const handleAvailabilityEvent = (
    eventName: AvailabilityRealtimeEventName,
    payload: AvailabilityRealtimeEventPayload,
  ) => {
    applyAvailabilityEventToCaches(client, {
      ...payload,
      eventType: payload.eventType ?? eventName,
    });
  };

  socket.on('connect', () => {
    updateConnectionState('connected');
    sendPresenceHeartbeat();
    reconcileAvailabilityAfterReconnect(client);
    for (const hook of extensionHooks) {
      hook.onConnectOrReconnect?.(socket, client);
    }
  });

  socket.on('disconnect', reason => {
    if (reason === 'io client disconnect') {
      updateConnectionState('disconnected');
    } else {
      updateConnectionState('reconnecting');
    }
  });

  socket.on('connect_error', () => {
    updateConnectionState('reconnecting');
  });

  socket.io.on('reconnect_attempt', () => {
    updateConnectionState('reconnecting');
  });

  socket.io.on('reconnect', () => {
    updateConnectionState('connected');
    sendPresenceHeartbeat();
    reconcileAvailabilityAfterReconnect(client);
    client.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
    for (const hook of extensionHooks) {
      hook.onConnectOrReconnect?.(socket, client);
    }
  });

  socket.io.on('reconnect_failed', () => {
    updateConnectionState('disconnected');
  });

  socket.on('employee:availability:updated', payload =>
    handleAvailabilityEvent('employee:availability:updated', payload),
  );
  socket.on('employee:break:started', payload =>
    handleAvailabilityEvent('employee:break:started', payload),
  );
  socket.on('employee:break:ended', payload =>
    handleAvailabilityEvent('employee:break:ended', payload),
  );
  socket.on('employee:presence:updated', payload =>
    handleAvailabilityEvent('employee:presence:updated', payload),
  );

  const handleTeamRealtimeUpdate = (payload?: { eventId?: string }) => {
    if (!recordEventIdIfNew(payload?.eventId)) {
      return;
    }
    client.invalidateQueries({ queryKey: ['admin', 'teams'] });
    client.invalidateQueries({ queryKey: ['admin', 'employees'] });
    client.invalidateQueries({ queryKey: queryKeys.employeeMyTeams });
  };

  socket.on('team:updated', handleTeamRealtimeUpdate);
  socket.on('team:membership:updated', handleTeamRealtimeUpdate);

  const handleMeetingRealtimeUpdate = (payload?: {
    eventId?: string;
    meetingId?: string;
  }) => {
    if (!recordEventIdIfNew(payload?.eventId)) {
      return;
    }
    client.invalidateQueries({ queryKey: queryKeys.meetingsRoot });
    client.invalidateQueries({ queryKey: ['notifications'] });
    if (payload?.meetingId) {
      client.invalidateQueries({
        queryKey: queryKeys.meetingDetail(payload.meetingId),
      });
    }
  };

  socket.on('meeting:created', handleMeetingRealtimeUpdate);
  socket.on('meeting:published', handleMeetingRealtimeUpdate);
  socket.on('meeting:updated', handleMeetingRealtimeUpdate);
  socket.on('meeting:cancelled', handleMeetingRealtimeUpdate);
  socket.on('meeting:completed', handleMeetingRealtimeUpdate);
  socket.on('meeting:submissions_closed', handleMeetingRealtimeUpdate);
  socket.on('meeting:submissions_reopened', handleMeetingRealtimeUpdate);

  socket.on('auth:session_revoked', (data?: { reason?: string }) => {
    disconnectAvailabilitySocket();
    activeSessionRevokedHandler?.(data?.reason);
  });

  clearHeartbeatTimer();
  heartbeatTimer = setInterval(() => {
    sendPresenceHeartbeat();
  }, HEARTBEAT_INTERVAL_MS);

  for (const hook of extensionHooks) {
    hook.onAttachListeners?.(socket, client);
  }

  socketInstance = socket;
  return socket;
}

export function disconnectAvailabilitySocket(): void {
  clearHeartbeatTimer();
  if (socketInstance) {
    socketInstance.io.removeAllListeners();
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
  updateConnectionState('disconnected');
  resetAvailabilityEventDedupe();
  for (const hook of extensionHooks) {
    hook.onCleanup?.();
  }
}
