import crypto from 'crypto';
import {
  AvailabilityStatus,
  BreakType,
  ConnectionPresenceStatus,
} from '@prisma/client';

export type AvailabilityRealtimeEventName =
  | 'employee:availability:updated'
  | 'employee:break:started'
  | 'employee:break:ended'
  | 'employee:presence:updated';

export interface ActiveBreakPayload {
  id: string;
  breakType: BreakType;
  breakTypeLabel: string;
  startedAt: string;
  expectedReturnAt: string | null;
}

export interface CompletedBreakPayload extends ActiveBreakPayload {
  returnedAt: string;
  durationSeconds: number;
}

export interface AvailabilityRealtimeEventPayload {
  eventId: string;
  eventType: AvailabilityRealtimeEventName;
  timestamp: string;
  organizationId: string;
  employeeId: string;
  employeeName?: string;
  workStatus: AvailabilityStatus;
  connectionStatus: ConnectionPresenceStatus;
  lastSeenAt: string | null;
  statusUpdatedAt: string;
  sessionStartedAt?: string | null;
  lastHeartbeatAt?: string | null;
  activeBreak: ActiveBreakPayload | null;
  completedBreak?: CompletedBreakPayload | null;
}

export interface AvailabilityRealtimeTransport {
  emitEmployeeEvent: (
    eventName: AvailabilityRealtimeEventName,
    payload: AvailabilityRealtimeEventPayload,
  ) => void;
  disconnectUser: (userId: string, reason?: string) => Promise<void>;
}

let activeTransport: AvailabilityRealtimeTransport | null = null;

export function registerAvailabilityRealtimeTransport(
  transport: AvailabilityRealtimeTransport | null,
): void {
  activeTransport = transport;
}

export function buildAvailabilityEventPayload(
  input: Omit<AvailabilityRealtimeEventPayload, 'eventId' | 'timestamp'>,
): AvailabilityRealtimeEventPayload {
  return {
    eventId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...input,
  };
}

export function publishAvailabilityRealtimeEvent(
  eventName: AvailabilityRealtimeEventName,
  input: Omit<AvailabilityRealtimeEventPayload, 'eventId' | 'timestamp' | 'eventType'>,
): AvailabilityRealtimeEventPayload {
  const payload = buildAvailabilityEventPayload({
    eventType: eventName,
    ...input,
  });

  if (activeTransport) {
    activeTransport.emitEmployeeEvent(eventName, payload);
  }

  return payload;
}

export async function disconnectUserRealtimeSessions(
  userId: string,
  reason = 'Account deactivated',
): Promise<void> {
  if (activeTransport) {
    await activeTransport.disconnectUser(userId, reason);
  }
}
