import React, { useEffect, useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Bell, CheckCheck } from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import { AppHeader, AppText, EmptyState } from '../../../components';
import {
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  useNotifications,
} from '../../../services/hooks';
import { syncAppBadgeCount } from '../../../services/nativeNotifications';
import { colors, radius, spacing, touchTarget } from '../../../theme';

export interface NotificationCenterScreenProps {
  showBack?: boolean;
}

export const NotificationCenterScreen: React.FC<NotificationCenterScreenProps> = ({
  showBack = false,
}) => {
  const navigation = useNavigation<any>();
  const user = useAppSelector(state => state.auth.user);
  const { data } = useNotifications(1);
  const markReadMutation = useMarkNotificationReadMutation();
  const markAllReadMutation = useMarkAllNotificationsReadMutation();

  const role = user?.role ?? 'EMPLOYEE';
  const roleNotifications = useMemo(() => data?.notifications ?? [], [data?.notifications]);
  const unreadCount = data?.unreadCount ?? 0;

  useEffect(() => {
    syncAppBadgeCount(unreadCount);
  }, [unreadCount]);

  const grouped = useMemo(() => {
    const groups: Array<{ label: 'Today' | 'Yesterday' | 'Earlier'; items: typeof roleNotifications }> = [
      { label: 'Today', items: roleNotifications.filter(n => n.group === 'Today') },
      { label: 'Yesterday', items: roleNotifications.filter(n => n.group === 'Yesterday') },
      { label: 'Earlier', items: roleNotifications.filter(n => n.group === 'Earlier') },
    ];
    return groups.filter(g => g.items.length > 0);
  }, [roleNotifications]);

  const handleOpenNotification = (notifId: string, taskId?: string) => {
    markReadMutation.mutate(notifId);
    if (!taskId) {
      return;
    }
    if (role === 'ADMIN') {
      navigation.navigate('AdminTaskDetails', { taskId });
    } else {
      navigation.navigate('EmployeeTaskDetails', { taskId });
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        onBack={showBack ? () => navigation.goBack() : undefined}
        rightAction={
          unreadCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Mark all notifications read"
              onPress={() => markAllReadMutation.mutate()}
              style={styles.markAllBtn}>
              <CheckCheck size={16} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="micro" color="accentPrimary" style={styles.markAllText}>
                Mark all read
              </AppText>
            </Pressable>
          ) : null
        }
      />

      <ScrollView contentContainerStyle={styles.content}>
        {grouped.length === 0 ? (
          <EmptyState
            title="All caught up"
            description="Notifications for task assignments, submissions, and deadlines appear here."
            icon={<Bell size={24} color={colors.textSecondary} strokeWidth={1.75} />}
          />
        ) : (
          grouped.map(section => (
            <View key={section.label} style={styles.section}>
              <AppText variant="micro" color="textSecondary" style={styles.sectionLabel}>
                {section.label}
              </AppText>
              <View style={styles.list}>
                {section.items.map((item, idx) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => handleOpenNotification(item.id, item.taskId)}
                    style={({ pressed }) => [
                      styles.row,
                      idx < section.items.length - 1 && styles.rowBorder,
                      pressed && styles.rowPressed,
                    ]}>
                    <View style={styles.dotColumn}>
                      {!item.isRead ? <View style={styles.unreadDot} /> : null}
                    </View>
                    <View style={styles.textColumn}>
                      <View style={styles.titleRow}>
                        <AppText
                          variant="bodyMedium"
                          style={styles.itemTitle}
                          numberOfLines={1}>
                          {item.title}
                        </AppText>
                        <AppText
                          variant="micro"
                          color="textSecondary"
                          style={styles.itemTime}>
                          {item.timestampLabel}
                        </AppText>
                      </View>
                      <AppText variant="caption" color="textSecondary" numberOfLines={2}>
                        {item.body}
                      </AppText>
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  markAllBtn: {
    minHeight: touchTarget.minHeight,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
  },
  markAllText: { marginLeft: 4 },
  section: { marginTop: spacing.lg },
  sectionLabel: { marginBottom: spacing.xs },
  list: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    paddingVertical: spacing.md,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowPressed: {
    backgroundColor: colors.bgSecondary,
  },
  dotColumn: {
    width: 16,
    paddingTop: 7,
    alignItems: 'center',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
  },
  textColumn: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  itemTitle: {
    flex: 1,
  },
  itemTime: {
    flexShrink: 0,
  },
});
