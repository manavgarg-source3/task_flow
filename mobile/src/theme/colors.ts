export const colors = {
  // Core Warm Minimal Surfaces & Backgrounds
  bgPrimary: '#F5F1E9', // Warm Ivory
  bgSecondary: '#EEE9DF', // Soft Sand
  sandPressed: '#E6DFD3',
  surface: '#FFFCF7', // Warm White
  border: '#E5DED2',

  // Typography
  textPrimary: '#292A26', // Deep Charcoal
  textSecondary: '#77766E', // Muted Grey

  // Brand & Semantic Accents
  accentPrimary: '#A66B52', // Muted Terracotta
  accentPrimaryPressed: '#8F5942',
  accentSoft: '#EFE0D6',
  accentSage: '#75816B', // Natural Sage

  // Semantic Status Colors
  success: '#64816A',
  warning: '#B68A49',
  error: '#B65F52',
  neutral: '#89877F',

  // Status Pill Surfaces & Borders
  statusNotStartedBg: '#EEE9DF',
  statusNotStartedBorder: '#E5DED2',
  statusNotStartedText: '#66655E',

  statusInProgressBg: '#EFE0D6',
  statusInProgressBorder: '#E2C8BA',
  statusInProgressText: '#8E543B',

  statusSubmittedBg: '#EAEFE7',
  statusSubmittedBorder: '#D4DDD0',
  statusSubmittedText: '#55614C',

  statusApprovedBg: '#E4EFE6',
  statusApprovedBorder: '#C8DEC9',
  statusApprovedText: '#4B6651',

  statusRejectedBg: '#F6E6E4',
  statusRejectedBorder: '#E8C9C5',
  statusRejectedText: '#9E4B3F',

  statusCancelledBg: '#EEE9DF',
  statusCancelledBorder: '#E5DED2',
  statusCancelledText: '#77766E',

  // Warm Break Status Tokens (Amber, distinct from error/red)
  statusBreakBg: '#F7EFE1',
  statusBreakBorder: '#E5CFA8',
  statusBreakText: '#8E6224',

  // Overlays
  backdrop: 'rgba(41, 42, 38, 0.35)',
  transparent: 'transparent',
} as const;

export type ColorToken = keyof typeof colors;
