import React from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BellOff, ChevronRight, Lock } from 'lucide-react-native';
import { AppButton, AppCard, AppHeader, AppText } from '../../../components';
import {
  useNotificationPreferences,
  useUpdateNotificationPreferencesMutation,
} from '../../../services/hooks';
import { useNotificationPermissionStatus } from '../../../services/useNotificationPermission';
import { colors, radius, spacing, touchTarget } from '../../../theme';

export const SettingsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { data: prefs } = useNotificationPreferences();
  const updatePrefs = useUpdateNotificationPreferencesMutation();
  const { permissionDenied, requestOrOpenSettings } = useNotificationPermissionStatus();

  const effectivePrefs = prefs ?? {
    pushEnabled: true,
    emailEnabled: true,
    deadlineReminders: true,
    buzzerEnabled: true,
    chatDirectPushEnabled: true,
    chatTaskPushEnabled: true,
    chatMuteActiveConversation: true,
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Settings"
        subtitle="Preferences & Security"
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
          Security
        </AppText>
        <View style={styles.group}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('ChangePassword')}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
            <View style={styles.rowLeft}>
              <Lock size={18} color={colors.textPrimary} strokeWidth={1.75} />
              <AppText variant="bodyMedium" style={styles.rowLabel}>
                Change Password
              </AppText>
            </View>
            <ChevronRight size={18} color={colors.textSecondary} strokeWidth={1.75} />
          </Pressable>
        </View>

        <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
          Notifications
        </AppText>
        <View style={styles.group}>
          <View style={[styles.row, styles.rowBorder]}>
            <View style={styles.toggleText}>
              <AppText variant="bodyMedium">Push Notifications</AppText>
              <AppText variant="caption" color="textSecondary">
                Real-time mobile alerts
              </AppText>
            </View>
            <Switch
              value={effectivePrefs.pushEnabled}
              onValueChange={val => {
                updatePrefs.mutate({ pushEnabled: val });
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentSage }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={[styles.row, styles.rowBorder]}>
            <View style={styles.toggleText}>
              <AppText variant="bodyMedium">Email Notifications</AppText>
              <AppText variant="caption" color="textSecondary">
                Critical task & review summaries
              </AppText>
            </View>
            <Switch
              value={effectivePrefs.emailEnabled}
              onValueChange={val => {
                updatePrefs.mutate({ emailEnabled: val });
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentSage }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={[styles.row, styles.rowBorder]}>
            <View style={styles.toggleText}>
              <AppText variant="bodyMedium">Deadline Reminders</AppText>
              <AppText variant="caption" color="textSecondary">
                24-hour approaching deadline alerts
              </AppText>
            </View>
            <Switch
              value={effectivePrefs.deadlineReminders}
              onValueChange={val => {
                updatePrefs.mutate({ deadlineReminders: val });
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentSage }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={styles.row}>
            <View style={styles.toggleText}>
              <AppText variant="bodyMedium">Office Buzzer Alerts</AppText>
              <AppText variant="caption" color="textSecondary">
                Immediate cabin call alerts from managers
              </AppText>
            </View>
            <Switch
              value={effectivePrefs.buzzerEnabled}
              onValueChange={val => {
                updatePrefs.mutate({ buzzerEnabled: val });
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentPrimary }}
              thumbColor={colors.surface}
            />
          </View>
        </View>

        <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
          Chat Notifications
        </AppText>
        <View style={styles.group}>
          <View style={[styles.row, styles.rowBorder]}>
            <View style={styles.toggleText}>
              <AppText variant="bodyMedium">Direct Chat Push Alerts</AppText>
              <AppText variant="caption" color="textSecondary">
                Independent of task deadline and buzzer alerts
              </AppText>
            </View>
            <Switch
              accessibilityLabel="Direct chat push alerts"
              value={effectivePrefs.chatDirectPushEnabled}
              onValueChange={val => {
                updatePrefs.mutate({ chatDirectPushEnabled: val });
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentSage }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={[styles.row, styles.rowBorder]}>
            <View style={styles.toggleText}>
              <AppText variant="bodyMedium">Task Discussion Push Alerts</AppText>
              <AppText variant="caption" color="textSecondary">
                New messages & replies in organization task chats
              </AppText>
            </View>
            <Switch
              accessibilityLabel="Task discussion push alerts"
              value={effectivePrefs.chatTaskPushEnabled}
              onValueChange={val => {
                updatePrefs.mutate({ chatTaskPushEnabled: val });
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentSage }}
              thumbColor={colors.surface}
            />
          </View>

          <View style={styles.row}>
            <View style={styles.toggleText}>
              <AppText variant="bodyMedium">Mute Active Conversation</AppText>
              <AppText variant="caption" color="textSecondary">
                Suppress chat push alerts while viewing that thread
              </AppText>
            </View>
            <Switch
              accessibilityLabel="Mute active conversation notifications"
              value={effectivePrefs.chatMuteActiveConversation}
              onValueChange={val => {
                updatePrefs.mutate({ chatMuteActiveConversation: val });
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentPrimary }}
              thumbColor={colors.surface}
            />
          </View>
        </View>

        {permissionDenied ? (
          <AppCard variant="sand" style={styles.permissionWarning}>
            <View style={styles.permissionRow}>
              <BellOff size={18} color={colors.warning} strokeWidth={1.75} />
              <AppText variant="bodyMedium" style={styles.rowLabel}>
                OS notification permission is disabled
              </AppText>
            </View>
            <AppText variant="caption" color="textSecondary" style={styles.permissionCopy}>
              Allow TaskFlow notifications in device settings to receive office buzzer and task alerts while in the background.
            </AppText>
            <AppButton
              label="Open Notification Settings"
              variant="secondary"
              onPress={requestOrOpenSettings}
              style={styles.permissionBtn}
            />
          </AppCard>
        ) : null}

        <AppText variant="micro" color="textSecondary" align="center" style={styles.version}>
          CAD · Computer Application Division · TaskFlow
        </AppText>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  sectionLabel: { marginTop: spacing.md, marginBottom: spacing.xs },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    minHeight: touchTarget.buttonHeight + 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowPressed: {
    backgroundColor: colors.bgSecondary,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowLabel: {
    marginLeft: spacing.sm,
  },
  toggleText: {
    flex: 1,
    marginRight: spacing.sm,
  },
  permissionWarning: {
    marginTop: spacing.md,
  },
  permissionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  permissionCopy: {
    marginTop: spacing.xs,
  },
  permissionBtn: {
    marginTop: spacing.sm,
  },
  version: {
    marginTop: spacing.xxl,
  },
});
