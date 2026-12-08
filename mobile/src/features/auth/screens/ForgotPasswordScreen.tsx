import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AuthStackParamList } from '../../../app/navigation/types';
import { AppButton, AppHeader, AppInput, AppText } from '../../../components';
import { forgotPassword } from '../../../services/authService';
import { colors, spacing } from '../../../theme';

type Props = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

export const ForgotPasswordScreen: React.FC<Props> = ({ navigation, route }) => {
  const [email, setEmail] = useState(route.params?.prefillEmail ?? '');
  const [error, setError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSend = async () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setError('Enter a valid organization email address.');
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(undefined);
    try {
      await forgotPassword(trimmed);
      navigation.navigate('ResetPassword', { email: trimmed });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset code');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Forgot Password"
        subtitle="Account Recovery"
        onBack={() => navigation.goBack()}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <AppText variant="body" color="textSecondary" style={styles.intro}>
            Enter your registered email address. In production, a 6-digit verification code will be sent via Resend.
          </AppText>

          <AppInput
            label="Work Email"
            placeholder="name@company.com"
            value={email}
            onChangeText={val => {
              setEmail(val);
              setError(undefined);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            error={error}
            containerStyle={styles.field}
          />

          <AppButton label="Send Reset Code" onPress={handleSend} />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.lg },
  intro: { marginBottom: spacing.lg },
  field: { marginBottom: spacing.lg },
});
