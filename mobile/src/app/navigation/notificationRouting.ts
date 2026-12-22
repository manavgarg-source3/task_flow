import { NotificationTapPayload } from '../../services/fcmService';
import { UserProfile } from '../../types/domain';

export interface NotificationAuthSnapshot {
  isHydrated: boolean;
  isAuthenticated: boolean;
  user: UserProfile | null;
}

export interface ResolvedNavigationTarget {
  screen:
    | 'ChatInbox'
    | 'DirectChat'
    | 'TaskDiscussion'
    | 'ChatPlaceholder'
    | 'BuzzerCall'
    | 'CallEmployee'
    | 'SubmissionReview'
    | 'AdminTaskDetails'
    | 'AssignmentGroupDetails'
    | 'EmployeeTaskDetails'
    | 'PersonalOccurrenceDetails'
    | 'PersonalTaskDetails'
    | 'TeamDetails'
    | 'MyTeams'
    | 'MeetingDetails'
    | 'MeetingReport';
  params?: Record<string, string>;
}

const UUID_OR_SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;

export function resolveNotificationNavigation(
  payload: NotificationTapPayload | null | undefined,
  auth: NotificationAuthSnapshot,
): ResolvedNavigationTarget | null {
  if (!payload) {
    return null;
  }

  // Must wait until session restoration & password setup are complete
  if (
    !auth.isHydrated ||
    !auth.isAuthenticated ||
    !auth.user ||
    auth.user.mustChangePassword
  ) {
    return null;
  }

  const isChatMessage =
    payload.eventType === 'CHAT_DIRECT_MESSAGE' ||
    payload.eventType === 'CHAT_TASK_MESSAGE' ||
    payload.eventType === 'CHAT_MESSAGE_REPLY' ||
    payload.targetScreen === 'ChatThread' ||
    Boolean(payload.conversationId);

  if (isChatMessage && payload.conversationId) {
    if (
      payload.conversationType === 'TASK' ||
      payload.eventType === 'CHAT_TASK_MESSAGE' ||
      Boolean(payload.taskId) ||
      Boolean(payload.assignmentGroupId)
    ) {
      return {
        screen: 'TaskDiscussion',
        params: {
          conversationId: payload.conversationId,
          ...(payload.taskId ? { taskId: payload.taskId } : {}),
          ...(payload.assignmentGroupId
            ? { assignmentGroupId: payload.assignmentGroupId }
            : {}),
          ...(payload.messageId ? { highlightMessageId: payload.messageId } : {}),
        },
      };
    }

    return {
      screen: 'DirectChat',
      params: {
        conversationId: payload.conversationId,
        ...(payload.senderName ? { recipientName: payload.senderName } : {}),
        ...(payload.messageId ? { highlightMessageId: payload.messageId } : {}),
      },
    };
  }

  const isPersonalReminder =
    payload.eventType === 'PERSONAL_TASK_REMINDER' ||
    payload.targetScreen === 'PersonalOccurrenceDetails' ||
    Boolean(payload.occurrenceId);

  if (isPersonalReminder) {
    if (payload.occurrenceId) {
      return {
        screen: 'PersonalOccurrenceDetails',
        params: { occurrenceId: payload.occurrenceId },
      };
    }
    if (payload.taskId) {
      return {
        screen: 'PersonalTaskDetails',
        params: { taskId: payload.taskId },
      };
    }
    return null;
  }

  const isBuzzer =
    payload.eventType === 'BUZZER_CALL' ||
    payload.targetScreen === 'BuzzerCall' ||
    Boolean(payload.buzzerId);

  if (isBuzzer) {
    if (auth.user.role === 'ADMIN') {
      return { screen: 'CallEmployee' };
    }
    return {
      screen: 'BuzzerCall',
      params: payload.buzzerId ? { buzzerId: payload.buzzerId } : undefined,
    };
  }

  const isMeeting =
    payload.eventType === 'MEETING_SCHEDULED' ||
    payload.eventType === 'MEETING_RESCHEDULED' ||
    payload.eventType === 'MEETING_CANCELLED' ||
    payload.eventType === 'MEETING_REMINDER' ||
    payload.eventType === 'MEETING_INVITATION_UPDATED' ||
    payload.eventType === 'MEETING_PARTICIPANT_REMOVED' ||
    payload.eventType === 'MEETING_SUBMISSION_OPENED' ||
    payload.eventType === 'MEETING_SUBMISSION_REMINDER' ||
    payload.eventType === 'MEETING_SUBMISSION_CLOSED' ||
    payload.eventType === 'MEETING_SUBMISSION_REOPENED' ||
    payload.eventType === 'MEETING_REPORT_READY' ||
    payload.targetScreen === 'MeetingDetails' ||
    payload.targetScreen === 'MeetingReport' ||
    Boolean(payload.meetingId);

  if (
    isMeeting &&
    payload.meetingId &&
    UUID_OR_SAFE_ID_REGEX.test(payload.meetingId.trim())
  ) {
    const meetingId = payload.meetingId.trim();
    if (
      auth.user.role === 'ADMIN' &&
      (payload.eventType === 'MEETING_REPORT_READY' ||
        payload.targetScreen === 'MeetingReport')
    ) {
      return {
        screen: 'MeetingReport',
        params: { meetingId },
      };
    }
    return {
      screen: 'MeetingDetails',
      params: { meetingId },
    };
  }

  if (payload.taskId) {
    if (auth.user.role === 'ADMIN') {
      if (payload.targetScreen === 'SubmissionReview') {
        return {
          screen: 'SubmissionReview',
          params: { taskId: payload.taskId },
        };
      }
      return {
        screen: 'AdminTaskDetails',
        params: { taskId: payload.taskId },
      };
    }
    return {
      screen: 'EmployeeTaskDetails',
      params: { taskId: payload.taskId },
    };
  }

  if (payload.assignmentGroupId) {
    if (auth.user.role === 'ADMIN') {
      return {
        screen: 'AssignmentGroupDetails',
        params: { groupId: payload.assignmentGroupId },
      };
    }
    return {
      screen: 'TaskDiscussion',
      params: { assignmentGroupId: payload.assignmentGroupId },
    };
  }

  if (
    payload.eventType === 'TEAM_MEMBER_ADDED' ||
    payload.eventType === 'TEAM_MEMBER_REMOVED' ||
    payload.eventType === 'TEAM_LEAD_APPOINTED' ||
    payload.eventType === 'TEAM_LEAD_CHANGED' ||
    payload.eventType === 'TEAM_STATUS_CHANGED'
  ) {
    if (auth.user.role === 'ADMIN' && payload.teamId) {
      return {
        screen: 'TeamDetails',
        params: { teamId: payload.teamId },
      };
    }
    return { screen: 'MyTeams' };
  }

  return null;
}
