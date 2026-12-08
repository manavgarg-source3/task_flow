import { Platform, TextStyle } from 'react-native';

export const fontFamilies = {
  regular: 'PlusJakartaSans-Regular',
  medium: 'PlusJakartaSans-Medium',
  semiBold: 'PlusJakartaSans-SemiBold',
  bold: 'PlusJakartaSans-Bold',
} as const;

export type TypographyVariant =
  | 'display'
  | 'h1'
  | 'h2'
  | 'title'
  | 'body'
  | 'bodyMedium'
  | 'caption'
  | 'micro';

// On Android, pairing custom fontFamily with fontWeight can cause fallback to system Roboto.
const weightStyle = (
  family: string,
  iosWeight: TextStyle['fontWeight'],
): TextStyle =>
  Platform.select({
    ios: { fontFamily: family, fontWeight: iosWeight },
    android: { fontFamily: family },
    default: { fontFamily: family },
  }) ?? { fontFamily: family };

export const typography: Record<TypographyVariant, TextStyle> = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.4,
    ...weightStyle(fontFamilies.semiBold, '600'),
  },
  h1: {
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
    ...weightStyle(fontFamilies.semiBold, '600'),
  },
  h2: {
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
    ...weightStyle(fontFamilies.semiBold, '600'),
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.1,
    ...weightStyle(fontFamilies.semiBold, '600'),
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    letterSpacing: 0,
    ...weightStyle(fontFamilies.regular, '400'),
  },
  bodyMedium: {
    fontSize: 15,
    lineHeight: 22,
    letterSpacing: 0,
    ...weightStyle(fontFamilies.medium, '500'),
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
    ...weightStyle(fontFamilies.regular, '400'),
  },
  micro: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.1,
    ...weightStyle(fontFamilies.medium, '500'),
  },
};

export const tabularNumsStyle: TextStyle = {
  fontVariant: ['tabular-nums'],
};
