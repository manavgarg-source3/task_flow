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
    | 'EmployeeTaskDetails'
    | 'PersonalOccurrenceDetails'
    | 'PersonalTaskDetails';
  params?: Record<string, string>;
}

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
      Boolean(payload.taskId)
    ) {
      return {
        screen: 'TaskDiscussion',
        params: {
          conversationId: payload.conversationId,
          ...(payload.taskId ? { taskId: payload.taskId } : {}),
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

  return null;
}
