import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Calendar, Clock, Link2 } from 'lucide-react-native';
import { colors, spacing } from '../../theme';
import { TaskSummary } from '../../types/domain';
import { AppCard } from './AppCard';
import { AppText } from './AppText';
import { Avatar } from './Avatar';
import { PriorityPill } from './PriorityPill';
import { StatusPill } from './StatusPill';

export interface TaskCardProps {
  task: TaskSummary;
  onPress?: (taskId: string) => void;
  showAssignee?: boolean;
}

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  onPress,
  showAssignee = true,
}) => {
  return (
    <AppCard
      elevated
      onPress={onPress ? () => onPress(task.id) : undefined}
      accessibilityLabel={`Task: ${task.title}, status ${task.status}`}>
      <View style={styles.topRow}>
        <StatusPill status={task.status} />
        <PriorityPill priority={task.priority} />
      </View>

      <AppText
        variant="title"
        color="textPrimary"
        numberOfLines={2}
        style={styles.title}>
        {task.title}
      </AppText>

      <AppText
        variant="caption"
        color="textSecondary"
        numberOfLines={2}
        style={styles.description}>
        {task.description}
      </AppText>

      <View style={styles.divider} />

      <View style={styles.footerRow}>
        {showAssignee ? (
          <View style={styles.assigneeRow}>
            <Avatar name={task.assigneeName} size={24} tone="sand" />
            <AppText
              variant="caption"
              color="textSecondary"
              numberOfLines={1}
              style={styles.assigneeName}>
              {task.assigneeName}
            </AppText>
          </View>
        ) : (
          <View style={styles.metaLeft}>
            {task.referenceLinksCount ? (
              <View style={styles.metaItem}>
                <Link2 size={13} color={colors.textSecondary} strokeWidth={1.75} />
                <AppText
                  variant="micro"
                  color="textSecondary"
                  numberOfLines={1}
                  style={styles.metaText}>
                  {task.referenceLinksCount} {task.referenceLinksCount === 1 ? 'link' : 'links'}
                </AppText>
              </View>
            ) : null}
          </View>
        )}

        <View style={styles.deadlineRow}>
          {task.isOverdue ? (
            <View style={styles.overdueTag}>
              <Clock size={13} color={colors.error} strokeWidth={1.75} />
              <AppText
                variant="micro"
                color="error"
                numberOfLines={1}
                style={styles.overdueText}>
                {task.overdueLabel ?? 'Overdue'}
              </AppText>
            </View>
          ) : (
            <View style={styles.metaItem}>
              <Calendar size={13} color={colors.textSecondary} strokeWidth={1.75} />
              <AppText
                variant="micro"
                color="textSecondary"
                numberOfLines={1}
                style={styles.metaText}>
                Due {task.submissionDeadline}
              </AppText>
            </View>
          )}
        </View>
      </View>
    </AppCard>
  );
};

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  title: {
    marginBottom: spacing.xxs,
  },
  description: {
    marginBottom: spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  assigneeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 110,
    marginRight: spacing.xs,
  },
  assigneeName: {
    marginLeft: spacing.xs,
    flexShrink: 1,
  },
  metaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  metaText: {
    marginLeft: spacing.xxs,
    flexShrink: 1,
  },
  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  overdueTag: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  overdueText: {
    marginLeft: spacing.xxs,
    flexShrink: 1,
  },
});
