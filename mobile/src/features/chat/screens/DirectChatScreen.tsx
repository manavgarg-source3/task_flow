import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { ArrowLeft, Search, WifiOff } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSelector } from '../../../app/store';
import {
  AppText,
  Avatar,
  ConfirmModal,
  ErrorState,
} from '../../../components';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { ChatEmptyState } from '../components/ChatEmptyState';
import { ChatKeyboardContainer } from '../components/ChatKeyboardContainer';
import { ChatPresenceIndicator } from '../components/ChatPresenceIndicator';
import { ChatTypingIndicator } from '../components/ChatTypingIndicator';
import { MessageActionMenu } from '../components/MessageActionMenu';
import { MessageComposer } from '../components/MessageComposer';
import { MessageList } from '../components/MessageList';
import {
  useChatParticipantPresence,
  useCreateDirectConversation,
} from '../hooks/useChatQueries';
import { useChatThreadController } from '../hooks/useChatThreadController';

type DirectChatRoute = RouteProp<
  {
    DirectChat: {
      conversationId?: string;
      recipientId?: string;
      recipientName?: string;
      highlightMessageId?: string;
    };
  },
  'DirectChat'
>;

export const DirectChatScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<DirectChatRoute>();
  const insets = useSafeAreaInsets();
  const currentUser = useAppSelector(state => state.auth.user);
  const params = route.params ?? {};

  const createDirectMutation = useCreateDirectConversation();
  const [resolvedConversationId, setResolvedConversationId] = useState<
    string | undefined
  >(params.conversationId);

  useEffect(() => {
    setResolvedConversationId(params.conversationId);
  }, [params.conversationId]);

  useEffect(() => {
    if (resolvedConversationId || !params.recipientId) {
      return;
    }
    const payload =
      currentUser?.role === 'ADMIN'
        ? { employeeId: params.recipientId }
        : { adminId: params.recipientId };
    createDirectMutation
      .mutateAsync(payload)
      .then(conv => {
        setResolvedConversationId(conv.id);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedConversationId, params.recipientId, currentUser?.role]);

  const controller = useChatThreadController({
    conversationId: resolvedConversationId,
    conversationType: 'DIRECT',
    currentUser,
    initialHighlightMessageId: params.highlightMessageId,
  });

  const otherParticipant = controller.conversation?.otherParticipant ?? null;
  const displayName =
    otherParticipant?.fullName ?? params.recipientName ?? 'Direct Chat';
  const presence = useChatParticipantPresence(
    otherParticipant?.id ?? params.recipientId,
    otherParticipant?.isOnline,
    otherParticipant?.lastSeenAt,
  );

  const showReconnecting =
    controller.socketState === 'reconnecting' ||
    controller.socketState === 'disconnected';
  const isDenied = controller.isAccessRevoked || createDirectMutation.isError;

  return (
    <ChatKeyboardContainer style={styles.root}>
      {/* Custom Warm Minimal Chat Header */}
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, spacing.sm) },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
          onPress={() => navigation.goBack()}
          style={styles.backBtn}>
          <ArrowLeft size={20} color={colors.textPrimary} strokeWidth={1.75} />
        </Pressable>

        <Avatar
          name={displayName}
          size={38}
          tone={otherParticipant?.role === 'ADMIN' ? 'terracotta' : 'sage'}
          style={styles.avatar}
        />

        <View style={styles.headerMeta}>
          <AppText variant="h2" numberOfLines={1}>
            {isDenied ? 'Conversation Unavailable' : displayName}
          </AppText>
          {!isDenied ? (
            <ChatPresenceIndicator
              isOnline={presence.isOnline}
              lastSeenAt={presence.lastSeenAt}
              labelPrefix={
                otherParticipant?.jobTitle ??
                (otherParticipant?.role === 'ADMIN' ? 'Admin' : undefined)
              }
            />
          ) : null}
        </View>

        {resolvedConversationId && !isDenied ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search in conversation"
            hitSlop={8}
            onPress={() =>
              navigation.navigate('ChatSearch', {
                conversationId: resolvedConversationId,
                conversationTitle: displayName,
              })
            }
            style={styles.searchBtn}>
            <Search size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
        ) : null}
      </View>

      {showReconnecting && !isDenied ? (
        <View style={styles.offlineStrip}>
          <WifiOff size={13} color={colors.warning} strokeWidth={1.75} />
          <AppText variant="micro" color="textSecondary">
            {controller.socketState === 'reconnecting'
              ? 'Reconnecting chat...'
              : 'You are offline. Messages will send when you reconnect.'}
          </AppText>
        </View>
      ) : null}

      {isDenied ? (
        <View style={styles.centerWrap}>
          <ChatEmptyState
            variant="revoked"
            title="Access Unavailable"
            message="You do not have permission to view this conversation or it could not be opened."
            actionLabel="Go Back"
            onAction={() => navigation.goBack()}
          />
        </View>
      ) : (controller.detailsQuery.isError && !controller.detailsQuery.data) ||
        (controller.messagesQuery.isError && controller.messages.length === 0) ? (
        <ErrorState
          title="Could not load chat"
          message="Check your connection and try loading this conversation again."
          onRetry={() => {
            controller.detailsQuery.refetch();
            controller.messagesQuery.refetch();
          }}
        />
      ) : (
        <View style={styles.body}>
          <MessageList
            messages={controller.messages}
            currentUserId={currentUser?.id}
            showSenderNames={false}
            highlightedMessageId={controller.highlightedMessageId}
            unreadMessageIds={controller.unreadMessageIds}
            isLoading={
              createDirectMutation.isPending ||
              controller.detailsQuery.isLoading ||
              controller.messagesQuery.isLoading
            }
            hasMoreOlder={controller.hasMoreOlder}
            isLoadingOlder={controller.isLoadingOlder}
            emptyTitle={`Start chatting with ${displayName.split(' ')[0]}`}
            emptyMessage="Send a direct message for instructions, questions, or updates."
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
            disabled={!resolvedConversationId || controller.detailsQuery.isLoading}
            isSubmitting={controller.isSubmitting}
            errorBanner={controller.composerError}
            placeholder={`Message ${displayName.split(' ')[0]}...`}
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
        message="This will replace the message with a deleted placeholder for all participants while preserving reply context."
        confirmLabel="Delete"
        destructive
        onConfirm={controller.handleConfirmDelete}
        onCancel={() => controller.setConfirmDeleteMessage(null)}
      />
    </ChatKeyboardContainer>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgPrimary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  backBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  avatar: {
    marginRight: spacing.sm,
  },
  headerMeta: {
    flex: 1,
    marginRight: spacing.xs,
  },
  searchBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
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
});
