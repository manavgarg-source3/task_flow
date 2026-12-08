import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAppDispatch } from '../../../app/store';
import { AppButton, AppHeader, AppInput } from '../../../components';
import { changePassword } from '../../../services/authService';
import { colors, spacing } from '../../../theme';
import { setMustChangePassword } from '../authSlice';

export const ChangePasswordScreen: React.FC = () => {
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSave = async () => {
    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(undefined);
    try {
      await changePassword(currentPassword, newPassword);
      dispatch(setMustChangePassword(false));
      Alert.alert('Password Changed', 'Your password has been updated.', [
        {
          text: 'Done',
          onPress: () => {
            if (navigation.canGoBack()) {
              navigation.goBack();
            }
          },
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Change Password"
        subtitle="Account Security"
        onBack={() => navigation.goBack()}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <AppInput
            label="Current Password"
            placeholder="Enter current password"
            value={currentPassword}
            onChangeText={val => {
              setCurrentPassword(val);
              setError(undefined);
            }}
            secureTextEntry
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
          <AppButton label="Save Password" onPress={handleSave} />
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
