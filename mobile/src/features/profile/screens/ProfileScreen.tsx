import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  AlertTriangle,
  Bell,
  CheckSquare,
  ChevronRight,
  History,
  LogOut,
  Settings,
  Users,
} from 'lucide-react-native';
import { useAppDispatch, useAppSelector } from '../../../app/store';
import { AppHeader, AppText, Avatar, ConfirmModal } from '../../../components';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { logout, logoutAll } from '../../../services/authService';
import { unregisterDeviceForPush } from '../../../services/fcmService';
import { signOut } from '../../auth/authSlice';

interface ProfileRowProps {
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  onPress: () => void;
  destructive?: boolean;
  isLast?: boolean;
}

const ProfileRow: React.FC<ProfileRowProps> = ({
  icon,
  label,
  subtitle,
  onPress,
  destructive = false,
  isLast = false,
}) => (
  <Pressable
    accessibilityRole="button"
    onPress={onPress}
    style={({ pressed }) => [
      styles.row,
      !isLast && styles.rowBorder,
      pressed && styles.rowPressed,
    ]}>
    <View style={styles.rowLeft}>
      <View style={styles.rowIcon}>{icon}</View>
      <View style={styles.rowText}>
        <AppText variant="bodyMedium" color={destructive ? 'error' : 'textPrimary'}>
          {label}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
    </View>
    <ChevronRight size={18} color={colors.textSecondary} strokeWidth={1.75} />
  </Pressable>
);

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const dispatch = useAppDispatch();
  const user = useAppSelector(state => state.auth.user);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmSignOutAll, setConfirmSignOutAll] = useState(false);

  const isAdmin = user?.role === 'ADMIN';

  return (
    <View style={styles.root}>
      <AppHeader
        title="Profile"
        subtitle={`CAD · Computer Application Division · ${isAdmin ? 'Admin' : 'Employee'}`}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.profileHeader}>
          <Avatar
            name={user?.fullName ?? 'User'}
            size={60}
            tone={isAdmin ? 'terracotta' : 'sage'}
          />
          <View style={styles.profileInfo}>
            <AppText variant="h1">{user?.fullName ?? 'Team Member'}</AppText>
            <AppText variant="caption" color="textSecondary">
              {user?.jobTitle ?? (isAdmin ? 'Operations Manager' : 'Specialist')}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {user?.email}
            </AppText>
          </View>
        </View>

        <View style={styles.section}>
          <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
            Workspace
          </AppText>
          <View style={styles.group}>
            <ProfileRow
              icon={<CheckSquare size={18} color={colors.accentSage} strokeWidth={1.75} />}
              label="My Productivity"
              subtitle="Personal tasks & private goals"
              onPress={() => navigation.navigate('PersonalProductivity')}
            />
            {isAdmin ? (
              <>
                <ProfileRow
                  icon={<Users size={18} color={colors.accentPrimary} strokeWidth={1.75} />}
                  label="Teams"
                  subtitle="Manage teams, Team Leads & memberships"
                  onPress={() => navigation.navigate('TeamList')}
                />
                <ProfileRow
                  icon={<Bell size={18} color={colors.textPrimary} strokeWidth={1.75} />}
                  label="Notification Center"
                  subtitle="View organization alerts"
                  onPress={() => navigation.navigate('NotificationCenter')}
                  isLast
                />
              </>
            ) : (
              <>
                <ProfileRow
                  icon={<Users size={18} color={colors.accentPrimary} strokeWidth={1.75} />}
                  label="My Teams"
                  subtitle="View your assigned CAD teams & leads"
                  onPress={() => navigation.navigate('MyTeams')}
                />
                <ProfileRow
                  icon={<History size={18} color={colors.textPrimary} strokeWidth={1.75} />}
                  label="Submission History"
                  subtitle="Review past submission versions & outcomes"
                  onPress={() => navigation.navigate('SubmissionHistory')}
                />
                <ProfileRow
                  icon={<AlertTriangle size={18} color={colors.error} strokeWidth={1.75} />}
                  label="Rejected Tasks"
                  subtitle="Items requiring revision"
                  onPress={() => navigation.navigate('RejectedTasks')}
                  isLast
                />
              </>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
            Account
          </AppText>
          <AppText variant="caption" color="textSecondary" style={styles.accountNote}>
            Accounts are managed by CAD incharge.
          </AppText>
          <View style={styles.group}>
            <ProfileRow
              icon={<Settings size={18} color={colors.textPrimary} strokeWidth={1.75} />}
              label="Settings"
              subtitle="Password & notification preferences"
              onPress={() => navigation.navigate('Settings')}
            />
            <ProfileRow
              icon={<LogOut size={18} color={colors.error} strokeWidth={1.75} />}
              label="Sign Out"
              subtitle="End session on this device"
              onPress={() => setConfirmSignOut(true)}
              destructive
            />
            <ProfileRow
              icon={<LogOut size={18} color={colors.error} strokeWidth={1.75} />}
              label="Sign Out All Devices"
              subtitle="Revoke all active sessions everywhere"
              onPress={() => setConfirmSignOutAll(true)}
              destructive
              isLast
            />
          </View>
        </View>
      </ScrollView>

      <ConfirmModal
        visible={confirmSignOut}
        title="Sign out of TaskFlow?"
        message="You will return to the login screen."
        confirmLabel="Sign Out"
        destructive
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={async () => {
          setConfirmSignOut(false);
          await unregisterDeviceForPush();
          const result = await logout();
          dispatch(
            signOut({
              notice: result.serverRevoked
                ? undefined
                : 'Signed out on this device. Reconnect to complete sign-out.',
            }),
          );
        }}
      />

      <ConfirmModal
        visible={confirmSignOutAll}
        title="Sign out all devices?"
        message="All active sessions across every device will be revoked immediately."
        confirmLabel="Sign Out All"
        destructive
        onCancel={() => setConfirmSignOutAll(false)}
        onConfirm={async () => {
          setConfirmSignOutAll(false);
          await unregisterDeviceForPush();
          const result = await logoutAll();
          dispatch(
            signOut({
              notice: result.serverRevoked
                ? 'All active sessions have been signed out.'
                : 'Signed out on this device. Reconnect to complete sign-out on your other devices.',
            }),
          );
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  profileInfo: { flex: 1, gap: 2 },
  section: { marginTop: spacing.md },
  sectionLabel: { marginBottom: spacing.xs },
  accountNote: { marginTop: -spacing.xs, marginBottom: spacing.sm },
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
    flex: 1,
    marginRight: spacing.xs,
  },
  rowIcon: {
    width: 32,
    alignItems: 'flex-start',
  },
  rowText: { flex: 1 },
});
