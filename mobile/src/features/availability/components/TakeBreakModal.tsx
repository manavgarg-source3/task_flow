import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Clock } from 'lucide-react-native';
import { AppButton, AppText } from '../../../components';
import { BREAK_TYPE_OPTIONS } from '../../../services/availabilityService';
import { colors, radius, shadows, spacing, touchTarget } from '../../../theme';
import { BreakType } from '../../../types/domain';
import {
  formatClockTime,
  getBreakTypeIconComponent,
} from '../utils/availabilityUi';

export interface TakeBreakModalProps {
  visible: boolean;
  isSubmitting: boolean;
  serverError: string | null;
  onCancel: () => void;
  onSubmit: (payload: {
    breakType: BreakType;
    expectedReturnAt: string | null;
  }) => Promise<void> | void;
}

type ReturnOptionKey = 'NONE' | '10M' | '15M' | '30M' | '1H' | 'CUSTOM';

const RETURN_PRESETS: Array<{
  key: ReturnOptionKey;
  label: string;
  minutes: number | null;
}> = [
  { key: 'NONE', label: 'No estimate', minutes: null },
  { key: '10M', label: '10 minutes', minutes: 10 },
  { key: '15M', label: '15 minutes', minutes: 15 },
  { key: '30M', label: '30 minutes', minutes: 30 },
  { key: '1H', label: '1 hour', minutes: 60 },
  { key: 'CUSTOM', label: 'Custom time', minutes: null },
];

export const TakeBreakModal: React.FC<TakeBreakModalProps> = ({
  visible,
  isSubmitting,
  serverError,
  onCancel,
  onSubmit,
}) => {
  const insets = useSafeAreaInsets();
  const [selectedBreakType, setSelectedBreakType] = useState<BreakType>('LUNCH');
  const [returnOption, setReturnOption] = useState<ReturnOptionKey>('NONE');
  const [customReturnDate, setCustomReturnDate] = useState<Date>(
    () => new Date(Date.now() + 20 * 60_000),
  );
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const computedExpectedIso = useMemo(() => {
    if (returnOption === 'NONE') return null;
    if (returnOption === 'CUSTOM') {
      return customReturnDate.toISOString();
    }
    const match = RETURN_PRESETS.find(p => p.key === returnOption);
    if (!match || !match.minutes) return null;
    return new Date(Date.now() + match.minutes * 60_000).toISOString();
  }, [returnOption, customReturnDate]);

  const handleSelectReturnPreset = (key: ReturnOptionKey) => {
    setValidationError(null);
    setReturnOption(key);
    if (key === 'CUSTOM') {
      setCustomReturnDate(new Date(Date.now() + 20 * 60_000));
      setShowTimePicker(true);
    } else {
      setShowTimePicker(false);
    }
  };

  const handleTimeChange = (_event: DateTimePickerEvent, picked?: Date) => {
    if (Platform.OS === 'android') {
      setShowTimePicker(false);
    }
    if (!picked) return;
    const now = new Date();
    const candidate = new Date(now);
    candidate.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
    setCustomReturnDate(candidate);
    setValidationError(null);
  };

  const handleConfirm = async () => {
    if (isSubmitting) return;
    setValidationError(null);

    let expectedReturnAt: string | null = null;
    if (returnOption === 'CUSTOM') {
      if (customReturnDate.getTime() <= Date.now()) {
        setValidationError('Expected return time must be in the future.');
        return;
      }
      expectedReturnAt = customReturnDate.toISOString();
    } else if (returnOption !== 'NONE') {
      const preset = RETURN_PRESETS.find(p => p.key === returnOption);
      if (preset?.minutes) {
        expectedReturnAt = new Date(Date.now() + preset.minutes * 60_000).toISOString();
      }
    }

    await onSubmit({
      breakType: selectedBreakType,
      expectedReturnAt,
    });
  };

  const displayError = validationError ?? serverError;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}>
        <Pressable style={styles.dismissArea} onPress={onCancel} />
        <View
          style={[
            styles.sheet,
            shadows.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.sm },
          ]}>
          <View style={styles.handle} />

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}>
            <AppText variant="h2">Take a Break</AppText>
            <AppText variant="caption" color="textSecondary" style={styles.subtitle}>
              Select the type of break you are taking.
            </AppText>

            <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
              BREAK TYPE
            </AppText>
            <View style={styles.breakGrid}>
              {BREAK_TYPE_OPTIONS.map(opt => {
                const selected = selectedBreakType === opt.value;
                const IconComponent = getBreakTypeIconComponent(opt.value);
                return (
                  <Pressable
                    key={opt.value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={opt.label}
                    onPress={() => {
                      setValidationError(null);
                      setSelectedBreakType(opt.value);
                    }}
                    style={[
                      styles.breakOption,
                      selected ? styles.breakOptionSelected : styles.breakOptionDefault,
                    ]}>
                    <IconComponent
                      size={18}
                      color={selected ? colors.surface : colors.accentPrimary}
                      strokeWidth={1.75}
                    />
                    <AppText
                      variant="caption"
                      color={selected ? 'surface' : 'textPrimary'}
                      style={styles.breakOptionLabel}
                      numberOfLines={2}>
                      {opt.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>

            <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
              EXPECTED RETURN TIME (OPTIONAL)
            </AppText>
            <View style={styles.presetWrap}>
              {RETURN_PRESETS.map(preset => {
                const selected = returnOption === preset.key;
                return (
                  <Pressable
                    key={preset.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => handleSelectReturnPreset(preset.key)}
                    style={[
                      styles.presetChip,
                      selected ? styles.presetChipSelected : styles.presetChipDefault,
                    ]}>
                    <AppText
                      variant="caption"
                      color={selected ? 'surface' : 'textPrimary'}>
                      {preset.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>

            {returnOption === 'CUSTOM' && (
              <View style={styles.customTimeBox}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pick custom return time"
                  onPress={() => setShowTimePicker(true)}
                  style={styles.customTimeBtn}>
                  <Clock size={16} color={colors.accentPrimary} strokeWidth={1.75} />
                  <AppText variant="bodyMedium">
                    Return at {formatClockTime(customReturnDate.toISOString())}
                  </AppText>
                </Pressable>
                {showTimePicker ? (
                  <DateTimePicker
                    value={customReturnDate}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={handleTimeChange}
                  />
                ) : null}
              </View>
            )}

            {returnOption !== 'NONE' && computedExpectedIso ? (
              <AppText variant="caption" color="textSecondary">
                Informational estimate: ~{formatClockTime(computedExpectedIso)}
              </AppText>
            ) : null}

            {displayError ? (
              <View style={styles.errorBanner}>
                <AppText variant="caption" color="error">
                  {displayError}
                </AppText>
              </View>
            ) : null}

            <View style={styles.actionsRow}>
              <AppButton
                label="Cancel"
                variant="secondary"
                disabled={isSubmitting}
                onPress={onCancel}
                style={styles.actionBtn}
              />
              <AppButton
                label="Start Break"
                variant="primary"
                loading={isSubmitting}
                disabled={isSubmitting}
                onPress={() => {
                  handleConfirm().catch(() => {});
                }}
                style={styles.actionBtn}
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    maxHeight: '88%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  scrollContent: {
    gap: spacing.sm,
  },
  subtitle: {
    marginBottom: spacing.xs,
  },
  sectionLabel: {
    marginTop: spacing.xs,
    letterSpacing: 0.5,
  },
  breakGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  breakOption: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: touchTarget.buttonHeight,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  breakOptionDefault: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  breakOptionSelected: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  breakOptionLabel: {
    flexShrink: 1,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  presetChip: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  presetChipDefault: {
    backgroundColor: colors.bgSecondary,
    borderColor: colors.border,
  },
  presetChipSelected: {
    backgroundColor: colors.accentSage,
    borderColor: colors.accentSage,
  },
  customTimeBox: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  customTimeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: touchTarget.minHeight / 1.4,
  },
  errorBanner: {
    backgroundColor: colors.statusRejectedBg,
    borderColor: colors.statusRejectedBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  actionBtn: {
    flex: 1,
  },
});
