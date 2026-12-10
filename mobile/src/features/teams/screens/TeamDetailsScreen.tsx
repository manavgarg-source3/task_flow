import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  Check,
  Crown,
  Edit3,
  History,
  Layers,
  Star,
  UserMinus,
  UserPlus,
} from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../components';
import {
  useAddTeamMembersMutation,
  useAdminAssignmentGroups,
  useAdminEmployees,
  useAdminTeamDetail,
  useAssignTeamLeadMutation,
  useRemoveTeamMemberMutation,
  useUpdateTeamStatusMutation,
} from '../../../services/hooks';
import { colors, radius, shadows, spacing } from '../../../theme';
import { TeamMemberItem } from '../../../types/domain';
import { describeTeamEvent, formatTeamDate } from '../utils/teamLabels';
import {
  formatClockTime,
  formatCombinedPresenceLabel,
  getPresenceVisual,
} from '../../availability/utils/availabilityUi';

export const TeamDetailsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const teamId: string = route.params.teamId;

  const { data, isLoading, isError, error, refetch } =
    useAdminTeamDetail(teamId);
  const { data: teamBatchesData } = useAdminAssignmentGroups({
    teamId,
    limit: 10,
  });
  const { data: empData } = useAdminEmployees({ status: 'active', limit: 100 });
  const addMembersMutation = useAddTeamMembersMutation(teamId);
  const removeMemberMutation = useRemoveTeamMemberMutation(teamId);
  const assignLeadMutation = useAssignTeamLeadMutation(teamId);
  const statusMutation = useUpdateTeamStatusMutation(teamId);

  const [actionError, setActionError] = useState<string | undefined>();
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedToAdd, setSelectedToAdd] = useState<string[]>([]);
  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<TeamMemberItem | null>(
    null,
  );
  const [confirmToggleStatus, setConfirmToggleStatus] = useState(false);

  const team = data?.team;
  const members = useMemo(() => data?.members ?? [], [data?.members]);
  const recentHistory = useMemo(
    () => data?.recentHistory ?? [],
    [data?.recentHistory],
  );
  const teamBatches = useMemo(
    () => teamBatchesData?.assignmentGroups ?? [],
    [teamBatchesData?.assignmentGroups],
  );

  const activeMemberIds = useMemo(
    () => new Set(members.map(m => m.employeeId)),
    [members],
  );

  const availableEmployeesToAdd = useMemo(
    () =>
      (empData?.employees ?? []).filter(
        e => e.isActive && !activeMemberIds.has(e.id),
      ),
    [empData?.employees, activeMemberIds],
  );

  if (isLoading) {
    return (
      <View style={styles.root}>
        <AppHeader title="Team Details" onBack={() => navigation.goBack()} />
        <View style={styles.statePad}>
          <LoadingState rows={4} />
        </View>
      </View>
    );
  }

  if (isError || !team) {
    return (
      <View style={styles.root}>
        <AppHeader title="Team Details" onBack={() => navigation.goBack()} />
        <ErrorState
          message={
            error instanceof Error ? error.message : 'Team could not be loaded.'
          }
          onRetry={() => refetch()}
        />
      </View>
    );
  }

  const isActive = team.status === 'ACTIVE';

  const handleConfirmAddMembers = async () => {
    if (selectedToAdd.length === 0) return;
    setActionError(undefined);
    try {
      await addMembersMutation.mutateAsync({ employeeIds: selectedToAdd });
      setSelectedToAdd([]);
      setAddModalOpen(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not add team members.',
      );
    }
  };

  const handleAssignLead = async (employeeId: string | null) => {
    setActionError(undefined);
    try {
      await assignLeadMutation.mutateAsync(employeeId);
      setLeadModalOpen(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not update Team Lead.',
      );
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={team.name}
        subtitle={`${isActive ? 'Active' : 'Inactive'} · ${team.activeMemberCount} members`}
        onBack={() => navigation.goBack()}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit team"
            onPress={() => navigation.navigate('EditTeam', { teamId: team.id })}
            style={styles.headerEditBtn}>
            <Edit3 size={18} color={colors.textPrimary} strokeWidth={1.75} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content}>
        <AppCard variant="surface" style={styles.summaryCard}>
          <View style={styles.summaryHeader}>
            <AppText variant="h1" style={styles.flex}>
              {team.name}
            </AppText>
            <View
              style={[
                styles.statusBadge,
                isActive ? styles.activeBadge : styles.inactiveBadge,
              ]}>
              <AppText
                variant="micro"
                style={{
                  color: isActive
                    ? colors.statusApprovedText
                    : colors.statusNotStartedText,
                }}>
                {isActive ? 'Active' : 'Inactive'}
              </AppText>
            </View>
          </View>

          <AppText variant="body" color="textSecondary">
            {team.description || 'No description provided.'}
          </AppText>

          <View style={styles.metaGrid}>
            <View style={styles.metaCell}>
              <AppText variant="micro" color="textSecondary">
                Active Members
              </AppText>
              <AppText variant="h2" tabularNums>
                {team.activeMemberCount}
              </AppText>
            </View>
            <View style={styles.metaCell}>
              <AppText variant="micro" color="textSecondary">
                Past Stints
              </AppText>
              <AppText variant="h2" tabularNums>
                {team.historicalMemberCount}
              </AppText>
            </View>
            <View style={styles.metaCell}>
              <AppText variant="micro" color="textSecondary">
                Created
              </AppText>
              <AppText variant="caption" color="textPrimary">
                {formatTeamDate(team.createdAt)}
              </AppText>
            </View>
          </View>
        </AppCard>

        {actionError ? (
          <AppCard variant="sand" style={styles.errorBanner}>
            <AppText variant="caption" color="error">
              {actionError}
            </AppText>
          </AppCard>
        ) : null}

        {/* Team Lead Card */}
        <AppCard variant="surface" style={styles.sectionCard}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconLabelRow}>
              <Crown size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="title">Team Lead</AppText>
            </View>
            {isActive ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setLeadModalOpen(true)}>
                <AppText variant="caption" color="accentPrimary">
                  {team.leadEmployee ? 'Change / Clear' : 'Appoint Lead'}
                </AppText>
              </Pressable>
            ) : null}
          </View>

          {team.leadEmployee ? (
            <Pressable
              onPress={() =>
                navigation.navigate('EmployeeDetails', {
                  employeeId: team.leadEmployee!.id,
                })
              }
              style={styles.leadInfoRow}>
              <Avatar name={team.leadEmployee.fullName} size={40} tone="terracotta" />
              <View style={styles.flex}>
                <AppText variant="bodyMedium">{team.leadEmployee.fullName}</AppText>
                <AppText variant="caption" color="textSecondary">
                  {team.leadEmployee.jobTitle || team.leadEmployee.email}
                </AppText>
              </View>
            </Pressable>
          ) : (
            <AppText variant="caption" color="textSecondary">
              No active Team Lead appointed. Team Leads remain Employee accounts
              with no extra Admin privileges.
            </AppText>
          )}
        </AppCard>

        {/* Actions */}
        <View style={styles.actionsRow}>
          <AppButton
            label="Add Members"
            disabled={!isActive}
            leftIcon={<UserPlus size={16} color={colors.surface} />}
            onPress={() => {
              setSelectedToAdd([]);
              setActionError(undefined);
              setAddModalOpen(true);
            }}
            style={styles.flex}
          />
          <AppButton
            label={isActive ? 'Deactivate' : 'Reactivate'}
            variant={isActive ? 'destructive' : 'secondary'}
            onPress={() => setConfirmToggleStatus(true)}
            loading={statusMutation.isPending}
            style={styles.flex}
          />
        </View>

        {/* Active Members */}
        <View style={styles.sectionHeaderRow}>
          <AppText variant="h2">Active Members ({members.length})</AppText>
        </View>

        {members.length === 0 ? (
          <EmptyState
            title="No active members"
            description={
              isActive
                ? 'Add active employees to start building this team.'
                : 'Reactivate this team before adding members.'
            }
            actionLabel={isActive ? 'Add Members' : undefined}
            onAction={isActive ? () => setAddModalOpen(true) : undefined}
          />
        ) : (
          <View style={styles.stack}>
            {members.map(member => (
              <AppCard key={member.membershipId} variant="surface" style={styles.memberCard}>
                <Pressable
                  onPress={() =>
                    navigation.navigate('EmployeeDetails', {
                      employeeId: member.employeeId,
                    })
                  }
                  style={styles.memberTopRow}>
                  <Avatar
                    name={member.employee.fullName}
                    size={42}
                    tone={member.isTeamLead ? 'terracotta' : 'sand'}
                  />
                  <View style={styles.flex}>
                    <AppText variant="bodyMedium">
                      {member.employee.fullName}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {member.employee.jobTitle || member.employee.email}
                    </AppText>
                    <AppText variant="micro" color="textSecondary">
                      Joined {formatTeamDate(member.joinedAt)}
                    </AppText>
                    {member.availability ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
                        <View
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 4,
                            backgroundColor: getPresenceVisual(
                              member.availability.connectionStatus,
                            ).dotColor,
                          }}
                        />
                        <AppText variant="micro" color="textSecondary">
                          {formatCombinedPresenceLabel(
                            member.availability.connectionStatus,
                            member.availability.workStatus,
                          )}
                          {member.availability.sessionStartedAt
                            ? ` · Since ${formatClockTime(member.availability.sessionStartedAt)}`
                            : ''}
                          {member.availability.lastHeartbeatAt || member.availability.lastSeenAt
                            ? ` · ${formatClockTime(
                                (member.availability.lastHeartbeatAt ??
                                  member.availability.lastSeenAt)!,
                              )}`
                            : ''}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                </Pressable>

                <View style={styles.memberBadgesRow}>
                  {member.isTeamLead ? (
                    <View style={styles.leadPill}>
                      <Crown size={12} color={colors.accentPrimary} />
                      <AppText variant="micro" color="accentPrimary">
                        Team Lead
                      </AppText>
                    </View>
                  ) : null}
                  {member.isPrimary ? (
                    <View style={styles.primaryPill}>
                      <Star size={12} color={colors.accentSage} />
                      <AppText variant="micro" color="accentSage">
                        Primary Team
                      </AppText>
                    </View>
                  ) : null}

                  <View style={styles.memberBtns}>
                    {isActive && !member.isTeamLead ? (
                      <Pressable
                        onPress={() => handleAssignLead(member.employeeId)}
                        style={styles.inlineActionBtn}>
                        <AppText variant="micro" color="accentPrimary">
                          Make Lead
                        </AppText>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityLabel={`Remove ${member.employee.fullName}`}
                      onPress={() => setMemberToRemove(member)}
                      style={styles.inlineRemoveBtn}>
                      <UserMinus size={14} color={colors.error} />
                      <AppText variant="micro" color="error">
                        Remove
                      </AppText>
                    </Pressable>
                  </View>
                </View>
              </AppCard>
            ))}
          </View>
        )}

        {/* Team Tasks & Assignment Batches */}
        <View style={styles.sectionHeaderRow}>
          <View style={styles.iconLabelRow}>
            <Layers size={18} color={colors.accentPrimary} strokeWidth={1.75} />
            <AppText variant="h2">Team Tasks ({teamBatches.length})</AppText>
          </View>
          {isActive ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                navigation.navigate('CreateTask', { preselectedTeamId: team.id })
              }
              style={styles.historyLink}>
              <AppText variant="caption" color="accentPrimary">
                Assign Task
              </AppText>
            </Pressable>
          ) : null}
        </View>

        {teamBatches.length === 0 ? (
          <AppCard variant="sand" style={styles.prompt2Card}>
            <AppText variant="caption" color="textSecondary">
              {isActive
                ? 'No tasks assigned to this team yet. Use Assign Task above to create a Collaborative or Individual team assignment with an immutable membership snapshot.'
                : 'No team-based tasks recorded for this team. Inactive teams cannot receive new assignments.'}
            </AppText>
          </AppCard>
        ) : (
          <View style={styles.stack}>
            {teamBatches.map(batch => (
              <Pressable
                key={batch.id}
                onPress={() =>
                  navigation.navigate('AssignmentGroupDetails', {
                    groupId: batch.id,
                  })
                }>
                <AppCard variant="surface" style={styles.historyCard}>
                  <AppText variant="bodyMedium" numberOfLines={1}>
                    {batch.title}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    {batch.executionMode === 'COLLABORATIVE'
                      ? 'Collaborative Shared Task'
                      : `Individual Batch · ${batch.tasksCount ?? batch.snapshotCount ?? 0} instances`}
                    {batch.cancelledAt ? ' · Cancelled' : ''}
                  </AppText>
                  <AppText variant="micro" color="textSecondary">
                    Snapshot {formatTeamDate(batch.statusSnapshotAt)} · Due{' '}
                    {formatTeamDate(batch.submissionDeadline)}
                  </AppText>
                </AppCard>
              </Pressable>
            ))}
          </View>
        )}

        {/* Membership History Preview */}
        <View style={styles.sectionHeaderRow}>
          <AppText variant="h2">Membership History</AppText>
          <Pressable
            onPress={() =>
              navigation.navigate('TeamHistory', {
                teamId: team.id,
                title: `${team.name} History`,
              })
            }
            style={styles.historyLink}>
            <History size={15} color={colors.accentPrimary} />
            <AppText variant="caption" color="accentPrimary">
              View All
            </AppText>
          </Pressable>
        </View>

        {recentHistory.length === 0 ? (
          <AppText variant="caption" color="textSecondary">
            No history events recorded yet.
          </AppText>
        ) : (
          <View style={styles.stack}>
            {recentHistory.slice(0, 5).map(ev => (
              <AppCard key={ev.id} variant="surface" style={styles.historyCard}>
                <AppText variant="caption" color="textPrimary">
                  {describeTeamEvent(ev)}
                </AppText>
                <AppText variant="micro" color="textSecondary">
                  {formatTeamDate(ev.createdAt)}
                </AppText>
              </AppCard>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Add Members Modal */}
      <Modal
        visible={addModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAddModalOpen(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setAddModalOpen(false)}>
          <Pressable
            style={[styles.modalSheet, shadows.sheet]}
            onPress={() => {}}>
            <AppText variant="h2">Add Team Members</AppText>
            <AppText
              variant="caption"
              color="textSecondary"
              style={styles.modalSub}>
              Select active employees to add to {team.name}.
            </AppText>

            <ScrollView style={styles.modalList}>
              {availableEmployeesToAdd.length === 0 ? (
                <AppText variant="caption" color="textSecondary">
                  All active employees are already in this team.
                </AppText>
              ) : (
                availableEmployeesToAdd.map(emp => {
                  const picked = selectedToAdd.includes(emp.id);
                  return (
                    <Pressable
                      key={emp.id}
                      onPress={() =>
                        setSelectedToAdd(prev =>
                          prev.includes(emp.id)
                            ? prev.filter(id => id !== emp.id)
                            : [...prev, emp.id],
                        )
                      }
                      style={[
                        styles.pickRow,
                        picked && styles.pickRowSelected,
                      ]}>
                      <View
                        style={[
                          styles.checkbox,
                          picked && styles.checkboxChecked,
                        ]}>
                        {picked ? (
                          <Check size={14} color={colors.surface} strokeWidth={2.5} />
                        ) : null}
                      </View>
                      <View style={styles.flex}>
                        <AppText variant="bodyMedium">{emp.fullName}</AppText>
                        <AppText variant="caption" color="textSecondary">
                          {emp.jobTitle || emp.email}
                        </AppText>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            <View style={styles.modalFooter}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={() => setAddModalOpen(false)}
                style={styles.flex}
              />
              <AppButton
                label={`Add (${selectedToAdd.length})`}
                disabled={selectedToAdd.length === 0}
                loading={addMembersMutation.isPending}
                onPress={handleConfirmAddMembers}
                style={styles.flex}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Appoint / Change / Clear Team Lead Modal */}
      <Modal
        visible={leadModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLeadModalOpen(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setLeadModalOpen(false)}>
          <Pressable
            style={[styles.modalSheet, shadows.sheet]}
            onPress={() => {}}>
            <AppText variant="h2">Manage Team Lead</AppText>
            <AppText
              variant="caption"
              color="textSecondary"
              style={styles.modalSub}>
              Choose an active member to lead {team.name}, or clear the Team Lead
              designation.
            </AppText>

            <ScrollView style={styles.modalList}>
              <Pressable
                onPress={() => handleAssignLead(null)}
                style={[
                  styles.pickRow,
                  team.leadEmployeeId === null && styles.pickRowSelected,
                ]}>
                <AppText variant="bodyMedium" color="textSecondary">
                  Clear Team Lead (None)
                </AppText>
              </Pressable>
              {members.map(m => {
                const selected = team.leadEmployeeId === m.employeeId;
                return (
                  <Pressable
                    key={m.membershipId}
                    onPress={() => handleAssignLead(m.employeeId)}
                    style={[
                      styles.pickRow,
                      selected && styles.pickRowSelected,
                    ]}>
                    <Avatar
                      name={m.employee.fullName}
                      size={32}
                      tone={selected ? 'terracotta' : 'sand'}
                    />
                    <View style={styles.flex}>
                      <AppText variant="bodyMedium">
                        {m.employee.fullName}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {m.employee.jobTitle || m.employee.email}
                      </AppText>
                    </View>
                    {selected ? (
                      <Crown size={16} color={colors.accentPrimary} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>

            <AppButton
              label="Close"
              variant="secondary"
              onPress={() => setLeadModalOpen(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>

      {/* Remove Member Confirmation */}
      <ConfirmModal
        visible={Boolean(memberToRemove)}
        title={`Remove ${memberToRemove?.employee.fullName ?? 'member'}?`}
        message={
          memberToRemove?.isTeamLead
            ? 'This employee is currently Team Lead. Appoint a replacement or clear the Team Lead designation before removing them.'
            : `They will be removed from ${team.name}. Historical membership dates remain preserved.`
        }
        confirmLabel="Remove Member"
        destructive
        onCancel={() => setMemberToRemove(null)}
        onConfirm={async () => {
          const target = memberToRemove;
          setMemberToRemove(null);
          if (!target) return;
          setActionError(undefined);
          try {
            await removeMemberMutation.mutateAsync(target.employeeId);
          } catch (err) {
            setActionError(
              err instanceof Error
                ? err.message
                : 'Unable to remove team member.',
            );
          }
        }}
      />

      {/* Deactivate / Reactivate Team Confirmation */}
      <ConfirmModal
        visible={confirmToggleStatus}
        title={isActive ? `Deactivate ${team.name}?` : `Reactivate ${team.name}?`}
        message={
          isActive
            ? 'Deactivated teams cannot accept new members or future team assignments. Historical membership records remain intact.'
            : 'Reactivating allows new members and future team operations.'
        }
        confirmLabel={isActive ? 'Deactivate' : 'Reactivate'}
        destructive={isActive}
        onCancel={() => setConfirmToggleStatus(false)}
        onConfirm={async () => {
          setConfirmToggleStatus(false);
          setActionError(undefined);
          try {
            await statusMutation.mutateAsync(isActive ? 'INACTIVE' : 'ACTIVE');
          } catch (err) {
            setActionError(
              err instanceof Error
                ? err.message
                : 'Unable to update team status.',
            );
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  statePad: { padding: spacing.lg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  headerEditBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: { gap: spacing.sm },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  statusBadge: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  activeBadge: {
    backgroundColor: colors.statusApprovedBg,
    borderColor: colors.statusApprovedBorder,
  },
  inactiveBadge: {
    backgroundColor: colors.statusNotStartedBg,
    borderColor: colors.statusNotStartedBorder,
  },
  metaGrid: {
    flexDirection: 'row',
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.sm,
  },
  metaCell: { flex: 1, gap: 2 },
  errorBanner: { borderColor: colors.error },
  sectionCard: { gap: spacing.sm },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  leadInfoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionsRow: { flexDirection: 'row', gap: spacing.sm },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stack: { gap: spacing.xs },
  memberCard: { gap: spacing.xs },
  memberTopRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  memberBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  leadPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  primaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.statusSubmittedBg,
  },
  memberBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 'auto',
    gap: spacing.sm,
  },
  inlineActionBtn: { paddingVertical: 4, paddingHorizontal: 6 },
  inlineRemoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  prompt2Card: { gap: spacing.xs },
  historyCard: { gap: 2 },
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
    maxHeight: '80%',
    gap: spacing.sm,
  },
  modalSub: { marginBottom: spacing.xs },
  modalList: { maxHeight: 300 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
  pickRowSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  modalFooter: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
});
