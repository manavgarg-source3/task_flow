import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  BarChart2,
  BellRing,
  Clock,
  Crown,
  History,
  Layers,
  MessageSquare,
  Plus,
  Star,
  UserMinus,
} from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  Avatar,
  ConfirmModal,
  EmptyState,
  LoadingState,
  TaskCard,
} from '../../../components';
import {
  useAdminEmployeeDetail,
  useAdminEmployeeTeams,
  useAdminTasks,
  useAdminTeams,
  useSetEmployeePrimaryTeamMutation,
  useToggleEmployeeStatusMutation,
} from '../../../services/hooks';
import {
  addAdminTeamMembers,
  removeAdminTeamMember,
} from '../../../services/teamsService';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../../services/queryKeys';
import { colors, radius, shadows, spacing } from '../../../theme';
import { EmployeeTeamMembershipItem } from '../../../types/domain';
import { computeIsOverdue, toTaskSummary } from '../../../utils/taskLifecycle';
import { formatTeamDate } from '../../teams/utils/teamLabels';

export const EmployeeDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  const employeeId: string = route.params.employeeId;
  const queryClient = useQueryClient();
  const { data: employee, isLoading } = useAdminEmployeeDetail(employeeId);
  const { data: empTeamsData } = useAdminEmployeeTeams(employeeId);
  const { data: allTeamsData } = useAdminTeams({ status: 'ACTIVE', limit: 100 });
  const { data: taskData } = useAdminTasks({ assigneeId: employeeId, limit: 100 });
  const toggleStatusMutation = useToggleEmployeeStatusMutation(employeeId);
  const setPrimaryTeamMutation = useSetEmployeePrimaryTeamMutation(employeeId);

  const [confirmToggle, setConfirmToggle] = useState(false);
  const [teamActionError, setTeamActionError] = useState<string | undefined>();
  const [addTeamModalOpen, setAddTeamModalOpen] = useState(false);
  const [addingTeamId, setAddingTeamId] = useState<string | null>(null);
  const [membershipToRemove, setMembershipToRemove] =
    useState<EmployeeTeamMembershipItem | null>(null);

  const empTeams = useMemo(() => empTeamsData?.teams ?? [], [empTeamsData?.teams]);
  const currentTeamIds = useMemo(
    () => new Set(empTeams.map(t => t.teamId)),
    [empTeams],
  );
  const addableTeams = useMemo(
    () =>
      (allTeamsData?.teams ?? []).filter(
        t => t.status === 'ACTIVE' && !currentTeamIds.has(t.id),
      ),
    [allTeamsData?.teams, currentTeamIds],
  );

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

  if (isLoading) {
    return (
      <View style={styles.root}>
        <AppHeader title="Employee Details" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  if (!employee) {
    return (
      <View style={styles.root}>
        <AppHeader title="Employee Details" onBack={() => navigation.goBack()} />
        <EmptyState
          title="Employee unavailable"
          description="This employee profile could not be loaded right now."
          actionLabel="Go Back"
          onAction={() => navigation.goBack()}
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
          onPress={() => {
            setTeamActionError(undefined);
            setConfirmToggle(true);
          }}
          style={styles.statusToggleBtn}
        />

        {teamActionError ? (
          <AppCard variant="sand" style={styles.errorBanner}>
            <AppText variant="caption" color="error">
              {teamActionError}
            </AppText>
          </AppCard>
        ) : null}

        {/* Teams & Leadership Section */}
        <AppCard variant="surface" style={styles.teamsCard}>
          <View style={styles.teamsCardHeader}>
            <View style={styles.teamsTitleRow}>
              <Layers size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="title">Teams ({empTeams.length})</AppText>
            </View>
            <View style={styles.teamsHeaderActions}>
              <Pressable
                onPress={() =>
                  navigation.navigate('TeamHistory', {
                    employeeId: employee.id,
                    title: `${employee.fullName} Team History`,
                  })
                }
                style={styles.inlineHeaderAction}>
                <History size={14} color={colors.textSecondary} />
                <AppText variant="caption" color="textSecondary">
                  History
                </AppText>
              </Pressable>
              {employee.isActive ? (
                <Pressable
                  onPress={() => {
                    setTeamActionError(undefined);
                    setAddTeamModalOpen(true);
                  }}
                  style={styles.inlineHeaderAction}>
                  <Plus size={14} color={colors.accentPrimary} />
                  <AppText variant="caption" color="accentPrimary">
                    Add to Team
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          </View>

          {empTeamsData?.primaryTeam ? (
            <View style={styles.primaryHighlight}>
              <Star size={14} color={colors.accentSage} />
              <AppText variant="caption" color="accentSage">
                Primary Team: {empTeamsData.primaryTeam.name}
              </AppText>
            </View>
          ) : (
            <AppText variant="caption" color="textSecondary">
              Primary Team: None designated
            </AppText>
          )}

          {empTeams.length === 0 ? (
            <AppText variant="caption" color="textSecondary">
              Not assigned to any active teams.
            </AppText>
          ) : (
            <View style={styles.teamItemsList}>
              {empTeams.map(membership => (
                <View key={membership.membershipId} style={styles.teamItemRow}>
                  <Pressable
                    onPress={() =>
                      navigation.navigate('TeamDetails', {
                        teamId: membership.teamId,
                      })
                    }
                    style={styles.teamItemInfo}>
                    <AppText variant="bodyMedium">{membership.teamName}</AppText>
                    <AppText variant="micro" color="textSecondary">
                      Joined {formatTeamDate(membership.joinedAt)} ·{' '}
                      {membership.teamStatus === 'ACTIVE' ? 'Active' : 'Inactive'}
                    </AppText>
                  </Pressable>
                  <View style={styles.teamItemBadges}>
                    {membership.isTeamLead ? (
                      <View style={styles.leadPill}>
                        <Crown size={11} color={colors.accentPrimary} />
                        <AppText variant="micro" color="accentPrimary">
                          Lead
                        </AppText>
                      </View>
                    ) : null}
                    {membership.isPrimary ? (
                      <View style={styles.primaryPill}>
                        <AppText variant="micro" color="accentSage">
                          Primary
                        </AppText>
                      </View>
                    ) : membership.teamStatus === 'ACTIVE' ? (
                      <Pressable
                        onPress={async () => {
                          setTeamActionError(undefined);
                          try {
                            await setPrimaryTeamMutation.mutateAsync(
                              membership.teamId,
                            );
                          } catch (err) {
                            setTeamActionError(
                              err instanceof Error
                                ? err.message
                                : 'Could not change primary team.',
                            );
                          }
                        }}
                        style={styles.makePrimaryBtn}>
                        <AppText variant="micro" color="accentSage">
                          Set Primary
                        </AppText>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityLabel={`Remove from ${membership.teamName}`}
                      onPress={() => setMembershipToRemove(membership)}
                      style={styles.removeTeamBtn}>
                      <UserMinus size={14} color={colors.error} />
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          )}
        </AppCard>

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
            ? 'Deactivated employees cannot sign in or receive new task assignments. If they lead a team, clear or replace the Team Lead first.'
            : 'This employee will regain access to TaskFlow and can be assigned new tasks.'
        }
        confirmLabel={employee.isActive ? 'Deactivate' : 'Activate'}
        destructive={employee.isActive}
        onCancel={() => setConfirmToggle(false)}
        onConfirm={async () => {
          setConfirmToggle(false);
          try {
            await toggleStatusMutation.mutateAsync(!employee.isActive);
          } catch (err) {
            setTeamActionError(
              err instanceof Error
                ? err.message
                : 'Unable to update employee status.',
            );
          }
        }}
      />

      {/* Add Employee to Team Modal */}
      <Modal
        visible={addTeamModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddTeamModalOpen(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setAddTeamModalOpen(false)}>
          <Pressable
            style={[styles.modalSheet, shadows.sheet]}
            onPress={() => {}}>
            <AppText variant="h2">Add to Team</AppText>
            <AppText variant="caption" color="textSecondary">
              Select an active team for {employee.fullName}.
            </AppText>
            <ScrollView style={styles.modalList}>
              {addableTeams.length === 0 ? (
                <AppText variant="caption" color="textSecondary">
                  No additional active teams available.
                </AppText>
              ) : (
                addableTeams.map(t => (
                  <Pressable
                    key={t.id}
                    disabled={addingTeamId !== null}
                    onPress={async () => {
                      setAddingTeamId(t.id);
                      setTeamActionError(undefined);
                      try {
                        await addAdminTeamMembers(t.id, {
                          employeeId: employee.id,
                          makePrimary: empTeams.length === 0,
                        });
                        await Promise.all([
                          queryClient.invalidateQueries({
                            queryKey: queryKeys.adminEmployeeTeams(employeeId),
                          }),
                          queryClient.invalidateQueries({
                            queryKey: queryKeys.adminEmployeeDetail(employeeId),
                          }),
                          queryClient.invalidateQueries({
                            queryKey: ['admin', 'teams'],
                          }),
                          queryClient.invalidateQueries({
                            queryKey: ['admin', 'employees'],
                          }),
                        ]);
                        setAddTeamModalOpen(false);
                      } catch (err) {
                        setTeamActionError(
                          err instanceof Error
                            ? err.message
                            : 'Could not add employee to team.',
                        );
                        setAddTeamModalOpen(false);
                      } finally {
                        setAddingTeamId(null);
                      }
                    }}
                    style={styles.modalTeamRow}>
                    <AppText variant="bodyMedium">{t.name}</AppText>
                    <AppText variant="caption" color="textSecondary">
                      {t.activeMemberCount} members
                    </AppText>
                  </Pressable>
                ))
              )}
            </ScrollView>
            <AppButton
              label="Close"
              variant="secondary"
              onPress={() => setAddTeamModalOpen(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>

      {/* Confirm Remove from Team */}
      <ConfirmModal
        visible={Boolean(membershipToRemove)}
        title={`Remove from ${membershipToRemove?.teamName ?? 'team'}?`}
        message={
          membershipToRemove?.isTeamLead
            ? `${employee.fullName} is currently the Team Lead of ${membershipToRemove.teamName}. Appoint a replacement or clear the Team Lead before removing them.`
            : `Remove ${employee.fullName} from ${membershipToRemove?.teamName}? Historical membership records remain preserved.`
        }
        confirmLabel="Remove"
        destructive
        onCancel={() => setMembershipToRemove(null)}
        onConfirm={async () => {
          const target = membershipToRemove;
          setMembershipToRemove(null);
          if (!target) return;
          setTeamActionError(undefined);
          try {
            await removeAdminTeamMember(target.teamId, employee.id);
            await Promise.all([
              queryClient.invalidateQueries({
                queryKey: queryKeys.adminEmployeeTeams(employeeId),
              }),
              queryClient.invalidateQueries({
                queryKey: queryKeys.adminEmployeeDetail(employeeId),
              }),
              queryClient.invalidateQueries({
                queryKey: ['admin', 'teams'],
              }),
              queryClient.invalidateQueries({
                queryKey: ['admin', 'employees'],
              }),
            ]);
          } catch (err) {
            setTeamActionError(
              err instanceof Error
                ? err.message
                : 'Unable to remove employee from team.',
            );
          }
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
  errorBanner: { borderColor: colors.error, marginBottom: spacing.sm },
  teamsCard: { marginBottom: spacing.md, gap: spacing.sm },
  teamsCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  teamsTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  teamsHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  inlineHeaderAction: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  primaryHighlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.statusSubmittedBg,
    alignSelf: 'flex-start',
  },
  teamItemsList: { gap: spacing.xs },
  teamItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  teamItemInfo: { flex: 1 },
  teamItemBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  leadPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  primaryPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.statusSubmittedBg,
  },
  makePrimaryBtn: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.accentSage,
  },
  removeTeamBtn: { padding: 4 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    maxHeight: '75%',
    gap: spacing.sm,
  },
  modalList: { maxHeight: 280 },
  modalTeamRow: {
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
});
