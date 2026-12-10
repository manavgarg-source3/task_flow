import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Check, Crown } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  useAdminEmployees,
  useAdminTeamDetail,
  useCreateTeamMutation,
  useUpdateTeamMutation,
  useUpdateTeamStatusMutation,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';

export const TeamFormScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const teamId: string | undefined = route.params?.teamId;
  const isEditMode = Boolean(teamId);

  const {
    data: detail,
    isLoading: isDetailLoading,
    isError: isDetailError,
    error: detailError,
    refetch: refetchDetail,
  } = useAdminTeamDetail(teamId ?? '');
  const { data: empData } = useAdminEmployees({ status: 'active', limit: 100 });
  const activeEmployees = useMemo(
    () => (empData?.employees ?? []).filter(e => e.isActive),
    [empData?.employees],
  );

  const createMutation = useCreateTeamMutation();
  const updateMutation = useUpdateTeamMutation(teamId ?? '');
  const statusMutation = useUpdateTeamStatusMutation(teamId ?? '');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [leadEmployeeId, setLeadEmployeeId] = useState<string | null>(null);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | undefined>();
  const [confirmStatusModal, setConfirmStatusModal] = useState(false);

  useEffect(() => {
    if (isEditMode && detail?.team && hydratedId !== detail.team.id) {
      setName(detail.team.name);
      setDescription(detail.team.description ?? '');
      setHydratedId(detail.team.id);
    }
  }, [isEditMode, detail?.team, hydratedId]);

  const toggleMember = (empId: string) => {
    setFormError(undefined);
    setSelectedMemberIds(prev => {
      if (prev.includes(empId)) {
        if (leadEmployeeId === empId) {
          setLeadEmployeeId(null);
        }
        return prev.filter(id => id !== empId);
      }
      return [...prev, empId];
    });
  };

  const selectLead = (empId: string | null) => {
    setFormError(undefined);
    if (empId && !selectedMemberIds.includes(empId)) {
      setSelectedMemberIds(prev => [...prev, empId]);
    }
    setLeadEmployeeId(empId);
  };

  const handleSave = async () => {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setFormError('Team name must be at least 2 characters.');
      return;
    }

    if (isEditMode && teamId) {
      if (updateMutation.isPending) return;
      try {
        await updateMutation.mutateAsync({
          name: cleanName,
          description: description.trim() || null,
        });
        navigation.goBack();
      } catch (err) {
        setFormError(
          err instanceof Error ? err.message : 'Unable to update team.',
        );
      }
      return;
    }

    if (createMutation.isPending) return;
    try {
      const created = await createMutation.mutateAsync({
        name: cleanName,
        description: description.trim() || null,
        memberIds: selectedMemberIds,
        leadEmployeeId,
      });
      navigation.replace('TeamDetails', { teamId: created.team.id });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to create team.',
      );
    }
  };

  if (isEditMode && isDetailLoading) {
    return (
      <View style={styles.root}>
        <AppHeader title="Edit Team" onBack={() => navigation.goBack()} />
        <View style={styles.statePad}>
          <LoadingState rows={3} />
        </View>
      </View>
    );
  }

  if (isEditMode && (isDetailError || !detail?.team)) {
    return (
      <View style={styles.root}>
        <AppHeader title="Edit Team" onBack={() => navigation.goBack()} />
        <ErrorState
          message={
            detailError instanceof Error
              ? detailError.message
              : 'Team could not be loaded.'
          }
          onRetry={() => refetchDetail()}
        />
      </View>
    );
  }

  const currentStatus = detail?.team.status ?? 'ACTIVE';
  const nextStatus = currentStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';

  return (
    <View style={styles.root}>
      <AppHeader
        title={isEditMode ? 'Edit Team' : 'Create Team'}
        subtitle={
          isEditMode ? 'Update team details & lifecycle' : 'CAD Team Foundation'
        }
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <AppInput
            label="Team Name"
            placeholder="e.g., Core Platform Engineering"
            value={name}
            onChangeText={val => {
              setName(val);
              setFormError(undefined);
            }}
            containerStyle={styles.field}
          />

          <AppInput
            label="Description (Optional)"
            placeholder="Describe this team's scope and responsibilities"
            value={description}
            onChangeText={val => {
              setDescription(val);
              setFormError(undefined);
            }}
            multiline
            numberOfLines={3}
            containerStyle={styles.field}
          />

          {!isEditMode ? (
            <>
              <View style={styles.sectionHeader}>
                <AppText variant="title">Initial Members (Optional)</AppText>
                <AppText variant="caption" color="textSecondary">
                  {selectedMemberIds.length} selected
                </AppText>
              </View>

              {activeEmployees.length === 0 ? (
                <AppCard variant="sand" style={styles.sectionCard}>
                  <AppText variant="caption" color="textSecondary">
                    No active employees found yet. You can still create the team
                    and add members later.
                  </AppText>
                </AppCard>
              ) : (
                <View style={styles.pickerList}>
                  {activeEmployees.map(emp => {
                    const checked = selectedMemberIds.includes(emp.id);
                    const isLead = leadEmployeeId === emp.id;
                    return (
                      <Pressable
                        key={emp.id}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        onPress={() => toggleMember(emp.id)}
                        style={[
                          styles.memberPickRow,
                          checked && styles.memberPickRowActive,
                        ]}>
                        <View
                          style={[
                            styles.checkbox,
                            checked && styles.checkboxChecked,
                          ]}>
                          {checked ? (
                            <Check size={14} color={colors.surface} strokeWidth={2.5} />
                          ) : null}
                        </View>
                        <View style={styles.pickInfo}>
                          <AppText variant="bodyMedium">{emp.fullName}</AppText>
                          <AppText variant="caption" color="textSecondary">
                            {emp.jobTitle || emp.email}
                          </AppText>
                        </View>
                        {isLead ? (
                          <View style={styles.leadTag}>
                            <Crown size={12} color={colors.accentPrimary} />
                            <AppText variant="micro" color="accentPrimary">
                              Lead
                            </AppText>
                          </View>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {selectedMemberIds.length > 0 ? (
                <View style={styles.leadPickerSection}>
                  <AppText variant="title" style={styles.leadTitle}>
                    Team Lead (Optional)
                  </AppText>
                  <AppText
                    variant="caption"
                    color="textSecondary"
                    style={styles.leadHint}>
                    Select one active member to appoint as Team Lead. Team Lead
                    is not an Admin role.
                  </AppText>
                  <View style={styles.leadChipGrid}>
                    <Pressable
                      onPress={() => selectLead(null)}
                      style={[
                        styles.leadOptionChip,
                        leadEmployeeId === null && styles.leadOptionChipActive,
                      ]}>
                      <AppText
                        variant="caption"
                        color={
                          leadEmployeeId === null ? 'surface' : 'textPrimary'
                        }>
                        No Lead
                      </AppText>
                    </Pressable>
                    {activeEmployees
                      .filter(e => selectedMemberIds.includes(e.id))
                      .map(emp => {
                        const selected = leadEmployeeId === emp.id;
                        return (
                          <Pressable
                            key={emp.id}
                            onPress={() => selectLead(emp.id)}
                            style={[
                              styles.leadOptionChip,
                              selected && styles.leadOptionChipActive,
                            ]}>
                            <AppText
                              variant="caption"
                              color={selected ? 'surface' : 'textPrimary'}>
                              {emp.fullName}
                            </AppText>
                          </Pressable>
                        );
                      })}
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <AppCard variant="sand" style={styles.sectionCard}>
              <AppText variant="title">Team Status</AppText>
              <AppText
                variant="caption"
                color="textSecondary"
                style={styles.statusNote}>
                {currentStatus === 'ACTIVE'
                  ? 'This team is currently Active. Deactivating preserves all historical memberships but blocks adding new members or assignments.'
                  : 'This team is Inactive. Reactivate it to add members or assign tasks later.'}
              </AppText>
              <AppButton
                label={
                  currentStatus === 'ACTIVE'
                    ? 'Deactivate Team'
                    : 'Reactivate Team'
                }
                variant={currentStatus === 'ACTIVE' ? 'destructive' : 'secondary'}
                onPress={() => setConfirmStatusModal(true)}
                loading={statusMutation.isPending}
              />
            </AppCard>
          )}

          {formError ? (
            <AppText variant="caption" color="error" style={styles.errorText}>
              {formError}
            </AppText>
          ) : null}

          <AppButton
            label={isEditMode ? 'Save Changes' : 'Create Team'}
            onPress={handleSave}
            loading={createMutation.isPending || updateMutation.isPending}
            style={styles.submitBtn}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={confirmStatusModal}
        title={
          nextStatus === 'INACTIVE'
            ? `Deactivate ${detail?.team.name}?`
            : `Reactivate ${detail?.team.name}?`
        }
        message={
          nextStatus === 'INACTIVE'
            ? 'Historical memberships remain preserved. Inactive teams cannot receive new members.'
            : 'This team will become active again.'
        }
        confirmLabel={nextStatus === 'INACTIVE' ? 'Deactivate' : 'Reactivate'}
        destructive={nextStatus === 'INACTIVE'}
        onCancel={() => setConfirmStatusModal(false)}
        onConfirm={async () => {
          setConfirmStatusModal(false);
          try {
            await statusMutation.mutateAsync(nextStatus);
          } catch (err) {
            setFormError(
              err instanceof Error
                ? err.message
                : 'Unable to update team status.',
            );
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  statePad: { padding: spacing.lg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  field: { marginBottom: spacing.md },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  sectionCard: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  statusNote: { marginBottom: spacing.xs },
  pickerList: { gap: spacing.xs, marginBottom: spacing.md },
  memberPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: spacing.sm,
  },
  memberPickRowActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentPrimary,
  },
  pickInfo: { flex: 1 },
  leadTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
  },
  leadPickerSection: { marginBottom: spacing.md },
  leadTitle: { marginBottom: 2 },
  leadHint: { marginBottom: spacing.sm },
  leadChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  leadOptionChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  leadOptionChipActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentPrimary,
  },
  errorText: { marginBottom: spacing.sm },
  submitBtn: { marginTop: spacing.xs },
});
