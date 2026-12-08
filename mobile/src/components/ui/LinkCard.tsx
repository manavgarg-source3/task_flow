import React from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';
import { ExternalLink, Link2 } from 'lucide-react-native';
import { colors, radius, spacing, touchTarget } from '../../theme';
import { TaskLinkItem } from '../../types/domain';
import { validateExternalUrl } from '../../utils/urlValidator';
import { AppText } from './AppText';

export interface LinkCardProps {
  link: TaskLinkItem;
  allowLocalhostHttpInDev?: boolean;
}

export const LinkCard: React.FC<LinkCardProps> = ({
  link,
  allowLocalhostHttpInDev = false,
}) => {
  const handleOpen = async () => {
    const check = validateExternalUrl(link.url, { allowLocalhostHttpInDev });
    if (!check.isValid || !check.normalizedUrl) {
      Alert.alert('Invalid Link', check.error ?? 'This URL cannot be opened.');
      return;
    }

    try {
      const supported = await Linking.canOpenURL(check.normalizedUrl);
      if (!supported) {
        Alert.alert(
          'Unable to Open Link',
          'No application is available to handle this URL.',
        );
        return;
      }
      await Linking.openURL(check.normalizedUrl);
    } catch {
      Alert.alert(
        'Unable to Open Link',
        'Please verify the URL or check your internet connection.',
      );
    }
  };

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${link.label ?? link.domain}, ${link.url}`}
      onPress={handleOpen}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.iconBadge}>
        <Link2 size={16} color={colors.accentPrimary} strokeWidth={1.75} />
      </View>

      <View style={styles.textColumn}>
        <AppText variant="bodyMedium" numberOfLines={1}>
          {link.label || link.domain}
        </AppText>
        <AppText variant="caption" color="textSecondary" numberOfLines={1}>
          {link.url}
        </AppText>
      </View>

      <ExternalLink size={16} color={colors.textSecondary} strokeWidth={1.75} />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    minHeight: touchTarget.minHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pressed: {
    backgroundColor: colors.bgSecondary,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  textColumn: {
    flex: 1,
    marginRight: spacing.xs,
  },
});
