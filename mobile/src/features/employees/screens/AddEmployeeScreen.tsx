import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
} from '../../../components';
import { useCreateEmployeeMutation } from '../../../services/hooks';
import { colors, spacing } from '../../../theme';

function generateTempPassword(): string {
  const randomPart = Math.random().toString(36).slice(-4).toLowerCase();
  return `Tf#${randomPart}A9`;
}

export const AddEmployeeScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const createEmployeeMutation = useCreateEmployeeMutation();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [tempPassword] = useState(generateTempPassword);
  const [error, setError] = useState<string | undefined>();
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    password: string;
  } | null>(null);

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
    if (createEmployeeMutation.isPending) return;

    try {
      await createEmployeeMutation.mutateAsync({
        fullName: fullName.trim(),
        email: cleanEmail,
        jobTitle: jobTitle.trim() || undefined,
        initialPassword: tempPassword,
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
  tempPass: { marginVertical: 2 },
  errorText: { marginBottom: spacing.md },
  modalPass: { marginTop: 4 },
});
