import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChevronRight, Plus, UserCheck } from 'lucide-react-native';
import { AppCard, AppText } from '../../../components';
import { usePersonalSummary } from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';

export interface PersonalProductivityCardProps {
  onOpenOverview: () => void;
  onQuickAdd: () => void;
}

export const PersonalProductivityCard: React.FC<
  PersonalProductivityCardProps
> = ({ onOpenOverview, onQuickAdd }) => {
  const { data: summary } = usePersonalSummary();

  return (
    <View style={styles.wrapper}>
      <View style={styles.sectionHeader}>
        <View style={styles.titleCluster}>
          <AppText variant="h2">My Productivity</AppText>
          <View style={styles.privatePill}>
            <UserCheck size={12} color={colors.accentSage} strokeWidth={2} />
            <AppText variant="micro" color="accentSage" style={styles.privateText}>
              Personal & Private
            </AppText>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Quick add personal task"
          onPress={onQuickAdd}
          style={styles.quickAddBtn}>
          <Plus size={14} color={colors.surface} strokeWidth={2.25} />
          <AppText variant="micro" color="surface" style={styles.quickAddText}>
            Add Personal
          </AppText>
        </Pressable>
      </View>

      <AppCard
        variant="surface"
        onPress={onOpenOverview}
        accessibilityLabel="Open My Productivity workspace"
        style={styles.card}>
        <View style={styles.metricsRow}>
          <View style={styles.metricCell}>
            <AppText variant="h2" tabularNums>
              {summary?.today ?? 0}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              Today
            </AppText>
          </View>
          <View style={styles.divider} />
          <View style={styles.metricCell}>
            <AppText variant="h2" color="accentPrimary" tabularNums>
              {summary?.inProgress ?? 0}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              In Progress
            </AppText>
          </View>
          <View style={styles.divider} />
          <View style={styles.metricCell}>
            <AppText variant="h2" color="success" tabularNums>
              {summary?.completed ?? 0}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              Completed
            </AppText>
          </View>
          <View style={styles.divider} />
          <View style={styles.metricCell}>
            <AppText variant="h2" color="error" tabularNums>
              {summary?.overdue ?? 0}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              Overdue
            </AppText>
          </View>
        </View>

        <View style={styles.footer}>
          <AppText
            variant="caption"
            color="textSecondary"
            style={styles.footerText}>
            Separate from organization tasks · {summary?.total ?? 0} active personal tasks
          </AppText>
          <ChevronRight size={16} color={colors.textSecondary} strokeWidth={1.75} />
        </View>
      </AppCard>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: spacing.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  titleCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    flex: 1,
    minWidth: 0,
  },
  privatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.statusSubmittedBg,
    borderWidth: 1,
    borderColor: colors.statusSubmittedBorder,
  },
  privateText: {
    marginLeft: 4,
  },
  quickAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    backgroundColor: colors.accentSage,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  quickAddText: {
    marginLeft: 4,
  },
  card: {
    paddingVertical: spacing.md,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metricCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  divider: {
    width: 1,
    height: 28,
    backgroundColor: colors.border,
  },
  footer: {
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerText: {
    flex: 1,
    marginRight: spacing.xs,
  },
});
