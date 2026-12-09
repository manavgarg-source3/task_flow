import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { AppCard, AppHeader, AppText } from '../../../components';
import { ApiClientError } from '../../../services/apiClient';
import { colors, spacing } from '../../../theme';
import {
  useConversationDetails,
  useConversationMessages,
  useConversationRealtimeSync,
  useTaskConversation,
} from '../hooks/useChatQueries';
import { formatConversationDisplayTitle } from '../utils/chatHelpers';

export type ChatPlaceholderRouteParams = {
  conversationId?: string;
  taskId?: string;
  title?: string;
  highlightMessageId?: string;
  mode: 'DIRECT' | 'TASK';
};

type PlaceholderRoute = RouteProp<
  { ChatPlaceholder: ChatPlaceholderRouteParams },
  'ChatPlaceholder'
>;

/**
 * Phase 1-3 navigation & deep-link container with server-side authorization gate.
 * Full polished chat thread & inbox UI belong to Phase 4.
 */
export function ChatPlaceholderScreen() {
  const navigation = useNavigation();
  const route = useRoute<PlaceholderRoute>();
  const params = route.params ?? { mode: 'DIRECT' };

  const taskQuery = useTaskConversation(
    params.taskId,
    Boolean(!params.conversationId && params.taskId),
  );
  const resolvedConversationId =
    params.conversationId ?? taskQuery.data?.id ?? undefined;

  const detailsQuery = useConversationDetails(
    resolvedConversationId,
    Boolean(resolvedConversationId),
  );

  const messagesQuery = useConversationMessages(
    resolvedConversationId,
    params.highlightMessageId
      ? { aroundMessageId: params.highlightMessageId, limit: 30 }
      : { limit: 30 },
    Boolean(resolvedConversationId && detailsQuery.isSuccess),
  );

  const { markRead } = useConversationRealtimeSync(resolvedConversationId);

  useEffect(() => {
    if (resolvedConversationId && detailsQuery.isSuccess) {
      markRead(params.highlightMessageId);
    }
  }, [
    resolvedConversationId,
    detailsQuery.isSuccess,
    params.highlightMessageId,
    markRead,
  ]);

  const authError = (taskQuery.error ?? detailsQuery.error) as
    | ApiClientError
    | null;
  const isDenied =
    authError?.status === 403 ||
    authError?.status === 404 ||
    authError?.code === 'FORBIDDEN' ||
    authError?.code === 'NOT_FOUND';

  const headerTitle = detailsQuery.data
    ? formatConversationDisplayTitle(detailsQuery.data)
    : params.title ??
      (params.mode === 'TASK' ? 'Task Discussion' : 'Direct Chat');

  return (
    <View style={styles.container}>
      <AppHeader
        title={isDenied ? 'Conversation Unavailable' : headerTitle}
        onBack={() => navigation.goBack()}
      />
      <View style={styles.content}>
        <AppCard>
          {isDenied ? (
            <>
              <AppText variant="title" style={styles.heading}>
                Access Unavailable
              </AppText>
              <AppText variant="body" color="textSecondary">
                You no longer have permission to view this conversation.
              </AppText>
            </>
          ) : detailsQuery.isLoading || taskQuery.isLoading ? (
            <AppText variant="body" color="textSecondary">
              Loading conversation...
            </AppText>
          ) : (
            <>
              <AppText variant="title" style={styles.heading}>
                {headerTitle}
              </AppText>
              <AppText variant="body" color="textSecondary">
                {params.mode === 'TASK'
                  ? 'Task discussion API foundation is registered for this task.'
                  : 'Direct chat API foundation is registered for this conversation.'}
              </AppText>
              {messagesQuery.data ? (
                <AppText variant="caption" color="neutral" style={styles.meta}>
                  {`${messagesQuery.data.messages.length} message(s) synchronized${params.highlightMessageId ? ` • Focused: ${params.highlightMessageId}` : ''}`}
                </AppText>
              ) : null}
            </>
          )}
        </AppCard>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  content: {
    padding: spacing.md,
  },
  heading: {
    marginBottom: spacing.sm,
  },
  meta: {
    marginTop: spacing.xs,
  },
});
