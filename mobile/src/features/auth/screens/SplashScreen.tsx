import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { CheckSquare } from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';

export const SplashScreen: React.FC = () => {
  return (
    <View style={styles.container}>
      <View style={styles.brandMark}>
        <CheckSquare size={28} color={colors.surface} strokeWidth={1.75} />
      </View>
      <View style={styles.divisionBadge}>
        <AppText variant="micro" color="accentPrimary" style={styles.divisionText}>
          CAD · COMPUTER APPLICATION DIVISION
        </AppText>
      </View>
      <AppText variant="display" color="textPrimary" style={styles.title}>
        TaskFlow
      </AppText>
      <AppText variant="caption" color="textSecondary" style={styles.subtitle}>
        Restoring your workspace session...
      </AppText>
      <ActivityIndicator
        size="small"
        color={colors.accentPrimary}
        style={styles.spinner}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
  },
  brandMark: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    backgroundColor: colors.accentPrimary,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  title: {
    marginBottom: spacing.xxs,
  },
  divisionBadge: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    marginBottom: spacing.xs,
  },
  divisionText: {
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  subtitle: {
    marginBottom: spacing.xl,
  },
  spinner: {
    marginTop: spacing.sm,
  },
});
