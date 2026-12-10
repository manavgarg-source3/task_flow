import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ClipboardList } from 'lucide-react-native';
import { AppText, Avatar, StatusPill } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { ChatConversation } from '../types/chatTypes';
import {
  formatConversationDisplayTitle,
  formatConversationTimestamp,
  formatUnreadBadge,
} from '../utils/chatHelpers';

export interface ConversationListItemProps {
  conversation: ChatConversation;
  isOnlineOverride?: boolean;
  onPress: (conversation: ChatConversation) => void;
}

export const ConversationListItem: React.FC<ConversationListItemProps> = React.memo(
  ({ conversation, isOnlineOverride, onPress }) => {
    const isTask = conversation.type === 'TASK';
    const title = formatConversationDisplayTitle(conversation);
    const unreadBadge = formatUnreadBadge(conversation.unreadCount);
    const isOnline =
      !isTask &&
      (isOnlineOverride ?? conversation.otherParticipant?.isOnline ?? false);
    const timestamp = formatConversationTimestamp(
      conversation.lastMessage?.createdAt ??
        conversation.lastMessageAt ??
        conversation.updatedAt,
    );

    const previewPrefix =
      conversation.lastMessage &&
      conversation.lastMessage.senderType === 'USER' &&
      isTask
        ? `${conversation.lastMessage.senderName.split(' ')[0]}: `
        : '';
    const previewText = conversation.lastMessage
      ? `${previewPrefix}${conversation.lastMessage.content}`
      : isTask
        ? 'No messages yet in this task discussion'
        : 'No messages yet · Tap to start chatting';

    const subtitleMeta = isTask
      ? conversation.assignmentGroup
        ? `${conversation.assignmentGroup.sourceTeamName ? `${conversation.assignmentGroup.sourceTeamName} · ` : ''}${conversation.assignmentGroup.participantCount} members (Individual batch)`
        : conversation.task?.sourceTeamName
          ? `${conversation.task.sourceTeamName} · ${conversation.participants.length} active`
          : conversation.task?.assignee
            ? `Assigned: ${conversation.task.assignee.fullName}`
            : 'Task Discussion'
      : conversation.otherParticipant?.jobTitle ??
        (conversation.otherParticipant?.role === 'ADMIN'
          ? 'Administrator'
          : 'Team Member');

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${isTask ? 'Task discussion' : 'Direct chat'} ${title}${unreadBadge ? `, ${unreadBadge} unread` : ''}`}
        onPress={() => onPress(conversation)}
        style={({ pressed }) => [
          styles.row,
          conversation.unreadCount > 0 && styles.rowUnread,
          pressed && styles.rowPressed,
        ]}>
        <View style={styles.avatarWrap}>
          {isTask ? (
            <View style={styles.taskBadge}>
              <ClipboardList
                size={20}
                color={colors.accentPrimary}
                strokeWidth={1.75}
              />
            </View>
          ) : (
            <Avatar
              name={title}
              size={44}
              tone={
                conversation.otherParticipant?.role === 'ADMIN'
                  ? 'terracotta'
                  : 'sage'
              }
            />
          )}
          {!isTask && isOnline ? <View style={styles.onlineDot} /> : null}
        </View>

        <View style={styles.body}>
          <View style={styles.topLine}>
            <View style={styles.titleRow}>
              {isTask ? (
                <View style={styles.typePill}>
                  <AppText variant="micro" color="statusInProgressText">
                    TASK
                  </AppText>
                </View>
              ) : null}
              <AppText
                variant={conversation.unreadCount > 0 ? 'bodyMedium' : 'body'}
                numberOfLines={1}
                style={[
                  styles.title,
                  conversation.unreadCount > 0 && styles.unreadBold,
                ]}>
                {title}
              </AppText>
            </View>
            {timestamp ? (
              <AppText
                variant="micro"
                color={conversation.unreadCount > 0 ? 'accentPrimary' : 'textSecondary'}
                style={styles.time}>
                {timestamp}
              </AppText>
            ) : null}
          </View>

          <View style={styles.metaLine}>
            <AppText
              variant="micro"
              color="textSecondary"
              numberOfLines={1}
              style={styles.subtitleMeta}>
              {subtitleMeta}
            </AppText>
            {isTask && conversation.task?.status ? (
              <StatusPill status={conversation.task.status} />
            ) : null}
          </View>

          <View style={styles.bottomLine}>
            <AppText
              variant="caption"
              color={conversation.unreadCount > 0 ? 'textPrimary' : 'textSecondary'}
              numberOfLines={1}
              style={[
                styles.preview,
                conversation.unreadCount > 0 && styles.unreadBold,
              ]}>
              {previewText}
            </AppText>
            {unreadBadge ? (
              <View style={styles.unreadPill}>
                <AppText variant="micro" style={styles.unreadText}>
                  {unreadBadge}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  },
);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  rowUnread: {
    borderColor: colors.accentPrimaryPressed,
  },
  rowPressed: {
    backgroundColor: colors.bgSecondary,
  },
  avatarWrap: {
    position: 'relative',
    marginRight: spacing.sm + 2,
  },
  taskBadge: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 11,
    height: 11,
    borderRadius: radius.full,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  body: {
    flex: 1,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: spacing.xs,
  },
  typePill: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginRight: spacing.xs,
  },
  title: {
    flex: 1,
  },
  time: {
    flexShrink: 0,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    gap: spacing.xs,
  },
  subtitleMeta: {
    flex: 1,
  },
  bottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  preview: {
    flex: 1,
  },
  unreadBold: {
    fontWeight: '700',
  },
  unreadPill: {
    minWidth: 22,
    height: 20,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    color: colors.surface,
    fontWeight: '600',
  },
});
