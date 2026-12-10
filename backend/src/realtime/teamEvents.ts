import crypto from 'crypto';

export type TeamRealtimeEventName =
  | 'team:updated'
  | 'team:membership:updated';

export interface TeamRealtimeEventPayload {
  eventId: string;
  eventType: TeamRealtimeEventName;
  timestamp: string;
  organizationId: string;
  teamId: string;
  affectedEmployeeIds?: string[];
  action: string;
}

export interface TeamRealtimeTransport {
  emitTeamEvent: (
    eventName: TeamRealtimeEventName,
    payload: TeamRealtimeEventPayload,
  ) => void;
}

let activeTeamTransport: TeamRealtimeTransport | null = null;

export function registerTeamRealtimeTransport(
  transport: TeamRealtimeTransport | null,
): void {
  activeTeamTransport = transport;
}

export function publishTeamRealtimeEvent(
  eventName: TeamRealtimeEventName,
  input: Omit<TeamRealtimeEventPayload, 'eventId' | 'timestamp' | 'eventType'>,
): TeamRealtimeEventPayload {
  const payload: TeamRealtimeEventPayload = {
    eventId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    eventType: eventName,
    ...input,
  };

  if (activeTeamTransport) {
    activeTeamTransport.emitTeamEvent(eventName, payload);
  }

  return payload;
}
