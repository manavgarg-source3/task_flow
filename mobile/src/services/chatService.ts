import {
  AcknowledgeDeliveredResponse,
  ChatConversation,
  ChatCursorPaginationMeta,
  ChatMessage,
  ChatMessageReactionGroup,
  ChatParticipantProfile,
  ChatSearchResultItem,
  ChatUnreadSummary,
  CreateDirectConversationPayload,
  EditMessagePayload,
  ListConversationsParams,
  ListMessagesParams,
  MarkConversationReadResponse,
  SearchMessagesParams,
  SendMessagePayload,
} from '../features/chat/types/chatTypes';
import { apiClient, normalizeApiError } from './apiClient';

export async function createOrGetDirectConversation(
  payload: CreateDirectConversationPayload,
): Promise<ChatConversation> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: { conversation: ChatConversation };
    }>('/conversations/direct', payload);
    return res.data.data.conversation;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function listConversations(
  params: ListConversationsParams = {},
): Promise<{
  conversations: ChatConversation[];
  meta: ChatCursorPaginationMeta;
}> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { conversations: ChatConversation[] };
      meta: ChatCursorPaginationMeta;
    }>('/conversations', { params });
    return {
      conversations: res.data.data.conversations,
      meta: res.data.meta,
    };
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function listDirectChatContacts(): Promise<ChatParticipantProfile[]> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { contacts: ChatParticipantProfile[] };
    }>('/conversations/contacts');
    return res.data.data.contacts;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function getUnreadSummary(): Promise<ChatUnreadSummary> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: ChatUnreadSummary;
    }>('/conversations/unread-summary');
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function getConversationDetails(
  conversationId: string,
): Promise<ChatConversation> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { conversation: ChatConversation };
    }>(`/conversations/${conversationId}`);
    return res.data.data.conversation;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function getTaskConversation(
  taskId: string,
): Promise<ChatConversation> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { conversation: ChatConversation };
    }>(`/tasks/${taskId}/conversation`);
    return res.data.data.conversation;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function getBatchConversation(
  groupId: string,
): Promise<ChatConversation> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { conversation: ChatConversation };
    }>(`/assignment-groups/${groupId}/conversation`);
    return res.data.data.conversation;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function listConversationMessages(
  conversationId: string,
  params: ListMessagesParams = {},
): Promise<{
  messages: ChatMessage[];
  meta: ChatCursorPaginationMeta;
}> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { messages: ChatMessage[] };
      meta: ChatCursorPaginationMeta;
    }>(`/conversations/${conversationId}/messages`, { params });
    return {
      messages: res.data.data.messages,
      meta: res.data.meta,
    };
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function sendConversationMessage(
  conversationId: string,
  payload: SendMessagePayload,
): Promise<ChatMessage> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: { message: ChatMessage };
    }>(`/conversations/${conversationId}/messages`, payload);
    return res.data.data.message;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function acknowledgeMessagesDelivered(
  conversationId: string,
  messageIds: string[],
): Promise<AcknowledgeDeliveredResponse> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: AcknowledgeDeliveredResponse;
    }>(`/conversations/${conversationId}/delivered`, { messageIds });
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function markConversationRead(
  conversationId: string,
  upToMessageId?: string,
): Promise<MarkConversationReadResponse> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: MarkConversationReadResponse;
    }>(
      `/conversations/${conversationId}/read`,
      upToMessageId ? { upToMessageId } : {},
    );
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function editConversationMessage(
  conversationId: string,
  messageId: string,
  payload: EditMessagePayload,
): Promise<ChatMessage> {
  try {
    const res = await apiClient.patch<{
      success: boolean;
      data: { message: ChatMessage };
    }>(`/conversations/${conversationId}/messages/${messageId}`, payload);
    return res.data.data.message;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function deleteConversationMessage(
  conversationId: string,
  messageId: string,
): Promise<ChatMessage> {
  try {
    const res = await apiClient.delete<{
      success: boolean;
      data: { message: ChatMessage };
    }>(`/conversations/${conversationId}/messages/${messageId}`);
    return res.data.data.message;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function addMessageReaction(
  conversationId: string,
  messageId: string,
  emoji: string,
): Promise<{ messageId: string; reactions: ChatMessageReactionGroup[] }> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: { messageId: string; reactions: ChatMessageReactionGroup[] };
    }>(`/conversations/${conversationId}/messages/${messageId}/reactions`, {
      emoji,
    });
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function removeMessageReaction(
  conversationId: string,
  messageId: string,
  emoji: string,
): Promise<{ messageId: string; reactions: ChatMessageReactionGroup[] }> {
  try {
    const res = await apiClient.delete<{
      success: boolean;
      data: { messageId: string; reactions: ChatMessageReactionGroup[] };
    }>(`/conversations/${conversationId}/messages/${messageId}/reactions`, {
      params: { emoji },
    });
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function searchChatMessages(
  params: SearchMessagesParams,
): Promise<{
  results: ChatSearchResultItem[];
  meta: ChatCursorPaginationMeta;
}> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { results: ChatSearchResultItem[] };
      meta: ChatCursorPaginationMeta;
    }>('/conversations/search', { params });
    return {
      results: res.data.data.results,
      meta: res.data.meta,
    };
  } catch (err) {
    throw normalizeApiError(err);
  }
}
