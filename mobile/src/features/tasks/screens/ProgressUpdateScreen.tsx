import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { AppButton, AppHeader, AppInput, AppText } from '../../../components';
import {
  useEmployeeTaskDetail,
  useUpdateProgressMutation,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';

const PERCENT_MILESTONES = [25, 50, 75, 90];

export const ProgressUpdateScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  const taskId: string = route.params.taskId;
  const { data: task } = useEmployeeTaskDetail(taskId);
  const updateProgressMutation = useUpdateProgressMutation(taskId);

  const [progress, setProgress] = useState<number | undefined>(
    task?.progressPercent,
  );
  const [remark, setRemark] = useState('');
  const [error, setError] = useState<string | undefined>();

  const handlePost = async () => {
    if (!remark.trim()) {
      setError('Enter a brief progress remark.');
      return;
    }
    if (updateProgressMutation.isPending) return;
    try {
      await updateProgressMutation.mutateAsync({
        progressPercent: progress ?? task?.progressPercent ?? 0,
        note: remark.trim(),
      });
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update progress');
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Update Progress"
        subtitle={task?.title}
        onBack={() => navigation.goBack()}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <AppText variant="caption" style={styles.label}>
            Completion Estimate (Optional)
          </AppText>
          <View style={styles.milestonesRow}>
            {PERCENT_MILESTONES.map(pct => {
              const active = progress === pct;
              return (
                <Pressable
                  key={pct}
                  onPress={() => setProgress(active ? undefined : pct)}
                  style={[styles.pctChip, active && styles.pctChipActive]}>
                  <AppText
                    variant="micro"
                    tabularNums
                    style={{
                      color: active ? colors.surface : colors.textPrimary,
                    }}>
                    {pct}%
                  </AppText>
                </Pressable>
              );
            })}
          </View>

          <AppInput
            label="Progress Remark"
            placeholder="Share what you completed or any blockers..."
            value={remark}
            onChangeText={v => {
              setRemark(v);
              setError(undefined);
            }}
            error={error}
            multiline
            containerStyle={styles.field}
          />

          <AppButton label="Post Update" onPress={handlePost} />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.lg },
  label: { marginBottom: spacing.xs, fontWeight: '500' },
  milestonesRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.lg },
  pctChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctChipActive: {
    backgroundColor: colors.accentSage,
    borderColor: colors.accentSage,
  },
  field: { marginBottom: spacing.lg },
});
