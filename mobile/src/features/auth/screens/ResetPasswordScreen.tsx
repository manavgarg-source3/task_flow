import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AuthStackParamList } from '../../../app/navigation/types';
import { AppButton, AppHeader, AppInput } from '../../../components';
import { resetPassword } from '../../../services/authService';
import { colors, spacing } from '../../../theme';

type Props = NativeStackScreenProps<AuthStackParamList, 'ResetPassword'>;

export const ResetPasswordScreen: React.FC<Props> = ({ navigation, route }) => {
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleUpdate = async () => {
    if (otp.trim().length < 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(undefined);
    try {
      await resetPassword(otp.trim(), newPassword);
      Alert.alert(
        'Password Updated',
        'Your password has been updated. Sign in with your new credentials.',
        [{ text: 'Back to Login', onPress: () => navigation.popToTop() }],
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Reset Password"
        subtitle={route.params.email}
        onBack={() => navigation.goBack()}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <AppInput
            label="Verification Code (6 digits)"
            placeholder="123456"
            value={otp}
            onChangeText={val => {
              setOtp(val);
              setError(undefined);
            }}
            keyboardType="number-pad"
            maxLength={6}
            containerStyle={styles.field}
          />
          <AppInput
            label="New Password"
            placeholder="Minimum 8 characters"
            value={newPassword}
            onChangeText={val => {
              setNewPassword(val);
              setError(undefined);
            }}
            secureTextEntry
            containerStyle={styles.field}
          />
          <AppInput
            label="Confirm New Password"
            placeholder="Re-enter new password"
            value={confirmPassword}
            onChangeText={val => {
              setConfirmPassword(val);
              setError(undefined);
            }}
            secureTextEntry
            error={error}
            containerStyle={styles.field}
          />
          <AppButton label="Update Password" onPress={handleUpdate} />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.lg },
  field: { marginBottom: spacing.md },
});
