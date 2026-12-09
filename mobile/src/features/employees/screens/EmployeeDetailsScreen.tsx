import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { BarChart2, BellRing, Clock, MessageSquare, Plus } from 'lucide-react-native';
import {
  AppButton,
  AppHeader,
  AppText,
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorState,
  TaskCard,
} from '../../../components';
import {
  useAdminEmployeeDetail,
  useAdminTasks,
  useToggleEmployeeStatusMutation,
} from '../../../services/hooks';
import { colors, spacing } from '../../../theme';
import { computeIsOverdue, toTaskSummary } from '../../../utils/taskLifecycle';

export const EmployeeDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  const employeeId: string = route.params.employeeId;
  const { data: employee } = useAdminEmployeeDetail(employeeId);
  const { data: taskData } = useAdminTasks({ assigneeId: employeeId, limit: 100 });
  const toggleStatusMutation = useToggleEmployeeStatusMutation(employeeId);
  const [confirmToggle, setConfirmToggle] = useState(false);

  const tasks = useMemo(() => taskData?.tasks ?? [], [taskData?.tasks]);

  const empTasks = useMemo(
    () =>
      tasks
        .filter(t => t.assigneeId === employeeId)
        .map(t => toTaskSummary(t, employee?.fullName ?? '')),
    [tasks, employeeId, employee?.fullName],
  );

  const rawEmpTasks = useMemo(
    () => tasks.filter(t => t.assigneeId === employeeId),
    [tasks, employeeId],
  );

  if (!employee) {
    return (
      <View style={styles.root}>
        <AppHeader title="Employee Details" onBack={() => navigation.goBack()} />
        <ErrorState
          title="Employee not found"
          message="This employee record could not be loaded."
          onRetry={() => navigation.goBack()}
          retryLabel="Go Back"
        />
      </View>
    );
  }

  const completedCount = rawEmpTasks.filter(t => t.status === 'APPROVED').length;
  const overdueCount = rawEmpTasks.filter(t => computeIsOverdue(t)).length;

  return (
    <View style={styles.root}>
      <AppHeader
        title="Employee Details"
        subtitle={employee.isActive ? 'Active' : 'Deactivated'}
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.profileRow}>
          <Avatar
            name={employee.fullName}
            size={56}
            tone={employee.isActive ? 'sage' : 'terracotta'}
          />
          <View style={styles.profileText}>
            <AppText variant="h1">{employee.fullName}</AppText>
            <AppText variant="caption" color="textSecondary">
              {employee.jobTitle} · Joined {employee.joinedAtLabel}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {employee.email}
            </AppText>
          </View>
        </View>

        <View style={styles.kpiStrip}>
          <View style={styles.kpiCell}>
            <AppText variant="h1" tabularNums>
              {rawEmpTasks.length}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              Assigned
            </AppText>
          </View>
          <View style={styles.kpiCell}>
            <AppText variant="h1" color="success" tabularNums>
              {completedCount}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              Approved
            </AppText>
          </View>
          <View style={styles.kpiCell}>
            <AppText variant="h1" color="error" tabularNums>
              {overdueCount}
            </AppText>
            <AppText variant="micro" color="textSecondary">
              Overdue
            </AppText>
          </View>
        </View>

        <View style={styles.actionsRow}>
          {employee.isActive ? (
            <AppButton
              label="Assign Task"
              leftIcon={<Plus size={16} color={colors.surface} strokeWidth={2} />}
              onPress={() =>
                navigation.navigate('CreateTask', {
                  preselectedEmployeeId: employee.id,
                })
              }
              style={styles.actionHalf}
            />
          ) : null}
          <AppButton
            label="Performance"
            variant="secondary"
            leftIcon={<BarChart2 size={16} color={colors.textPrimary} strokeWidth={1.75} />}
            onPress={() =>
              navigation.navigate('EmployeePerformance', {
                employeeId: employee.id,
              })
            }
            style={styles.actionHalf}
          />
        </View>

        <AppButton
          label="Availability & Break History"
          variant="secondary"
          leftIcon={<Clock size={16} color={colors.accentSage} strokeWidth={1.75} />}
          onPress={() =>
            navigation.navigate('AdminEmployeeAvailability', {
              employeeId: employee.id,
            })
          }
          style={styles.statusToggleBtn}
        />

        <AppButton
          label={employee.isActive ? 'Deactivate Employee' : 'Activate Employee'}
          variant={employee.isActive ? 'destructive' : 'secondary'}
          onPress={() => setConfirmToggle(true)}
          style={styles.statusToggleBtn}
        />

        {employee.isActive ? (
          <AppButton
            label="Message Employee"
            variant="secondary"
            leftIcon={<MessageSquare size={16} color={colors.accentPrimary} strokeWidth={1.75} />}
            onPress={() =>
              navigation.navigate('DirectChat', {
                recipientId: employee.id,
                recipientName: employee.fullName,
              })
            }
            style={styles.statusToggleBtn}
          />
        ) : null}

        {employee.isActive ? (
          <AppButton
            label="Call Employee"
            variant="secondary"
            leftIcon={<BellRing size={16} color={colors.accentPrimary} strokeWidth={1.75} />}
            onPress={() =>
              navigation.navigate('CallEmployee', {
                preselectedEmployeeId: employee.id,
              })
            }
            style={styles.callBtn}
          />
        ) : null}

        <AppText variant="h2" style={styles.sectionTitle}>
          Task History ({empTasks.length})
        </AppText>

        {empTasks.length === 0 ? (
          <EmptyState
            title={`No tasks assigned to ${employee.fullName}`}
            description="Assign a task to get started."
          />
        ) : (
          <View style={styles.stack}>
            {empTasks.map(task => (
              <TaskCard
                key={task.id}
                task={task}
                showAssignee={false}
                onPress={taskId =>
                  navigation.navigate('AdminTaskDetails', { taskId })
                }
              />
            ))}
          </View>
        )}
      </ScrollView>

      <ConfirmModal
        visible={confirmToggle}
        title={
          employee.isActive
            ? `Deactivate ${employee.fullName}?`
            : `Activate ${employee.fullName}?`
        }
        message={
          employee.isActive
            ? 'Deactivated employees cannot sign in or receive new task assignments.'
            : 'This employee will regain access to TaskFlow and can be assigned new tasks.'
        }
        confirmLabel={employee.isActive ? 'Deactivate' : 'Activate'}
        destructive={employee.isActive}
        onCancel={() => setConfirmToggle(false)}
        onConfirm={() => {
          toggleStatusMutation.mutate(!employee.isActive);
          setConfirmToggle(false);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  profileText: { flex: 1, gap: 2 },
  kpiStrip: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
  },
  kpiCell: { flex: 1, alignItems: 'center' },
  actionsRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  actionHalf: { flex: 1 },
  statusToggleBtn: { marginBottom: spacing.sm },
  callBtn: { marginBottom: spacing.xl },
  sectionTitle: { marginBottom: spacing.sm },
  stack: { gap: spacing.sm },
});
