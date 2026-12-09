import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Flag,
  Send,
  UserPlus,
  XCircle,
} from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { ChatMessage } from '../types/chatTypes';
import { formatChatTime, parseSystemTaskMessage } from '../utils/chatHelpers';

export interface TaskSystemMessageProps {
  message: ChatMessage;
  highlighted?: boolean;
  onPressReply?: (message: ChatMessage) => void;
}

export const TaskSystemMessage: React.FC<TaskSystemMessageProps> = ({
  message,
  highlighted = false,
  onPressReply,
}) => {
  const parsed = parseSystemTaskMessage(message);
  const eventType = parsed?.eventType;

  let Icon = Send;
  let iconColor: string = colors.textSecondary;
  switch (eventType) {
    case 'TASK_ASSIGNED':
      Icon = UserPlus;
      iconColor = colors.accentSage;
      break;
    case 'TASK_REASSIGNED':
      Icon = ArrowRightLeft;
      iconColor = colors.accentPrimary;
      break;
    case 'DEADLINE_CHANGED':
      Icon = CalendarClock;
      iconColor = colors.warning;
      break;
    case 'PRIORITY_CHANGED':
      Icon = Flag;
      iconColor = colors.accentPrimary;
      break;
    case 'TASK_SUBMITTED':
      Icon = Send;
      iconColor = colors.accentSage;
      break;
    case 'TASK_APPROVED':
      Icon = CheckCircle2;
      iconColor = colors.success;
      break;
    case 'TASK_REJECTED':
      Icon = XCircle;
      iconColor = colors.error;
      break;
    default:
      Icon = Send;
      iconColor = colors.textSecondary;
  }

  return (
    <View style={styles.wrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Task event: ${parsed?.text ?? message.content}. Double tap to reply`}
        onLongPress={() => onPressReply?.(message)}
        onPress={() => onPressReply?.(message)}
        style={({ pressed }) => [
          styles.pill,
          highlighted && styles.pillHighlighted,
          pressed && styles.pillPressed,
        ]}>
        <Icon size={13} color={iconColor} strokeWidth={1.75} style={styles.icon} />
        <View style={styles.textCol}>
          <AppText variant="caption" color="textPrimary">
            {parsed?.text ?? message.content}
          </AppText>
          <AppText variant="micro" color="textSecondary" style={styles.time}>
            {formatChatTime(message.createdAt)}
          </AppText>
        </View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    maxWidth: '92%',
  },
  pillHighlighted: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  pillPressed: {
    opacity: 0.85,
  },
  icon: {
    marginTop: 2,
    marginRight: spacing.xs,
  },
  textCol: {
    flexShrink: 1,
  },
  time: {
    marginTop: 2,
  },
});
