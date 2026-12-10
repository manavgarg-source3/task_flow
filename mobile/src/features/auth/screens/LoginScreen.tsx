import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Check, Eye, EyeOff } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppDispatch, useAppSelector } from '../../../app/store';
import { AppButton, AppCard, AppInput, AppText } from '../../../components';
import { colors, spacing } from '../../../theme';
import { login } from '../../../services/authService';
import { registerDeviceForPush } from '../../../services/fcmService';
import { clearSessionNotice, setSession } from '../authSlice';

export const LoginScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const sessionNotice = useAppSelector(state => state.auth.sessionNotice);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const effectiveNotice = authNotice ?? sessionNotice;

  const handleSignIn = async () => {
    if (!email.trim() || !password) {
      setAuthNotice('Enter your organization email and password.');
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setAuthNotice(null);
    dispatch(clearSessionNotice());
    try {
      const data = await login(email.trim(), password, { rememberMe });
      dispatch(setSession(data.user));
      registerDeviceForPush();
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, spacing.xl) + spacing.lg,
            paddingBottom: Math.max(insets.bottom, spacing.xl),
          },
        ]}
        keyboardShouldPersistTaps="handled">
        <View style={styles.headerBlock}>
          <AppText variant="micro" color="accentPrimary" style={styles.kicker}>
            CAD · Computer Application Division
          </AppText>
          <AppText variant="display" style={styles.heading}>
            Welcome back
          </AppText>
          <AppText variant="body" color="textSecondary">
            Sign in to TaskFlow with the credentials provided by your administrator.
          </AppText>
        </View>

        <View style={styles.formBlock}>
          <AppInput
            label="Work Email"
            placeholder="name@company.com"
            value={email}
            onChangeText={val => {
              setEmail(val);
              setAuthNotice(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            containerStyle={styles.fieldGap}
          />

          <AppInput
            label="Password"
            placeholder="Enter your password"
            value={password}
            onChangeText={val => {
              setPassword(val);
              setAuthNotice(null);
            }}
            secureTextEntry={!showPassword}
            rightAccessory={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                onPress={() => setShowPassword(prev => !prev)}
                hitSlop={8}>
                {showPassword ? (
                  <EyeOff size={18} color={colors.textSecondary} strokeWidth={1.75} />
                ) : (
                  <Eye size={18} color={colors.textSecondary} strokeWidth={1.75} />
                )}
              </Pressable>
            }
            containerStyle={styles.fieldGap}
          />

          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: rememberMe }}
            accessibilityLabel="Remember me"
            onPress={() => setRememberMe(prev => !prev)}
            style={styles.rememberRow}>
            <View
              style={[
                styles.checkbox,
                rememberMe && styles.checkboxChecked,
              ]}>
              {rememberMe ? (
                <Check size={14} color={colors.surface} strokeWidth={2.5} />
              ) : null}
            </View>
            <View style={styles.rememberText}>
              <AppText variant="bodyMedium">Remember me</AppText>
              <AppText variant="micro" color="textSecondary">
                Keep me signed in on this device
              </AppText>
            </View>
          </Pressable>

          {effectiveNotice ? (
            <AppCard variant="sand" style={styles.noticeCard}>
              <AppText variant="caption" color="textPrimary">
                {effectiveNotice}
              </AppText>
            </AppCard>
          ) : null}

          <AppButton
            label="Sign In"
            loading={isSubmitting}
            onPress={handleSignIn}
            style={styles.signInBtn}
          />

          <AppButton
            label="Forgot Password?"
            variant="ghost"
            onPress={() =>
              navigation.navigate('ForgotPassword', {
                prefillEmail: email.trim() || undefined,
              })
            }
            style={styles.forgotBtn}
          />
        </View>

        <AppText variant="micro" color="textSecondary" align="center" style={styles.footerNote}>
          Accounts are managed by your organization administrator.
        </AppText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    justifyContent: 'space-between',
  },
  headerBlock: {
    marginBottom: spacing.xxl,
  },
  kicker: {
    marginBottom: spacing.xs,
  },
  heading: {
    marginBottom: spacing.xs,
  },
  formBlock: {
    width: '100%',
  },
  fieldGap: {
    marginBottom: spacing.md,
  },
  rememberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
    paddingVertical: spacing.xxs,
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
    marginRight: spacing.sm,
  },
  checkboxChecked: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  rememberText: {
    flex: 1,
  },
  noticeCard: {
    marginBottom: spacing.md,
    padding: spacing.sm,
  },
  signInBtn: {
    marginTop: spacing.xs,
  },
  forgotBtn: {
    marginTop: spacing.xs,
  },
  devPreviewBlock: {
    marginTop: spacing.xl,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  dividerText: {
    marginHorizontal: spacing.sm,
  },
  previewButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  previewHalf: {
    flex: 1,
  },
  footerNote: {
    marginTop: spacing.xl,
  },
});
