import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { AlertCircle } from 'lucide-react-native';
import { colors, radius, shadows, spacing } from '../../theme';
import { AppButton } from './AppButton';
import { AppText } from './AppText';

export interface ErrorPopupModalProps {
  visible: boolean;
  title?: string;
  message: string;
  buttonLabel?: string;
  onClose: () => void;
}

export const ErrorPopupModal: React.FC<ErrorPopupModalProps> = ({
  visible,
  title = 'Attention',
  message,
  buttonLabel = 'OK',
  onClose,
}) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.dialog, shadows.sheet]}
          onPress={() => {}}
          accessibilityRole="alert">
          <View style={styles.iconRow}>
            <View style={styles.iconCircle}>
              <AlertCircle size={22} color={colors.error} strokeWidth={2} />
            </View>
            <AppText variant="h2" style={styles.title}>
              {title}
            </AppText>
          </View>
          <AppText variant="body" color="textSecondary" style={styles.message}>
            {message}
          </AppText>
          <AppButton label={buttonLabel} onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F6E5E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    color: colors.textPrimary,
  },
  message: {
    marginBottom: spacing.lg,
    lineHeight: 21,
  },
});
