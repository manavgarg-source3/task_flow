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
  subtitle: {
    marginBottom: spacing.xl,
  },
  spinner: {
    marginTop: spacing.sm,
  },
});
