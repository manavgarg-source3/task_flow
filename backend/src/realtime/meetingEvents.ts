import { randomUUID } from 'crypto';
import { MeetingStatus } from '@prisma/client';

export type MeetingRealtimeEventName =
  | 'meeting:created'
  | 'meeting:published'
  | 'meeting:updated'
  | 'meeting:cancelled'
  | 'meeting:completed'
  | 'meeting:submissions_closed'
  | 'meeting:submissions_reopened';

export interface MeetingRealtimeEventPayload {
  eventId: string;
  eventAt: string;
  organizationId: string;
  meetingId: string;
  title: string;
  status: MeetingStatus;
  startAt: string;
  endAt: string;
  actorId: string;
  participantUserIds: string[];
  previousParticipantUserIds?: string[];
}

export interface MeetingRealtimeTransport {
  emitMeetingEvent(
    eventName: MeetingRealtimeEventName,
    payload: MeetingRealtimeEventPayload,
  ): void;
}

let activeTransport: MeetingRealtimeTransport | null = null;

export function registerMeetingRealtimeTransport(
  transport: MeetingRealtimeTransport | null,
): void {
  activeTransport = transport;
}

export function publishMeetingRealtimeEvent(
  eventName: MeetingRealtimeEventName,
  payload: Omit<MeetingRealtimeEventPayload, 'eventId' | 'eventAt'>,
): void {
  if (!activeTransport) {
    return;
  }

  activeTransport.emitMeetingEvent(eventName, {
    ...payload,
    eventId: randomUUID(),
    eventAt: new Date().toISOString(),
  });
}
