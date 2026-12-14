import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { AlertTriangle, Lock, Users, X } from 'lucide-react-native';
import { AppButton, AppCard, AppText } from '../../../components';
import { colors, radius, shadows, spacing } from '../../../theme';
import { VoiceNoteSharingStatus } from '../../../types/domain';

export interface ShareVoiceNoteModalProps {
  visible: boolean;
  taskTitle: string;
  currentStatus: VoiceNoteSharingStatus;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirmChoice: (nextStatus: 'PRIVATE' | 'SHARED') => void;
}

export const ShareVoiceNoteModal: React.FC<ShareVoiceNoteModalProps> = ({
  visible,
  taskTitle,
  currentStatus,
  isSubmitting = false,
  onClose,
  onConfirmChoice,
}) => {
  const [selected, setSelected] = useState<'PRIVATE' | 'SHARED'>(
    currentStatus === 'SHARED' ? 'SHARED' : 'PRIVATE',
  );

  useEffect(() => {
    if (visible) {
      // Never preselect Share for a newly linked or private recording
      setSelected(currentStatus === 'SHARED' ? 'SHARED' : 'PRIVATE');
    }
  }, [currentStatus, visible]);

  const isEnablingShare =
    selected === 'SHARED' && currentStatus !== 'SHARED';
  const isRevokingShare =
    selected === 'PRIVATE' && currentStatus === 'SHARED';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.dialog, shadows.sheet]}>
          <View style={styles.headerRow}>
            <AppText variant="h2" style={styles.flexOne}>
              Who can access this recording?
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close sharing modal"
              onPress={onClose}
              hitSlop={8}>
              <X size={20} color={colors.textSecondary} strokeWidth={1.75} />
            </Pressable>
          </View>

          <AppText variant="caption" color="textSecondary">
            Task: {taskTitle}
          </AppText>

          {/* Option A: Keep Private */}
          <AppCard
            variant={selected === 'PRIVATE' ? 'sand' : 'surface'}
            onPress={() => setSelected('PRIVATE')}
            accessibilityLabel="Keep Private"
            style={{
              ...styles.optionCard,
              ...(selected === 'PRIVATE' ? styles.optionSelected : {}),
            }}>
            <View style={styles.optionHeader}>
              <Lock size={16} color={colors.textPrimary} strokeWidth={1.75} />
              <AppText variant="bodyMedium" style={styles.flexOne}>
                Keep Private
              </AppText>
            </View>
            <AppText variant="caption" color="textSecondary">
              Private — Only you can access. Task participants and Admins cannot
              play or see this audio.
            </AppText>
          </AppCard>

          {/* Option B: Share with Task Participants */}
          <AppCard
            variant={selected === 'SHARED' ? 'sand' : 'surface'}
            onPress={() => setSelected('SHARED')}
            accessibilityLabel="Share with Task Participants"
            style={{
              ...styles.optionCard,
              ...(selected === 'SHARED' ? styles.optionSelected : {}),
            }}>
            <View style={styles.optionHeader}>
              <Users size={16} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="bodyMedium" style={styles.flexOne}>
                Share with Task Participants
              </AppText>
            </View>
            <AppText variant="caption" color="textSecondary">
              Shared with task participants on “{taskTitle}”. Access dynamically
              follows current task assignment authorization.
            </AppText>
          </AppCard>

          {isEnablingShare ? (
            <View style={styles.warningBox}>
              <AlertTriangle
                size={16}
                color={colors.warning}
                strokeWidth={1.75}
              />
              <AppText variant="caption" color="statusBreakText" style={styles.flexOne}>
                Confirm sharing: Currently authorized participants of “
                {taskTitle}” will be notified and granted playback access while
                assigned to this task.
              </AppText>
            </View>
          ) : null}

          {isRevokingShare ? (
            <View style={styles.warningBox}>
              <AlertTriangle
                size={16}
                color={colors.warning}
                strokeWidth={1.75}
              />
              <AppText variant="caption" color="statusBreakText" style={styles.flexOne}>
                Revoking access immediately blocks future playback and stream
                tokens. Any audio copies already downloaded by participants cannot
                be remotely recalled.
              </AppText>
            </View>
          ) : null}

          <View style={styles.actions}>
            <AppButton
              label="Cancel"
              variant="secondary"
              fullWidth={false}
              onPress={onClose}
              style={styles.actionBtn}
            />
            <AppButton
              label={
                isEnablingShare
                  ? 'Confirm & Share'
                  : isRevokingShare
                    ? 'Revoke Access'
                    : 'Save Privacy'
              }
              loading={isSubmitting}
              fullWidth={false}
              onPress={() => onConfirmChoice(selected)}
              style={styles.actionBtn}
            />
          </View>
        </View>
      </View>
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
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  optionCard: {
    padding: spacing.md,
    gap: 4,
  },
  optionSelected: {
    borderColor: colors.accentPrimary,
    borderWidth: 1.5,
  },
  optionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.statusBreakBg,
    borderWidth: 1,
    borderColor: colors.statusBreakBorder,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
});
