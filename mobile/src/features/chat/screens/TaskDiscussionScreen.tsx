import React from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import {
  Calendar,
  ExternalLink,
  Search,
  Users,
  WifiOff,
} from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import {
  AppCard,
  AppHeader,
  AppText,
  ConfirmModal,
  ErrorState,
  PriorityPill,
  StatusPill,
} from '../../../components';
import { ApiClientError } from '../../../services/apiClient';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { formatShortDateTime } from '../../../utils/taskLifecycle';
import { ChatEmptyState } from '../components/ChatEmptyState';
import { ChatTypingIndicator } from '../components/ChatTypingIndicator';
import { MessageActionMenu } from '../components/MessageActionMenu';
import { MessageComposer } from '../components/MessageComposer';
import { MessageList } from '../components/MessageList';
import { useTaskConversation } from '../hooks/useChatQueries';
import { useChatThreadController } from '../hooks/useChatThreadController';

type TaskDiscussionRoute = RouteProp<
  {
    TaskDiscussion: {
      taskId?: string;
      conversationId?: string;
      title?: string;
      highlightMessageId?: string;
    };
  },
  'TaskDiscussion'
>;

export const TaskDiscussionScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<TaskDiscussionRoute>();
  const currentUser = useAppSelector(state => state.auth.user);
  const params = route.params ?? {};

  const taskConvQuery = useTaskConversation(
    params.taskId,
    Boolean(!params.conversationId && params.taskId),
  );
  const resolvedConversationId =
    params.conversationId ?? taskConvQuery.data?.id ?? undefined;

  const controller = useChatThreadController({
    conversationId: resolvedConversationId,
    conversationType: 'TASK',
    currentUser,
    initialHighlightMessageId: params.highlightMessageId,
  });

  const conversation = controller.conversation ?? taskConvQuery.data;
  const taskSummary = conversation?.task ?? null;
  const resolvedTaskId = params.taskId ?? taskSummary?.id;

  const taskErr = taskConvQuery.error as ApiClientError | null;
  const isDenied =
    controller.isAccessRevoked ||
    taskErr?.status === 403 ||
    taskErr?.status === 404 ||
    taskErr?.code === 'FORBIDDEN' ||
    taskErr?.code === 'NOT_FOUND';

  const activeParticipants = conversation?.participants ?? [];
  const headerSubtitle =
    taskSummary?.title ?? params.title ?? 'Organization Task';
  const showReconnecting =
    controller.socketState === 'reconnecting' ||
    controller.socketState === 'disconnected';

  const handleOpenTaskDetails = () => {
    if (!resolvedTaskId) return;
    if (currentUser?.role === 'ADMIN') {
      navigation.navigate('AdminTaskDetails', { taskId: resolvedTaskId });
    } else {
      navigation.navigate('EmployeeTaskDetails', { taskId: resolvedTaskId });
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior="padding">
      <AppHeader
        title={isDenied ? 'Discussion Unavailable' : 'Task Discussion'}
        subtitle={isDenied ? undefined : headerSubtitle}
        onBack={() => navigation.goBack()}
        rightAction={
          !isDenied ? (
            <View style={styles.headerActions}>
              {resolvedConversationId ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Search task discussion"
                  onPress={() =>
                    navigation.navigate('ChatSearch', {
                      conversationId: resolvedConversationId,
                      conversationTitle: headerSubtitle,
                    })
                  }
                  style={styles.iconBtn}>
                  <Search size={17} color={colors.textPrimary} strokeWidth={1.75} />
                </Pressable>
              ) : null}
              {resolvedTaskId ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View task details"
                  onPress={handleOpenTaskDetails}
                  style={styles.viewTaskBtn}>
                  <AppText variant="micro" color="accentPrimary">
                    View Task
                  </AppText>
                  <ExternalLink
                    size={13}
                    color={colors.accentPrimary}
                    strokeWidth={1.75}
                  />
                </Pressable>
              ) : null}
            </View>
          ) : undefined
        }
      />

      {showReconnecting && !isDenied ? (
        <View style={styles.offlineStrip}>
          <WifiOff size={13} color={colors.warning} strokeWidth={1.75} />
          <AppText variant="micro" color="textSecondary">
            {controller.socketState === 'reconnecting'
              ? 'Reconnecting task discussion...'
              : 'Offline · Task events and replies will sync on reconnect'}
          </AppText>
        </View>
      ) : null}

      {isDenied ? (
        <View style={styles.centerWrap}>
          <ChatEmptyState
            variant="revoked"
            title="Access Unavailable"
            message="You no longer have permission to access this task discussion."
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (taskConvQuery.isError && !conversation) ||
        (controller.detailsQuery.isError && !controller.detailsQuery.data) ||
        (controller.messagesQuery.isError && controller.messages.length === 0) ? (
        <ErrorState
          title="Unable to load task discussion"
          message="Check your network connection and try again."
          onRetry={() => {
            if (params.taskId && !params.conversationId) {
              taskConvQuery.refetch();
            }
            controller.detailsQuery.refetch();
            controller.messagesQuery.refetch();
          }}
        />
      ) : (
        <View style={styles.body}>
          {/* Sticky Task Context Banner */}
          {taskSummary ? (
            <View style={styles.contextWrap}>
              <AppCard variant="sand" style={styles.contextCard}>
                <View style={styles.contextTopRow}>
                  <AppText
                    variant="bodyMedium"
                    numberOfLines={2}
                    style={styles.taskTitle}>
                    {taskSummary.title}
                  </AppText>
                  <View style={styles.pillsRow}>
                    <StatusPill status={taskSummary.status} />
                    <PriorityPill priority={taskSummary.priority} />
                  </View>
                </View>

                <View style={styles.contextMetaRow}>
                  <View style={styles.metaItem}>
                    <Calendar
                      size={12}
                      color={colors.textSecondary}
                      strokeWidth={1.75}
                    />
                    <AppText variant="micro" color="textSecondary">
                      Due {formatShortDateTime(taskSummary.submissionDeadline)}
                    </AppText>
                  </View>
                  <View style={styles.metaItem}>
                    <Users
                      size={12}
                      color={colors.textSecondary}
                      strokeWidth={1.75}
                    />
                    <AppText variant="micro" color="textSecondary" numberOfLines={1}>
                      {taskSummary.assignee
                        ? `${taskSummary.assignee.fullName} · ${activeParticipants.length} active`
                        : `${activeParticipants.length} participants`}
                    </AppText>
                  </View>
                </View>
              </AppCard>
            </View>
          ) : null}

          <MessageList
            messages={controller.messages}
            currentUserId={currentUser?.id}
            showSenderNames
            highlightedMessageId={controller.highlightedMessageId}
            unreadMessageIds={controller.unreadMessageIds}
            isLoading={
              taskConvQuery.isLoading ||
              controller.detailsQuery.isLoading ||
              controller.messagesQuery.isLoading
            }
            hasMoreOlder={controller.hasMoreOlder}
            isLoadingOlder={controller.isLoadingOlder}
            emptyTitle="No task discussion yet"
            emptyMessage="Ask questions about task requirements, clarify deadlines, or share progress updates."
            onLoadOlder={controller.handleLoadOlder}
            onOpenActions={controller.setActionMenuMessage}
            onPressReplyPreview={controller.handleJumpToMessage}
            onToggleReaction={controller.handleToggleReaction}
            onRetryFailed={controller.handleRetryFailed}
          />

          <ChatTypingIndicator label={controller.typingLabel} />

          <MessageComposer
            value={controller.composerText}
            onChangeText={controller.handleChangeComposerText}
            onSubmit={controller.handleSubmitMessage}
            replyingTo={controller.replyingTo}
            onCancelReply={controller.cancelReply}
            editingMessage={controller.editingMessage}
            onCancelEdit={controller.handleCancelEdit}
            disabled={
              !resolvedConversationId ||
              taskConvQuery.isLoading ||
              controller.detailsQuery.isLoading
            }
            isSubmitting={controller.isSubmitting}
            errorBanner={controller.composerError}
            placeholder="Discuss this task..."
          />
        </View>
      )}

      <MessageActionMenu
        visible={Boolean(controller.actionMenuMessage)}
        message={controller.actionMenuMessage}
        currentUserId={currentUser?.id}
        onClose={() => controller.setActionMenuMessage(null)}
        onReply={controller.handleStartReply}
        onEdit={controller.handleStartEdit}
        onDelete={controller.setConfirmDeleteMessage}
        onToggleReaction={controller.handleToggleReaction}
        onCopy={controller.handleCopyMessage}
      />

      <ConfirmModal
        visible={Boolean(controller.confirmDeleteMessage)}
        title="Delete message?"
        message="This removes the message text for all task participants while keeping reply chains intact."
        confirmLabel="Delete"
        destructive
        onConfirm={controller.handleConfirmDelete}
        onCancel={() => controller.setConfirmDeleteMessage(null)}
      />
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  iconBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewTaskBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: touchTarget.minHeight,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.statusInProgressBorder,
  },
  offlineStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgSecondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  centerWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  body: {
    flex: 1,
  },
  contextWrap: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  contextCard: {
    padding: spacing.sm + 2,
  },
  contextTopRow: {
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  taskTitle: {
    flexShrink: 1,
  },
  pillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  contextMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
