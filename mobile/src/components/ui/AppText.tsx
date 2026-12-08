import React from 'react';
import { Text, TextProps, TextStyle } from 'react-native';
import {
  colors,
  ColorToken,
  tabularNumsStyle,
  typography,
  TypographyVariant,
} from '../../theme';

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  color?: ColorToken;
  tabularNums?: boolean;
  align?: TextStyle['textAlign'];
}

export const AppText: React.FC<AppTextProps> = ({
  variant = 'body',
  color = 'textPrimary',
  tabularNums = false,
  align,
  style,
  children,
  ...rest
}) => {
  return (
    <Text
      style={[
        typography[variant],
        { color: colors[color] },
        tabularNums && tabularNumsStyle,
        align ? { textAlign: align } : undefined,
        style,
      ]}
      {...rest}>
      {children}
    </Text>
  );
};
