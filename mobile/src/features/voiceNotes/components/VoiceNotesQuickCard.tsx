import React from 'react';
import { StyleSheet, View } from 'react-native';
import { FolderOpen, Mic } from 'lucide-react-native';
import { AppButton, AppCard, AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';

export interface VoiceNotesQuickCardProps {
  savedCount: number;
  pendingLocalCount?: number;
  onPressRecord: () => void;
  onPressLibrary: () => void;
}

export const VoiceNotesQuickCard: React.FC<VoiceNotesQuickCardProps> = ({
  savedCount,
  pendingLocalCount = 0,
  onPressRecord,
  onPressLibrary,
}) => {
  return (
    <AppCard style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <View style={styles.iconBox}>
            <Mic size={18} color={colors.accentPrimary} strokeWidth={1.75} />
          </View>
          <View style={styles.titleTextWrap}>
            <AppText variant="bodyMedium">Voice Notes</AppText>
            <AppText variant="caption" color="textSecondary">
              Private discussion recordings & timestamp markers
            </AppText>
          </View>
        </View>
        <View style={styles.countBadge}>
          <AppText variant="micro" color="accentPrimary" tabularNums>
            {savedCount} saved
          </AppText>
        </View>
      </View>

      {pendingLocalCount > 0 ? (
        <View style={styles.recoveryBanner}>
          <AppText variant="caption" color="statusBreakText">
            {pendingLocalCount} local{' '}
            {pendingLocalCount === 1 ? 'recording needs' : 'recordings need'} upload sync
          </AppText>
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        <AppButton
          label="Record Discussion"
          onPress={onPressRecord}
          fullWidth={false}
          leftIcon={<Mic size={16} color={colors.surface} strokeWidth={1.75} />}
          style={styles.actionBtn}
        />
        <AppButton
          label="My Voice Notes"
          variant="secondary"
          onPress={onPressLibrary}
          fullWidth={false}
          leftIcon={
            <FolderOpen size={16} color={colors.textPrimary} strokeWidth={1.75} />
          }
          style={styles.actionBtn}
        />
      </View>
    </AppCard>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: spacing.sm,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleTextWrap: {
    flex: 1,
  },
  countBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  recoveryBanner: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.statusBreakBg,
    borderWidth: 1,
    borderColor: colors.statusBreakBorder,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  actionBtn: {
    flex: 1,
    minWidth: 140,
  },
});
