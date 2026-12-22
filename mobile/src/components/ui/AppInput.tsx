import React, { useState } from 'react';
import {
  StyleSheet,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import {
  colors,
  fontFamilies,
  radius,
  spacing,
  touchTarget,
  typography,
} from '../../theme';
import { AppText } from './AppText';

export interface AppInputProps extends TextInputProps {
  label?: string;
  error?: string;
  helperText?: string;
  rightAccessory?: React.ReactNode;
  containerStyle?: ViewStyle;
}

export const AppInput: React.FC<AppInputProps> = ({
  label,
  error,
  helperText,
  rightAccessory,
  containerStyle,
  multiline,
  style,
  onFocus,
  onBlur,
  ...rest
}) => {
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? (
        <AppText variant="caption" color="textPrimary" style={styles.label}>
          {label}
        </AppText>
      ) : null}

      <View
        style={[
          styles.inputWrapper,
          multiline && styles.multilineWrapper,
          isFocused && styles.focusedBorder,
          Boolean(error) && styles.errorBorder,
        ]}>
        <TextInput
          placeholderTextColor={colors.textSecondary}
          selectionColor={colors.accentPrimary}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          style={[styles.input, multiline && styles.multilineInput, style]}
          onFocus={e => {
            setIsFocused(true);
            onFocus?.(e);
          }}
          onBlur={e => {
            setIsFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        {rightAccessory ? (
          <View style={styles.rightAccessory}>{rightAccessory}</View>
        ) : null}
      </View>

      {error ? (
        <AppText variant="micro" color="error" style={styles.helper}>
          {error}
        </AppText>
      ) : helperText ? (
        <AppText variant="micro" color="textSecondary" style={styles.helper}>
          {helperText}
        </AppText>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  label: {
    marginBottom: spacing.xs,
    fontFamily: fontFamilies.medium,
  },
  inputWrapper: {
    minHeight: touchTarget.inputHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  multilineWrapper: {
    minHeight: 96,
    alignItems: 'flex-start',
    paddingVertical: spacing.xs,
  },
  focusedBorder: {
    borderWidth: 1.5,
    borderColor: colors.accentPrimary,
  },
  errorBorder: {
    borderWidth: 1.5,
    borderColor: colors.error,
  },
  input: {
    flex: 1,
    ...typography.body,
    color: colors.textPrimary,
    paddingVertical: spacing.xs,
  },
  multilineInput: {
    minHeight: 80,
  },
  rightAccessory: {
    marginLeft: spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  helper: {
    marginTop: spacing.xxs,
  },
});
