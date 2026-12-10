import { TaskPriority, TaskStatus, UserRole } from '../../../types/domain';

export type ConversationType = 'DIRECT' | 'TASK';
export type MessageSenderType = 'USER' | 'SYSTEM';
export type MessageType = 'TEXT' | 'SYSTEM_EVENT';

export type ServerMessageDeliveryState = 'SENT' | 'DELIVERED' | 'READ';
export type MessageDeliveryState =
  | ServerMessageDeliveryState
  | 'SENDING'
  | 'FAILED';

export interface MessageDeliverySummary {
  state: ServerMessageDeliveryState;
  totalRecipients: number;
  deliveredCount: number;
  readCount: number;
  deliveredAt: string | null;
  readAt: string | null;
}

export type SystemTaskEventType =
  | 'TASK_ASSIGNED'
  | 'TASK_REASSIGNED'
  | 'DEADLINE_CHANGED'
  | 'PRIORITY_CHANGED'
  | 'TASK_SUBMITTED'
  | 'TASK_APPROVED'
  | 'TASK_REJECTED'
  | 'TASK_CANCELLED';

export interface SystemTaskEventMetadata {
  eventType: SystemTaskEventType;
  taskId: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  previousValue?: string | null;
  newValue?: string | null;
  submissionId?: string | null;
  version?: number | null;
  targetUserId?: string | null;
  targetUserName?: string | null;
}

export interface ChatParticipantProfile {
  id: string;
  fullName: string;
  jobTitle: string | null;
  role: UserRole;
  isActive: boolean;
  isOnline?: boolean;
  lastSeenAt?: string | null;
}

export interface ChatConversationParticipant extends ChatParticipantProfile {
  joinedAt: string;
  lastReadAt: string | null;
}

export interface ChatTaskSummary {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  submissionDeadline: string;
  executionMode?: 'SINGLE' | 'COLLABORATIVE' | 'INDIVIDUAL';
  sourceTeamId?: string | null;
  sourceTeamName?: string | null;
  assignmentGroupId?: string | null;
  assignee: ChatParticipantProfile | null;
}

export interface ChatAssignmentGroupSummary {
  id: string;
  title: string;
  executionMode: 'SINGLE' | 'COLLABORATIVE' | 'INDIVIDUAL';
  sourceTeamId: string | null;
  sourceTeamName: string | null;
  priority: TaskPriority;
  submissionDeadline: string;
  cancelledAt: string | null;
  taskLead: ChatParticipantProfile | null;
  participantCount: number;
  tasksCount: number;
}

export interface ChatLastMessage {
  id: string;
  content: string;
  senderId: string | null;
  senderType: MessageSenderType;
  messageType: MessageType;
  senderName: string;
  createdAt: string;
}

export interface ChatConversation {
  id: string;
  type: ConversationType;
  taskId: string | null;
  assignmentGroupId?: string | null;
  lastMessageAt: string | null;
  lastReadAt: string | null;
  unreadCount: number;
  otherParticipant: ChatParticipantProfile | null;
  participants: ChatConversationParticipant[];
  task: ChatTaskSummary | null;
  assignmentGroup?: ChatAssignmentGroupSummary | null;
  lastMessage: ChatLastMessage | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageSender {
  id: string;
  fullName: string;
  jobTitle: string | null;
  role: UserRole;
}

export interface ChatReplyPreview {
  id: string;
  senderId: string | null;
  senderName: string;
  senderType: MessageSenderType;
  messageType: MessageType;
  isDeleted: boolean;
  previewText: string;
}

export interface ChatReactionUser {
  id: string;
  fullName: string;
}

export interface ChatMessageReactionGroup {
  emoji: string;
  count: number;
  users: ChatReactionUser[];
}

export interface ChatSearchResultItem {
  id: string;
  conversationId: string;
  conversationType: ConversationType;
  taskId: string | null;
  conversationTitle: string;
  sender: ChatMessageSender | null;
  senderType: MessageSenderType;
  messageType: MessageType;
  preview: string;
  replyTo: ChatReplyPreview | null;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string | null;
  senderType: MessageSenderType;
  messageType: MessageType;
  clientMessageId: string | null;
  content: string;
  metadata?: SystemTaskEventMetadata | Record<string, unknown> | null;
  replyToMessageId: string | null;
  replyTo?: ChatReplyPreview | null;
  reactions?: ChatMessageReactionGroup[];
  sender: ChatMessageSender | null;
  deliveryState?: MessageDeliveryState | null;
  deliverySummary?: MessageDeliverySummary | null;
  isDeleted?: boolean;
  deletedAt?: string | null;
  deletedById?: string | null;
  editedAt: string | null;
  createdAt: string;
  updatedAt: string;
  localTempId?: string;
}

export interface ChatCursorPaginationMeta {
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface CreateDirectConversationPayload {
  employeeId?: string;
  adminId?: string;
  recipientId?: string;
}

export interface ListConversationsParams {
  type?: ConversationType;
  unreadOnly?: boolean;
  search?: string;
  cursor?: string;
  limit?: number;
}

export interface ListMessagesParams {
  cursor?: string;
  after?: string;
  aroundMessageId?: string;
  limit?: number;
}

export interface SendMessagePayload {
  content: string;
  clientMessageId?: string;
  replyToMessageId?: string;
}

export interface EditMessagePayload {
  content: string;
}

export interface SearchMessagesParams {
  q: string;
  conversationId?: string;
  cursor?: string;
  limit?: number;
}

export interface MarkConversationReadResponse {
  conversationId: string;
  userId: string;
  lastReadAt: string;
  updatedMessageIds?: string[];
}

export interface AcknowledgeDeliveredResponse {
  conversationId: string;
  recipientId: string;
  updatedMessageIds: string[];
  updates: Array<{
    messageId: string;
    deliveryState: ServerMessageDeliveryState;
    deliverySummary: MessageDeliverySummary;
  }>;
}

export interface ChatUnreadSummary {
  totalUnreadCount: number;
  unreadConversationCount: number;
  byConversation: Record<string, number>;
}

export interface ChatMessageNewPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  message: ChatMessage;
}

export interface ChatMessageEditedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  message: ChatMessage;
}

export interface ChatMessageDeletedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  messageId: string;
  deletedAt: string;
  deletedById: string;
}

export interface ChatMessageReactionUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  messageId: string;
  reactions: ChatMessageReactionGroup[];
}

export interface ChatMessageDeliveryUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  recipientId: string;
  updates: Array<{
    messageId: string;
    deliveryState: ServerMessageDeliveryState;
    deliverySummary: MessageDeliverySummary;
  }>;
}

export interface ChatMessageReadUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  readerId: string;
  lastReadAt: string;
  updatedMessageIds: string[];
}

export interface ChatUnreadUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  unreadCount: number;
  totalUnreadCount: number;
}

export interface ChatTypingUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  userId: string;
  fullName: string;
  role: UserRole;
  isTyping: boolean;
  expiresAt: string | null;
}

export interface ChatPresenceUpdatedPayload {
  eventId: string;
  timestamp: string;
  userId: string;
  isOnline: boolean;
  lastSeenAt: string | null;
}

export interface ChatConversationUpdatedPayload {
  eventId: string;
  timestamp: string;
  conversationId: string;
  conversation: ChatConversation;
}

export interface ChatSyncRequiredPayload {
  eventId: string;
  timestamp: string;
  reason: string;
}
