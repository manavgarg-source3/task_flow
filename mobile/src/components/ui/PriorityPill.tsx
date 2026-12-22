import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius, spacing } from '../../theme';
import { TaskPriority } from '../../types/domain';
import { AppText } from './AppText';

export interface PriorityPillProps {
  priority: TaskPriority;
}

const PRIORITY_CONFIG: Record<
  TaskPriority,
  { label: string; dotColor: string; isUrgent?: boolean }
> = {
  LOW: { label: 'Low', dotColor: colors.neutral },
  MEDIUM: { label: 'Medium', dotColor: colors.accentSage },
  HIGH: { label: 'High', dotColor: colors.warning },
  URGENT: { label: 'Urgent', dotColor: colors.error, isUrgent: true },
};

export const PriorityPill: React.FC<PriorityPillProps> = ({ priority }) => {
  const cfg = PRIORITY_CONFIG[priority];

  return (
    <View
      accessibilityLabel={`Priority: ${cfg.label}`}
      style={[styles.container, cfg.isUrgent && styles.urgentContainer]}>
      <View style={[styles.dot, { backgroundColor: cfg.dotColor }]} />
      <AppText
        variant="micro"
        style={{
          color: cfg.isUrgent ? colors.statusRejectedText : colors.textSecondary,
        }}>
        {cfg.label}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.full,
  },
  urgentContainer: {
    backgroundColor: colors.statusRejectedBg,
    borderWidth: 1,
    borderColor: colors.statusRejectedBorder,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
    marginRight: spacing.xxs + 2,
  },
});
