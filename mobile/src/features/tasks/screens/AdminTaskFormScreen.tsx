import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Calendar, ChevronDown, Clock, Star, UserCheck, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppText,
  Avatar,
  DraftLink,
  ErrorPopupModal,
  LinkBuilder,
} from '../../../components';
import { colors, radius, shadows, spacing, touchTarget } from '../../../theme';
import {
  useAdminEmployees,
  useAdminTaskDetail,
  useAdminTeamDetail,
  useAdminTeams,
  useCreateTaskMutation,
  useUpdateTaskMutation,
} from '../../../services/hooks';
import {
  AssignmentTargetType,
  TaskExecutionMode,
  TaskPriority,
} from '../../../types/domain';
import { validateExternalUrl } from '../../../utils/urlValidator';

const PRIORITIES: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const TARGET_OPTIONS: Array<{ key: AssignmentTargetType; label: string }> = [
  { key: 'INDIVIDUAL_EMPLOYEE', label: 'Individual' },
  { key: 'MULTIPLE_EMPLOYEES', label: 'Multiple' },
  { key: 'ENTIRE_TEAM', label: 'Entire Team' },
];
const EXECUTION_MODES: Array<{
  key: Exclude<TaskExecutionMode, 'SINGLE'>;
  label: string;
  hint: string;
}> = [
  {
    key: 'COLLABORATIVE',
    label: 'Collaborative',
    hint: 'One shared task & status; Task Lead submits deliverable.',
  },
  {
    key: 'INDIVIDUAL',
    label: 'Individual Tasks',
    hint: 'Separate task per member + shared team batch discussion.',
  },
];

function getStartOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function makeIsoOffset(daysOffset: number, hour: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

export const AdminTaskFormScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const editTaskId: string | undefined = route.params?.taskId;
  const preselectedEmployeeId: string | undefined =
    route.params?.preselectedEmployeeId;
  const preselectedTeamId: string | undefined =
    route.params?.preselectedTeamId;

  const { data: empData } = useAdminEmployees({ isActive: true, limit: 100 });
  const { data: teamsData } = useAdminTeams({ status: 'ACTIVE', limit: 100 });
  const { data: editTaskData } = useAdminTaskDetail(editTaskId ?? '');
  const createTaskMutation = useCreateTaskMutation();
  const updateTaskMutation = useUpdateTaskMutation(editTaskId ?? '');

  const employees = useMemo(() => empData?.employees ?? [], [empData?.employees]);
  const activeTeams = useMemo(
    () => (teamsData?.teams ?? []).filter(t => t.status === 'ACTIVE'),
    [teamsData?.teams],
  );
  const tasks = useMemo(() => (editTaskData ? [editTaskData] : []), [editTaskData]);

  const existingTask = useMemo(
    () => (editTaskId ? tasks.find(t => t.id === editTaskId) : undefined),
    [editTaskId, tasks],
  );

  const isEdit = Boolean(existingTask);
  const activeEmployees = useMemo(
    () => employees.filter(e => e.isActive),
    [employees],
  );

  const [title, setTitle] = useState(existingTask?.title ?? '');
  const [description, setDescription] = useState(existingTask?.description ?? '');
  const [instructions, setInstructions] = useState(
    existingTask?.instructions ?? '',
  );
  const [targetType, setTargetType] = useState<AssignmentTargetType>(
    preselectedTeamId ? 'ENTIRE_TEAM' : 'INDIVIDUAL_EMPLOYEE',
  );
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    preselectedTeamId ?? '',
  );
  const [executionMode, setExecutionMode] = useState<'COLLABORATIVE' | 'INDIVIDUAL'>(
    'COLLABORATIVE',
  );
  const effectiveTeamId =
    targetType === 'ENTIRE_TEAM'
      ? selectedTeamId || activeTeams[0]?.id || ''
      : '';
  const { data: selectedTeamDetail, isLoading: isTeamDetailLoading } =
    useAdminTeamDetail(effectiveTeamId);
  const activeTeamMembers = useMemo(
    () =>
      (selectedTeamDetail?.members ?? []).filter(
        m => m.employee.isActive !== false,
      ),
    [selectedTeamDetail?.members],
  );

  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>(() => {
    if (existingTask?.assignments && existingTask.assignments.length > 0) {
      return existingTask.assignments.map(a => a.employeeId);
    }
    if (existingTask?.assigneeId) return [existingTask.assigneeId];
    if (preselectedEmployeeId) return [preselectedEmployeeId];
    return activeEmployees[0]?.id ? [activeEmployees[0].id] : [];
  });
  const [teamLeadId, setTeamLeadId] = useState<string | null>(() => {
    const lead = existingTask?.assignments?.find(a => a.assignmentRole === 'LEAD');
    return lead?.employeeId ?? null;
  });
  const [priority, setPriority] = useState<TaskPriority>(
    existingTask?.priority ?? 'MEDIUM',
  );
  const [startDate, setStartDate] = useState<Date | null>(
    new Date(existingTask?.startDateIso ?? makeIsoOffset(0, 9)),
  );
  const [deadlineDate, setDeadlineDate] = useState<Date | null>(
    new Date(existingTask?.deadlineIso ?? makeIsoOffset(2, 18)),
  );
  const [nativePicker, setNativePicker] = useState<{
    field: 'start' | 'deadline';
    mode: 'date' | 'time';
  } | null>(null);
  const [links, setLinks] = useState<DraftLink[]>(
    existingTask?.referenceLinks.map(l => ({
      id: l.id,
      url: l.url,
      label: l.label ?? '',
    })) ?? [],
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleEmployeeSelection = (empId: string) => {
    setSelectedEmployeeIds(prev => {
      if (prev.includes(empId)) {
        const next = prev.filter(id => id !== empId);
        if (teamLeadId === empId) {
          setTeamLeadId(null);
        }
        return next;
      }
      return [...prev, empId];
    });
  };

  const handleNativePickerChange = (
    event: DateTimePickerEvent,
    selected?: Date,
  ) => {
    const current = nativePicker;
    if (Platform.OS === 'android') {
      setNativePicker(null);
    }
    if (!current || event.type === 'dismissed' || !selected) {
      return;
    }
    const base =
      current.field === 'start'
        ? new Date(startDate ?? new Date())
        : new Date(deadlineDate ?? new Date());
    if (current.mode === 'date') {
      base.setFullYear(
        selected.getFullYear(),
        selected.getMonth(),
        selected.getDate(),
      );
    } else {
      base.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }
    if (current.field === 'start') {
      setStartDate(base);
    } else {
      setDeadlineDate(base);
    }
    setError(null);
  };

  const selectedEmployeesList = useMemo(
    () => activeEmployees.filter(e => selectedEmployeeIds.includes(e.id)),
    [activeEmployees, selectedEmployeeIds],
  );

  const resolvedTaskLeadId = useMemo(() => {
    if (executionMode !== 'COLLABORATIVE') return null;
    if (targetType === 'ENTIRE_TEAM') {
      if (
        teamLeadId &&
        activeTeamMembers.some(m => m.employeeId === teamLeadId)
      ) {
        return teamLeadId;
      }
      const teamLead = selectedTeamDetail?.team.leadEmployeeId;
      if (
        teamLead &&
        activeTeamMembers.some(m => m.employeeId === teamLead)
      ) {
        return teamLead;
      }
      return activeTeamMembers[0]?.employeeId ?? null;
    }
    if (targetType === 'MULTIPLE_EMPLOYEES') {
      if (teamLeadId && selectedEmployeeIds.includes(teamLeadId)) {
        return teamLeadId;
      }
      return selectedEmployeeIds[0] ?? null;
    }
    return null;
  }, [
    executionMode,
    targetType,
    teamLeadId,
    activeTeamMembers,
    selectedTeamDetail?.team.leadEmployeeId,
    selectedEmployeeIds,
  ]);

  const handleSubmit = async () => {
    if (!title.trim()) {
      setError('Task title is required.');
      return;
    }
    if (!description.trim()) {
      setError('Task description is required.');
      return;
    }
    if (!isEdit) {
      if (
        targetType === 'INDIVIDUAL_EMPLOYEE' &&
        selectedEmployeeIds.length !== 1
      ) {
        setError('Select one active employee.');
        return;
      }
      if (
        targetType === 'MULTIPLE_EMPLOYEES' &&
        selectedEmployeeIds.length < 2
      ) {
        setError('Select at least two active employees for multi-assignee mode.');
        return;
      }
      if (targetType === 'ENTIRE_TEAM') {
        if (!effectiveTeamId) {
          setError('Select an active team.');
          return;
        }
        if (isTeamDetailLoading) {
          setError('Loading eligible team members. Please wait.');
          return;
        }
        if (activeTeamMembers.length === 0) {
          setError(
            'This team has no eligible active employees. Add members before assigning.',
          );
          return;
        }
      }
      if (
        (targetType === 'MULTIPLE_EMPLOYEES' || targetType === 'ENTIRE_TEAM') &&
        executionMode === 'COLLABORATIVE' &&
        !resolvedTaskLeadId
      ) {
        setError('Select a Task Lead for collaborative execution.');
        return;
      }
    }
    if (!startDate || !deadlineDate) {
      setError('Select both start date/time and deadline date/time.');
      return;
    }
    if (!isEdit && startDate.getTime() < getStartOfToday().getTime()) {
      setError('Start date cannot be in the past.');
      return;
    }
    if (deadlineDate.getTime() < startDate.getTime()) {
      setError('Deadline must not be earlier than the start date and time.');
      return;
    }

    const validatedLinks = [];
    for (const item of links) {
      if (!item.url.trim()) {
        continue;
      }
      const res = validateExternalUrl(item.url, { allowLocalhostHttpInDev: __DEV__ });
      if (!res.isValid || !res.normalizedUrl || !res.domain) {
        setError(res.error ?? 'Fix invalid reference URLs before saving.');
        return;
      }
      validatedLinks.push({
        id: item.id,
        url: res.normalizedUrl,
        label: item.label.trim() || undefined,
        domain: res.domain,
      });
    }

    try {
      if (isEdit && existingTask) {
        if (updateTaskMutation.isPending) return;
        await updateTaskMutation.mutateAsync({
          title: title.trim(),
          description: description.trim(),
          instructions: instructions.trim() || undefined,
          priority,
          startDate: startDate.toISOString(),
          submissionDeadline: deadlineDate.toISOString(),
          referenceLinks: validatedLinks.map(l => ({ url: l.url, label: l.label })),
        });
      } else {
        if (createTaskMutation.isPending) return;
        const basePayload = {
          title: title.trim(),
          description: description.trim(),
          instructions: instructions.trim() || undefined,
          priority,
          startDate: startDate.toISOString(),
          submissionDeadline: deadlineDate.toISOString(),
          referenceLinks: validatedLinks.map(l => ({ url: l.url, label: l.label })),
        };
        if (targetType === 'INDIVIDUAL_EMPLOYEE') {
          await createTaskMutation.mutateAsync({
            ...basePayload,
            targetType: 'INDIVIDUAL_EMPLOYEE',
            executionMode: 'SINGLE',
            assigneeIds: [selectedEmployeeIds[0]],
          });
        } else if (targetType === 'MULTIPLE_EMPLOYEES') {
          await createTaskMutation.mutateAsync({
            ...basePayload,
            targetType: 'MULTIPLE_EMPLOYEES',
            executionMode,
            assigneeIds: selectedEmployeeIds,
            taskLeadId: executionMode === 'COLLABORATIVE' ? resolvedTaskLeadId : null,
          });
        } else {
          await createTaskMutation.mutateAsync({
            ...basePayload,
            targetType: 'ENTIRE_TEAM',
            teamId: effectiveTeamId,
            executionMode,
            taskLeadId: executionMode === 'COLLABORATIVE' ? resolvedTaskLeadId : null,
          });
        }
      }

      navigation.goBack();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save task. Please retry.',
      );
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={isEdit ? 'Edit Task' : 'Create Task'}
        subtitle={isEdit ? existingTask?.title : 'Assign work to an active employee'}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <AppInput
            label="Task Title"
            placeholder="e.g., Q4 Vendor Audit Sheet"
            value={title}
            onChangeText={v => {
              setTitle(v);
              setError(null);
            }}
            containerStyle={styles.field}
          />

          <AppInput
            label="Description"
            placeholder="Clear summary of deliverables and scope..."
            value={description}
            onChangeText={v => {
              setDescription(v);
              setError(null);
            }}
            multiline
            containerStyle={styles.field}
          />

          {!isEdit ? (
            <View style={styles.field}>
              <AppText variant="caption" style={styles.label}>
                Assignment Target
              </AppText>
              <View style={styles.priorityRow}>
                {TARGET_OPTIONS.map(opt => {
                  const active = targetType === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      accessibilityRole="button"
                      onPress={() => {
                        setTargetType(opt.key);
                        setError(null);
                        if (opt.key === 'INDIVIDUAL_EMPLOYEE' && selectedEmployeeIds.length > 1) {
                          setSelectedEmployeeIds([selectedEmployeeIds[0]]);
                        }
                      }}
                      style={[
                        styles.priorityChip,
                        active && styles.priorityChipActive,
                      ]}>
                      <AppText
                        variant="micro"
                        style={{
                          color: active ? colors.surface : colors.textPrimary,
                          fontWeight: active ? '600' : '400',
                        }}>
                        {opt.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>

              {targetType === 'INDIVIDUAL_EMPLOYEE' ? (
                <View style={{ marginTop: spacing.sm }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPickerOpen(true)}
                    style={styles.selectorBtn}>
                    <View style={styles.selectorLeft}>
                      <UserCheck
                        size={18}
                        color={colors.accentPrimary}
                        strokeWidth={1.75}
                      />
                      <View style={styles.selectorText}>
                        <AppText variant="bodyMedium">
                          {selectedEmployeesList[0]?.fullName ?? 'Select Employee'}
                        </AppText>
                        <AppText variant="micro" color="textSecondary">
                          {selectedEmployeesList[0]?.jobTitle ??
                            'Single active employee assignee'}
                        </AppText>
                      </View>
                    </View>
                    <ChevronDown
                      size={18}
                      color={colors.textSecondary}
                      strokeWidth={1.75}
                    />
                  </Pressable>
                </View>
              ) : null}

              {targetType === 'MULTIPLE_EMPLOYEES' ? (
                <View style={{ marginTop: spacing.sm }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPickerOpen(true)}
                    style={styles.selectorBtn}>
                    <View style={styles.selectorLeft}>
                      <UserCheck
                        size={18}
                        color={colors.accentPrimary}
                        strokeWidth={1.75}
                      />
                      <View style={styles.selectorText}>
                        <AppText variant="bodyMedium">
                          {selectedEmployeesList.length > 0
                            ? `${selectedEmployeesList.length} employees selected`
                            : 'Select Employees (minimum 2)'}
                        </AppText>
                        <AppText variant="micro" color="textSecondary">
                          {executionMode === 'COLLABORATIVE' && resolvedTaskLeadId
                            ? `Task Lead: ${selectedEmployeesList.find(e => e.id === resolvedTaskLeadId)?.fullName ?? 'Selected'}`
                            : 'Tap to add or remove assignees'}
                        </AppText>
                      </View>
                    </View>
                    <ChevronDown
                      size={18}
                      color={colors.textSecondary}
                      strokeWidth={1.75}
                    />
                  </Pressable>

                  {selectedEmployeesList.length > 0 ? (
                    <View style={[styles.presetsRow, { marginTop: spacing.xs }]}>
                      {selectedEmployeesList.map(emp => {
                        const isLead =
                          executionMode === 'COLLABORATIVE' &&
                          resolvedTaskLeadId === emp.id;
                        return (
                          <View
                            key={emp.id}
                            style={[
                              styles.priorityChip,
                              isLead && styles.priorityChipActive,
                              { flexDirection: 'row', alignItems: 'center', gap: 6 },
                            ]}>
                            {executionMode === 'COLLABORATIVE' ? (
                              <Pressable
                                onPress={() => setTeamLeadId(emp.id)}
                                accessibilityLabel={`Set ${emp.fullName} as Task Lead`}>
                                <Star
                                  size={13}
                                  color={isLead ? colors.surface : colors.accentPrimary}
                                  fill={isLead ? colors.surface : 'transparent'}
                                />
                              </Pressable>
                            ) : null}
                            <AppText
                              variant="micro"
                              style={{
                                color: isLead ? colors.surface : colors.textPrimary,
                              }}>
                              {emp.fullName}
                              {isLead ? ' (Task Lead)' : ''}
                            </AppText>
                            <Pressable
                              onPress={() => toggleEmployeeSelection(emp.id)}
                              accessibilityLabel={`Remove ${emp.fullName}`}>
                              <X
                                size={13}
                                color={isLead ? colors.surface : colors.textSecondary}
                              />
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {targetType === 'ENTIRE_TEAM' ? (
                <View style={{ marginTop: spacing.sm, gap: spacing.xs }}>
                  {activeTeams.length === 0 ? (
                    <View style={styles.errorBanner}>
                      <AppText variant="caption" color="error">
                        No active teams available. Create or activate a team first.
                      </AppText>
                    </View>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                        {activeTeams.map(team => {
                          const isSelectedTeam = effectiveTeamId === team.id;
                          return (
                            <Pressable
                              key={team.id}
                              onPress={() => {
                                setSelectedTeamId(team.id);
                                setError(null);
                              }}
                              style={[
                                styles.teamChip,
                                isSelectedTeam && styles.teamChipActive,
                              ]}>
                              <AppText
                                variant="caption"
                                style={{
                                  color: isSelectedTeam
                                    ? colors.surface
                                    : colors.textPrimary,
                                  fontWeight: isSelectedTeam ? '600' : '500',
                                }}>
                                {team.name}
                              </AppText>
                              <AppText
                                variant="micro"
                                style={{
                                  color: isSelectedTeam
                                    ? colors.surface
                                    : colors.textSecondary,
                                }}>
                                {team.activeMemberCount} members
                              </AppText>
                            </Pressable>
                          );
                        })}
                      </View>
                    </ScrollView>
                  )}

                  {selectedTeamDetail ? (
                    <View style={styles.snapshotBox}>
                      <AppText variant="bodyMedium">
                        {selectedTeamDetail.team.name} ·{' '}
                        {activeTeamMembers.length} eligible active members
                      </AppText>
                      <AppText variant="micro" color="textSecondary">
                        Team Lead:{' '}
                        {selectedTeamDetail.team.leadEmployee?.fullName ?? 'None'}
                      </AppText>

                      {activeTeamMembers.length === 0 ? (
                        <AppText variant="caption" color="error">
                          No active members belong to this team. Assignment is blocked until at least one active employee joins.
                        </AppText>
                      ) : (
                        <>
                          <View style={[styles.presetsRow, { marginBottom: 4 }]}>
                            {activeTeamMembers.map(member => {
                              const isTaskLead =
                                executionMode === 'COLLABORATIVE' &&
                                resolvedTaskLeadId === member.employeeId;
                              return (
                                <Pressable
                                  key={member.membershipId}
                                  disabled={executionMode !== 'COLLABORATIVE'}
                                  onPress={() => setTeamLeadId(member.employeeId)}
                                  style={[
                                    styles.snapshotMemberChip,
                                    isTaskLead && styles.snapshotMemberChipActive,
                                  ]}>
                                  <AppText
                                    variant="micro"
                                    style={{
                                      color: isTaskLead
                                        ? colors.surface
                                        : colors.textPrimary,
                                    }}>
                                    {member.employee.fullName}
                                    {isTaskLead ? ' · Task Lead' : ''}
                                  </AppText>
                                </Pressable>
                              );
                            })}
                          </View>
                          <AppText variant="micro" color="textSecondary">
                            Snapshot Confirmation: {activeTeamMembers.length} active
                            members will be frozen into an immutable assignment
                            snapshot. Future team membership changes will not alter
                            this assignment.
                          </AppText>
                        </>
                      )}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {targetType === 'MULTIPLE_EMPLOYEES' ||
              targetType === 'ENTIRE_TEAM' ? (
                <View style={{ marginTop: spacing.sm }}>
                  <AppText variant="caption" style={styles.label}>
                    Execution Mode
                  </AppText>
                  <View style={styles.priorityRow}>
                    {EXECUTION_MODES.map(mode => {
                      const active = executionMode === mode.key;
                      return (
                        <Pressable
                          key={mode.key}
                          onPress={() => {
                            setExecutionMode(mode.key);
                            setError(null);
                          }}
                          style={[
                            styles.priorityChip,
                            active && styles.priorityChipActive,
                          ]}>
                          <AppText
                            variant="micro"
                            style={{
                              color: active ? colors.surface : colors.textPrimary,
                              fontWeight: active ? '600' : '400',
                            }}>
                            {mode.label}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                  <AppText
                    variant="micro"
                    color="textSecondary"
                    style={{ marginTop: 4 }}>
                    {EXECUTION_MODES.find(m => m.key === executionMode)?.hint}
                  </AppText>
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={styles.field}>
            <AppText variant="caption" style={styles.label}>
              Priority
            </AppText>
            <View style={styles.priorityRow}>
              {PRIORITIES.map(p => {
                const active = priority === p;
                return (
                  <Pressable
                    key={p}
                    accessibilityRole="button"
                    onPress={() => setPriority(p)}
                    style={[
                      styles.priorityChip,
                      active && styles.priorityChipActive,
                    ]}>
                    <AppText
                      variant="micro"
                      style={{
                        color: active ? colors.surface : colors.textPrimary,
                      }}>
                      {p.charAt(0) + p.slice(1).toLowerCase()}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.field}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <AppText variant="caption" style={styles.label}>
                Start
              </AppText>
              {startDate ? (
                <Pressable onPress={() => setStartDate(null)}>
                  <AppText variant="micro" color="accentPrimary">
                    Clear
                  </AppText>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.dateRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNativePicker({ field: 'start', mode: 'date' })}
                style={[styles.selectorBtn, styles.halfField]}>
                <View style={styles.selectorLeft}>
                  <Calendar size={16} color={colors.accentPrimary} strokeWidth={1.75} />
                  <AppText variant="caption" numberOfLines={1}>
                    {startDate
                      ? startDate.toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : 'Select start date'}
                  </AppText>
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNativePicker({ field: 'start', mode: 'time' })}
                style={[styles.selectorBtn, styles.halfField]}>
                <View style={styles.selectorLeft}>
                  <Clock size={16} color={colors.accentPrimary} strokeWidth={1.75} />
                  <AppText variant="caption" numberOfLines={1}>
                    {startDate
                      ? startDate.toLocaleTimeString('en-US', {
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                      : 'Select start time'}
                  </AppText>
                </View>
              </Pressable>
            </View>
          </View>

          <View style={styles.field}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <AppText variant="caption" style={styles.label}>
                Deadline
              </AppText>
              {deadlineDate ? (
                <Pressable onPress={() => setDeadlineDate(null)}>
                  <AppText variant="micro" color="accentPrimary">
                    Clear
                  </AppText>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.dateRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNativePicker({ field: 'deadline', mode: 'date' })}
                style={[styles.selectorBtn, styles.halfField]}>
                <View style={styles.selectorLeft}>
                  <Calendar size={16} color={colors.accentPrimary} strokeWidth={1.75} />
                  <AppText variant="caption" numberOfLines={1}>
                    {deadlineDate
                      ? deadlineDate.toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : 'Select deadline date'}
                  </AppText>
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNativePicker({ field: 'deadline', mode: 'time' })}
                style={[styles.selectorBtn, styles.halfField]}>
                <View style={styles.selectorLeft}>
                  <Clock size={16} color={colors.accentPrimary} strokeWidth={1.75} />
                  <AppText variant="caption" numberOfLines={1}>
                    {deadlineDate
                      ? deadlineDate.toLocaleTimeString('en-US', {
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                      : 'Select deadline time'}
                  </AppText>
                </View>
              </Pressable>
            </View>
          </View>

          <View style={styles.field}>
            <LinkBuilder
              title="Reference Links (Optional)"
              links={links}
              onChange={setLinks}
              allowLocalhostHttpInDev={__DEV__}
            />
          </View>

          <AppInput
            label="Additional Instructions (Optional)"
            placeholder="Step-by-step guidance, acceptance criteria..."
            value={instructions}
            onChangeText={setInstructions}
            multiline
            containerStyle={styles.field}
          />

          {error ? (
            <View style={styles.errorBanner}>
              <AppText variant="caption" color="error">
                {error}
              </AppText>
            </View>
          ) : null}
        </ScrollView>

        <View
          style={[
            styles.stickyFooter,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}>
          <AppButton
            label={isEdit ? 'Save Changes' : 'Assign Task'}
            onPress={handleSubmit}
          />
        </View>
      </KeyboardAvoidingView>

      {nativePicker ? (
        <DateTimePicker
          value={
            (nativePicker.field === 'start' ? startDate : deadlineDate) ??
            new Date()
          }
          mode={nativePicker.mode}
          minimumDate={
            nativePicker.mode === 'date' ? getStartOfToday() : undefined
          }
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleNativePickerChange}
        />
      ) : null}

      <ErrorPopupModal
        visible={Boolean(error)}
        title="Cannot Assign Task"
        message={error ?? ''}
        onClose={() => setError(null)}
      />

      <Modal
        visible={pickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setPickerOpen(false)}>
          <Pressable style={[styles.sheet, shadows.sheet]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <AppText variant="h2" style={styles.sheetTitle}>
              {targetType === 'INDIVIDUAL_EMPLOYEE'
                ? 'Select Employee'
                : 'Select Assignees'}
            </AppText>
            <AppText variant="caption" color="textSecondary" style={{ marginBottom: spacing.sm }}>
              {targetType === 'INDIVIDUAL_EMPLOYEE'
                ? 'Tap an active employee to assign.'
                : executionMode === 'COLLABORATIVE'
                  ? 'Tap employees to select/remove. Tap the star to choose the Task Lead.'
                  : 'Tap employees to include in this individual batch.'}
            </AppText>
            <ScrollView style={styles.sheetList}>
              {activeEmployees.map(emp => {
                const isSelected = selectedEmployeeIds.includes(emp.id);
                const isLead =
                  executionMode === 'COLLABORATIVE' &&
                  resolvedTaskLeadId === emp.id;
                return (
                  <Pressable
                    key={emp.id}
                    onPress={() => {
                      if (targetType === 'INDIVIDUAL_EMPLOYEE') {
                        setSelectedEmployeeIds([emp.id]);
                        setPickerOpen(false);
                      } else {
                        toggleEmployeeSelection(emp.id);
                      }
                    }}
                    style={[styles.empRow, isSelected && styles.empRowSelected]}>
                    <Avatar name={emp.fullName} size={36} tone="sand" />
                    <View style={styles.empInfo}>
                      <AppText variant="bodyMedium">{emp.fullName}</AppText>
                      <AppText variant="caption" color="textSecondary">
                        {emp.jobTitle ?? 'Employee'}
                      </AppText>
                    </View>
                    {isSelected &&
                    targetType === 'MULTIPLE_EMPLOYEES' &&
                    executionMode === 'COLLABORATIVE' ? (
                      <Pressable
                        onPress={() => setTeamLeadId(emp.id)}
                        style={{ padding: 6 }}>
                        <Star
                          size={18}
                          color={colors.accentPrimary}
                          fill={isLead ? colors.accentPrimary : 'transparent'}
                        />
                      </Pressable>
                    ) : null}
                    {isSelected ? (
                      <UserCheck size={18} color={colors.accentPrimary} strokeWidth={2} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
            <AppButton
              label="Done"
              onPress={() => setPickerOpen(false)}
              style={{ marginTop: spacing.md }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  field: { marginBottom: spacing.md },
  label: { marginBottom: spacing.xs, fontWeight: '500' },
  selectorBtn: {
    minHeight: touchTarget.inputHeight,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectorLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  selectorText: { marginLeft: spacing.sm, flex: 1 },
  priorityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  priorityChip: {
    flex: 1,
    minWidth: 74,
    minHeight: 40,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priorityChipActive: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  dateRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  halfField: { flex: 1 },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  errorBanner: {
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.statusRejectedBg,
    borderWidth: 1,
    borderColor: colors.statusRejectedBorder,
  },
  stickyFooter: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    maxHeight: '70%',
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  sheetTitle: { marginBottom: spacing.md },
  sheetList: { maxHeight: 320 },
  empRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    marginBottom: spacing.xs,
  },
  empRowSelected: {
    backgroundColor: colors.accentSoft,
  },
  empInfo: { flex: 1, marginLeft: spacing.sm },
  teamChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 2,
  },
  teamChipActive: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  snapshotBox: {
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  snapshotMemberChip: {
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  snapshotMemberChipActive: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
});
