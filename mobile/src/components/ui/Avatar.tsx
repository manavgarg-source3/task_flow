import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { colors, radius } from '../../theme';
import { AppText } from './AppText';

export interface AvatarProps {
  name: string;
  size?: number;
  tone?: 'sand' | 'terracotta' | 'sage';
  style?: ViewStyle;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  size = 40,
  tone = 'sand',
  style,
}) => {
  const bg =
    tone === 'terracotta'
      ? colors.accentSoft
      : tone === 'sage'
        ? colors.statusSubmittedBg
        : colors.bgSecondary;

  const textColor =
    tone === 'terracotta'
      ? 'statusInProgressText'
      : tone === 'sage'
        ? 'statusSubmittedText'
        : 'textPrimary';

  return (
    <View
      accessibilityLabel={`${name} avatar`}
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: radius.full,
          backgroundColor: bg,
        },
        style,
      ]}>
      <AppText
        variant={size >= 44 ? 'bodyMedium' : 'caption'}
        color={textColor}
        style={styles.initials}>
        {getInitials(name)}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  initials: {
    fontWeight: '600',
  },
});
