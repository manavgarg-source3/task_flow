import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Check, Star } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
} from '../../../components';
import {
  useAdminTeams,
  useCreateEmployeeMutation,
} from '../../../services/hooks';
import { colors, radius, spacing } from '../../../theme';

function generateTempPassword(): string {
  const randomPart = Math.random().toString(36).slice(-4).toLowerCase();
  return `Tf#${randomPart}A9`;
}

export const AddEmployeeScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const createEmployeeMutation = useCreateEmployeeMutation();
  const { data: teamsData } = useAdminTeams({ status: 'ACTIVE', limit: 100 });
  const activeTeams = useMemo(
    () => (teamsData?.teams ?? []).filter(t => t.status === 'ACTIVE'),
    [teamsData?.teams],
  );

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [primaryTeamId, setPrimaryTeamId] = useState<string | null>(null);
  const [tempPassword] = useState(generateTempPassword);
  const [error, setError] = useState<string | undefined>();
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    password: string;
  } | null>(null);

  const toggleTeam = (teamId: string) => {
    setError(undefined);
    setSelectedTeamIds(prev => {
      if (prev.includes(teamId)) {
        if (primaryTeamId === teamId) {
          setPrimaryTeamId(null);
        }
        return prev.filter(id => id !== teamId);
      }
      return [...prev, teamId];
    });
  };

  const handleCreate = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!fullName.trim()) {
      setError('Full name is required.');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter a valid work email address.');
      return;
    }
    if (primaryTeamId && !selectedTeamIds.includes(primaryTeamId)) {
      setError('Primary team must be selected from assigned teams.');
      return;
    }
    if (createEmployeeMutation.isPending) return;

    try {
      await createEmployeeMutation.mutateAsync({
        fullName: fullName.trim(),
        email: cleanEmail,
        phone: phone.trim() || undefined,
        jobTitle: jobTitle.trim() || undefined,
        initialPassword: tempPassword,
        ...(selectedTeamIds.length > 0 ? { teamIds: selectedTeamIds } : {}),
        ...(primaryTeamId ? { primaryTeamId } : {}),
      });
      setCreatedCredentials({ email: cleanEmail, password: tempPassword });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create employee');
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Add Employee"
        subtitle="Provision new account"
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <AppInput
            label="Full Name"
            placeholder="e.g., Jordan Lee"
            value={fullName}
            onChangeText={v => {
              setFullName(v);
              setError(undefined);
            }}
            containerStyle={styles.field}
          />
          <AppInput
            label="Work Email"
            placeholder="jordan@company.com"
            value={email}
            onChangeText={v => {
              setEmail(v);
              setError(undefined);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            containerStyle={styles.field}
          />
          <AppInput
            label="Job Title / Role"
            placeholder="e.g., Operations Coordinator"
            value={jobTitle}
            onChangeText={setJobTitle}
            containerStyle={styles.field}
          />
          <AppInput
            label="Phone (Optional)"
            placeholder="+1 (555) 000-0000"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            containerStyle={styles.field}
          />

          <View style={styles.teamsSection}>
            <View style={styles.teamsHeader}>
              <AppText variant="title">Teams (Optional)</AppText>
              <AppText variant="caption" color="textSecondary">
                {selectedTeamIds.length} selected
              </AppText>
            </View>
            {activeTeams.length === 0 ? (
              <AppCard variant="sand" style={styles.emptyTeamsCard}>
                <AppText variant="caption" color="textSecondary">
                  No active teams yet. Employees can be created without a team
                  and assigned later.
                </AppText>
              </AppCard>
            ) : (
              <View style={styles.teamsPickList}>
                {activeTeams.map(team => {
                  const checked = selectedTeamIds.includes(team.id);
                  const isPrimary = primaryTeamId === team.id;
                  return (
                    <Pressable
                      key={team.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => toggleTeam(team.id)}
                      style={[
                        styles.teamPickRow,
                        checked && styles.teamPickRowSelected,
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
                      <View style={styles.flex}>
                        <AppText variant="bodyMedium">{team.name}</AppText>
                        <AppText variant="caption" color="textSecondary">
                          {team.activeMemberCount}{' '}
                          {team.activeMemberCount === 1 ? 'member' : 'members'}
                        </AppText>
                      </View>
                      {checked ? (
                        <Pressable
                          accessibilityLabel={`Set ${team.name} as primary team`}
                          onPress={() =>
                            setPrimaryTeamId(isPrimary ? null : team.id)
                          }
                          style={[
                            styles.primaryBtn,
                            isPrimary && styles.primaryBtnActive,
                          ]}>
                          <Star
                            size={12}
                            color={
                              isPrimary ? colors.surface : colors.accentSage
                            }
                          />
                          <AppText
                            variant="micro"
                            color={isPrimary ? 'surface' : 'accentSage'}>
                            {isPrimary ? 'Primary' : 'Make Primary'}
                          </AppText>
                        </Pressable>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>

          <AppCard variant="sand" style={styles.credPreview}>
            <AppText variant="micro" color="textSecondary">
              Generated Initial Password
            </AppText>
            <AppText variant="title" tabularNums style={styles.tempPass}>
              {tempPassword}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Employee will be prompted to set a personal password on first sign-in.
            </AppText>
          </AppCard>

          {error ? (
            <AppText variant="caption" color="error" style={styles.errorText}>
              {error}
            </AppText>
          ) : null}

          <AppButton label="Create Employee" onPress={handleCreate} />
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={Boolean(createdCredentials)}
        title="Credentials Ready"
        message="Share these initial credentials with the employee."
        confirmLabel="Done"
        cancelLabel="Close"
        onCancel={() => {
          setCreatedCredentials(null);
          navigation.goBack();
        }}
        onConfirm={() => {
          setCreatedCredentials(null);
          navigation.goBack();
        }}>
        {createdCredentials ? (
          <AppCard variant="sand">
            <AppText variant="caption" color="textSecondary">
              Email: {createdCredentials.email}
            </AppText>
            <AppText variant="bodyMedium" tabularNums style={styles.modalPass}>
              Temporary Password: {createdCredentials.password}
            </AppText>
          </AppCard>
        ) : null}
      </ConfirmModal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  field: { marginBottom: spacing.md },
  credPreview: { marginBottom: spacing.lg, gap: 4 },
  teamsSection: { marginBottom: spacing.md, gap: spacing.xs },
  teamsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  emptyTeamsCard: { paddingVertical: spacing.sm },
  teamsPickList: { gap: spacing.xs },
  teamPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  teamPickRowSelected: {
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
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.accentSage,
    backgroundColor: colors.surface,
  },
  primaryBtnActive: {
    backgroundColor: colors.accentSage,
    borderColor: colors.accentSage,
  },
  tempPass: { marginVertical: 2 },
  errorText: { marginBottom: spacing.md },
  modalPass: { marginTop: 4 },
});
