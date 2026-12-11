import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { AppCard, AppHeader, AppText } from '../../../components';
import { ApiClientError } from '../../../services/apiClient';
import { colors, spacing } from '../../../theme';
import {
  useConversationDetails,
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

/** Compatibility route for older chat links. */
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
                  ? 'This task conversation is unavailable right now. Return to the task and try again.'
                  : 'This conversation is unavailable right now. Open it from your chat list.'}
              </AppText>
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
});
