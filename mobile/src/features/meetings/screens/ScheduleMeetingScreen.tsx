import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  Clock,
  MessageSquarePlus,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  Avatar,
  ConfirmModal,
  ErrorPopupModal,
  LoadingState,
  SearchInput,
} from '../../../components';
import { getAdminTeamDetails } from '../../../services/teamsService';
import {
  useAdminEmployees,
  useAdminTeams,
  useCheckMeetingConflictsMutation,
  useCreateDraftMeetingMutation,
  useCreateMeetingMutation,
  useMeetingDetail,
  usePublishMeetingMutation,
  useUpdateMeetingMutation,
} from '../../../services/hooks';
import { MeetingConflictCheckResult } from '../../../types/domain';
import { colors, radius, shadows, spacing, touchTarget } from '../../../theme';
import { validateExternalUrl } from '../../../utils/urlValidator';
import {
  formatMeetingDate,
  formatMeetingDateTime,
  formatMeetingTime,
  formatMeetingTimeRange,
  toIstIso,
  toIstPickerDate,
} from '../utils/meetingDateTime';

function getStartOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function buildInitialDateTime(
  initialDateKey: string | undefined,
  hour: number,
  minute: number,
): Date {
  const istNow = toIstPickerDate(new Date().toISOString());
  const startOfToday = new Date(
    istNow.getFullYear(),
    istNow.getMonth(),
    istNow.getDate(),
    0,
    0,
    0,
    0,
  );
  if (initialDateKey && /^\d{4}-\d{2}-\d{2}$/.test(initialDateKey)) {
    const [y, m, d] = initialDateKey.split('-').map(Number);
    const candidate = new Date(y, m - 1, d, hour, minute, 0, 0);
    if (candidate.getTime() >= startOfToday.getTime()) {
      if (candidate.getTime() < istNow.getTime()) {
        const bumped = new Date(istNow.getTime() + 2 * 60 * 60 * 1000);
        bumped.setMinutes(0, 0, 0);
        return bumped;
      }
      return candidate;
    }
  }
  const d = new Date(
    istNow.getFullYear(),
    istNow.getMonth(),
    istNow.getDate(),
    hour,
    minute,
    0,
    0,
  );
  if (d.getTime() < istNow.getTime()) {
    d.setDate(d.getDate() + 1);
  }
  return d;
}

type PickerTarget =
  | 'date'
  | 'start'
  | 'end'
  | 'subOpenDate'
  | 'subOpenTime'
  | 'subCloseDate'
  | 'subCloseTime';

export const ScheduleMeetingScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();

  const editMeetingId: string | undefined = route.params?.meetingId;
  const initialDateKey: string | undefined = route.params?.initialDate;
  const isEdit = Boolean(editMeetingId);

  const { data: detailData, isLoading: loadingDetail } = useMeetingDetail(
    editMeetingId,
  );
  const { data: empData } = useAdminEmployees({ isActive: true, limit: 100 });
  const { data: teamsData } = useAdminTeams({ status: 'ACTIVE', limit: 100 });

  const checkConflictsMutation = useCheckMeetingConflictsMutation();
  const createMutation = useCreateMeetingMutation();
  const createDraftMutation = useCreateDraftMeetingMutation();
  const updateMutation = useUpdateMeetingMutation(editMeetingId ?? '');
  const publishMutation = usePublishMeetingMutation(editMeetingId ?? '');

  const isDraftEdit = isEdit && detailData?.meeting?.status === 'DRAFT';

  const [hydrated, setHydrated] = useState(false);
  const [clientRequestId] = useState(
    () => `mtg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [objective, setObjective] = useState('');
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [dateObj, setDateObj] = useState<Date>(() =>
    buildInitialDateTime(initialDateKey, 10, 0),
  );
  const [startTimeObj, setStartTimeObj] = useState<Date>(() =>
    buildInitialDateTime(initialDateKey, 10, 0),
  );
  const [endTimeObj, setEndTimeObj] = useState<Date>(() =>
    buildInitialDateTime(initialDateKey, 11, 0),
  );

  // Section D: Agenda Submission Settings
  const [openForDiscussion, setOpenForDiscussion] = useState(false);
  const [subOpenDateObj, setSubOpenDateObj] = useState<Date>(() =>
    toIstPickerDate(new Date().toISOString()),
  );
  const [subOpenTimeObj, setSubOpenTimeObj] = useState<Date>(() =>
    toIstPickerDate(new Date().toISOString()),
  );
  const [subCloseDateObj, setSubCloseDateObj] = useState<Date>(() => {
    const start = buildInitialDateTime(initialDateKey, 10, 0);
    return new Date(start.getTime() - 60 * 60 * 1000);
  });
  const [subCloseTimeObj, setSubCloseTimeObj] = useState<Date>(() => {
    const start = buildInitialDateTime(initialDateKey, 10, 0);
    return new Date(start.getTime() - 60 * 60 * 1000);
  });

  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [location, setLocation] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [pickerState, setPickerState] = useState<{
    mode: PickerTarget | null;
  }>({ mode: null });
  const [employeeModalOpen, setEmployeeModalOpen] = useState(false);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [teamLoadingId, setTeamLoadingId] = useState<string | null>(null);
  const [conflictModalResult, setConflictModalResult] =
    useState<MeetingConflictCheckResult | null>(null);
  const [publishConfirmVisible, setPublishConfirmVisible] = useState(false);

  useEffect(() => {
    if (!isEdit || hydrated || !detailData?.meeting) return;
    const m = detailData.meeting;
    const s = toIstPickerDate(m.startAt);
    const e = toIstPickerDate(m.endAt);
    setTitle(m.title);
    setDescription(m.description ?? '');
    setObjective(m.objective ?? '');
    setDepartmentId(m.departmentId ?? null);
    setDateObj(s);
    setStartTimeObj(s);
    setEndTimeObj(e);
    setSelectedEmployeeIds(m.participants.map(p => p.employeeId));
    setLocation(m.location ?? '');
    setExternalUrl(m.externalUrl ?? '');
    if (m.submissionClosesAt) {
      setOpenForDiscussion(true);
      const opens = m.submissionOpensAt
        ? toIstPickerDate(m.submissionOpensAt)
        : new Date();
      const closes = toIstPickerDate(m.submissionClosesAt);
      setSubOpenDateObj(opens);
      setSubOpenTimeObj(opens);
      setSubCloseDateObj(closes);
      setSubCloseTimeObj(closes);
    }
    setHydrated(true);
  }, [isEdit, hydrated, detailData]);

  const employees = useMemo(() => empData?.employees ?? [], [empData]);
  const teams = useMemo(() => teamsData?.teams ?? [], [teamsData]);

  const selectedDepartmentName = useMemo(() => {
    if (!departmentId) return null;
    return (
      teams.find(t => t.id === departmentId)?.name ??
      detailData?.meeting?.department?.name ??
      'Selected Department'
    );
  }, [departmentId, teams, detailData?.meeting?.department?.name]);

  const filteredEmployees = useMemo(() => {
    if (!empSearch.trim()) return employees;
    const q = empSearch.trim().toLowerCase();
    return employees.filter(
      e =>
        e.fullName.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        (e.jobTitle ?? '').toLowerCase().includes(q),
    );
  }, [employees, empSearch]);

  const selectedEmployeesList = useMemo(() => {
    const map = new Map<
      string,
      { id: string; fullName: string; email: string; jobTitle: string | null }
    >(
      employees.map(e => [
        e.id,
        {
          id: e.id,
          fullName: e.fullName,
          email: e.email,
          jobTitle: e.jobTitle ?? null,
        },
      ]),
    );
    if (detailData?.meeting) {
      for (const p of detailData.meeting.participants) {
        if (!map.has(p.employeeId)) {
          map.set(p.employeeId, {
            id: p.employee.id,
            fullName: p.employee.fullName,
            email: p.employee.email ?? '',
            jobTitle: p.employee.jobTitle ?? null,
          });
        }
      }
    }
    return selectedEmployeeIds
      .map(id => map.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [employees, selectedEmployeeIds, detailData]);

  const combinedStartEnd = useMemo(() => {
    const y = dateObj.getFullYear();
    const m = dateObj.getMonth();
    const d = dateObj.getDate();

    const start = new Date(
      y,
      m,
      d,
      startTimeObj.getHours(),
      startTimeObj.getMinutes(),
      0,
      0,
    );
    const end = new Date(
      y,
      m,
      d,
      endTimeObj.getHours(),
      endTimeObj.getMinutes(),
      0,
      0,
    );

    return { start, end };
  }, [dateObj, startTimeObj, endTimeObj]);

  const combinedSubmissionWindow = useMemo(() => {
    if (!openForDiscussion) return null;
    const opens = new Date(
      subOpenDateObj.getFullYear(),
      subOpenDateObj.getMonth(),
      subOpenDateObj.getDate(),
      subOpenTimeObj.getHours(),
      subOpenTimeObj.getMinutes(),
      0,
      0,
    );
    const closes = new Date(
      subCloseDateObj.getFullYear(),
      subCloseDateObj.getMonth(),
      subCloseDateObj.getDate(),
      subCloseTimeObj.getHours(),
      subCloseTimeObj.getMinutes(),
      0,
      0,
    );
    return { opens, closes };
  }, [
    openForDiscussion,
    subOpenDateObj,
    subOpenTimeObj,
    subCloseDateObj,
    subCloseTimeObj,
  ]);

  const handleToggleDiscussion = (enabled: boolean) => {
    setOpenForDiscussion(enabled);
    if (enabled) {
      const istNow = toIstPickerDate(new Date().toISOString());
      const defaultClose = new Date(
        Math.max(
          istNow.getTime() + 30 * 60_000,
          combinedStartEnd.start.getTime() - 60 * 60_000,
        ),
      );
      setSubOpenDateObj(istNow);
      setSubOpenTimeObj(istNow);
      setSubCloseDateObj(defaultClose);
      setSubCloseTimeObj(defaultClose);
    }
  };

  const toggleEmployee = (employeeId: string) => {
    setError(null);
    setSelectedEmployeeIds(prev =>
      prev.includes(employeeId)
        ? prev.filter(id => id !== employeeId)
        : [...prev, employeeId],
    );
  };

  const handleSelectTeamMembers = async (teamId: string) => {
    setTeamLoadingId(teamId);
    setError(null);
    try {
      const detail = await getAdminTeamDetails(teamId);
      const activeIds = (detail.members ?? [])
        .filter(m => m.employee.isActive)
        .map(m => m.employeeId);
      if (activeIds.length === 0) {
        setError(`Team "${detail.team.name}" has no active employees to add.`);
        setTeamModalOpen(false);
        return;
      }
      setSelectedEmployeeIds(prev =>
        Array.from(new Set([...prev, ...activeIds])),
      );
      setTeamModalOpen(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to resolve team members.',
      );
    } finally {
      setTeamLoadingId(null);
    }
  };

  const onPickerChange = (event: DateTimePickerEvent, selected?: Date) => {
    const currentMode = pickerState.mode;
    if (Platform.OS === 'android') {
      setPickerState({ mode: null });
      if (event.type !== 'set' || !selected) return;
    } else if (!selected) {
      return;
    }

    if (currentMode === 'date') setDateObj(selected);
    if (currentMode === 'start') setStartTimeObj(selected);
    if (currentMode === 'end') setEndTimeObj(selected);
    if (currentMode === 'subOpenDate') setSubOpenDateObj(selected);
    if (currentMode === 'subOpenTime') setSubOpenTimeObj(selected);
    if (currentMode === 'subCloseDate') setSubCloseDateObj(selected);
    if (currentMode === 'subCloseTime') setSubCloseTimeObj(selected);
  };

  const validateBeforeSave = (asDraft: boolean): string | null => {
    if (title.trim().length < 2) {
      return 'Meeting title must be at least 2 characters.';
    }
    if (!asDraft && combinedStartEnd.start.getTime() < Date.now()) {
      return 'Meeting date and start time cannot be in the past.';
    }
    if (combinedStartEnd.end.getTime() <= combinedStartEnd.start.getTime()) {
      return 'End time must be strictly after start time.';
    }
    if (!asDraft && selectedEmployeeIds.length === 0) {
      return 'Select at least one employee participant.';
    }
    if (externalUrl.trim().length > 0) {
      const urlCheck = validateExternalUrl(externalUrl.trim(), {
        allowLocalhostHttpInDev: __DEV__,
      });
      if (!urlCheck.isValid) {
        return urlCheck.error ?? 'External meeting URL must be a valid HTTPS link.';
      }
    }
    if (openForDiscussion && combinedSubmissionWindow) {
      if (
        combinedSubmissionWindow.closes.getTime() <=
        combinedSubmissionWindow.opens.getTime()
      ) {
        return 'Submission closing time must be after opening time.';
      }
      if (
        combinedSubmissionWindow.closes.getTime() >
        combinedStartEnd.start.getTime()
      ) {
        return 'Submission closing deadline cannot be after the meeting start time.';
      }
      if (!asDraft && combinedSubmissionWindow.closes.getTime() <= Date.now()) {
        return 'Submission closing deadline must be in the future.';
      }
    }
    return null;
  };

  const buildPayload = () => ({
    title: title.trim(),
    description: description.trim() ? description.trim() : null,
    objective: objective.trim() ? objective.trim() : null,
    departmentId,
    startAt: toIstIso(combinedStartEnd.start),
    endAt: toIstIso(combinedStartEnd.end),
    submissionOpensAt:
      openForDiscussion && combinedSubmissionWindow
        ? toIstIso(combinedSubmissionWindow.opens)
        : null,
    submissionClosesAt:
      openForDiscussion && combinedSubmissionWindow
        ? toIstIso(combinedSubmissionWindow.closes)
        : null,
    location: location.trim() ? location.trim() : null,
    externalUrl: externalUrl.trim() ? externalUrl.trim() : null,
    participantIds: selectedEmployeeIds,
  });

  const handleSaveAsDraft = async () => {
    setError(null);
    const validationErr = validateBeforeSave(true);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    try {
      const payload = buildPayload();
      if (isDraftEdit && editMeetingId) {
        await updateMutation.mutateAsync(payload);
      } else {
        await createDraftMutation.mutateAsync({ ...payload, clientRequestId });
      }
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save draft.');
    }
  };

  const performSave = async (shouldPublishDraft = false) => {
    const payload = buildPayload();
    try {
      setConflictModalResult(null);
      setPublishConfirmVisible(false);
      if (isEdit && editMeetingId) {
        await updateMutation.mutateAsync(payload);
        if (shouldPublishDraft || isDraftEdit) {
          await publishMutation.mutateAsync(editMeetingId);
        }
      } else {
        await createMutation.mutateAsync({ ...payload, clientRequestId });
      }
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save meeting.');
    }
  };

  const runConflictCheckAndSave = async () => {
    setPublishConfirmVisible(false);
    try {
      const conflictRes = await checkConflictsMutation.mutateAsync({
        startAt: toIstIso(combinedStartEnd.start),
        endAt: toIstIso(combinedStartEnd.end),
        participantIds: selectedEmployeeIds,
        ...(isEdit && editMeetingId ? { excludeMeetingId: editMeetingId } : {}),
      });

      if (conflictRes.hasConflicts) {
        setConflictModalResult(conflictRes);
        return;
      }

      await performSave(isDraftEdit);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to check schedule conflicts.',
      );
    }
  };

  const handlePressSubmit = async () => {
    setError(null);
    const validationErr = validateBeforeSave(false);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    if (openForDiscussion || isDraftEdit) {
      setPublishConfirmVisible(true);
      return;
    }

    await runConflictCheckAndSave();
  };

  const isBusy =
    checkConflictsMutation.isPending ||
    createMutation.isPending ||
    createDraftMutation.isPending ||
    updateMutation.isPending ||
    publishMutation.isPending;

  if (isEdit && loadingDetail) {
    return (
      <View style={styles.container}>
        <AppHeader title="Edit Meeting" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  const currentPickerValue =
    pickerState.mode === 'date'
      ? dateObj
      : pickerState.mode === 'start'
      ? startTimeObj
      : pickerState.mode === 'end'
      ? endTimeObj
      : pickerState.mode === 'subOpenDate'
      ? subOpenDateObj
      : pickerState.mode === 'subOpenTime'
      ? subOpenTimeObj
      : pickerState.mode === 'subCloseDate'
      ? subCloseDateObj
      : subCloseTimeObj;

  const isDatePickerMode =
    pickerState.mode === 'date' ||
    pickerState.mode === 'subOpenDate' ||
    pickerState.mode === 'subCloseDate';

  return (
    <View style={styles.container}>
      <AppHeader
        title={isDraftEdit ? 'Edit Draft Meeting' : isEdit ? 'Edit Meeting' : 'Schedule Meeting'}
        subtitle="Admin meeting scheduler"
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: insets.bottom + spacing.xxxl },
          ]}
          keyboardShouldPersistTaps="handled">
          {/* Section A: Meeting Information */}
          <AppText variant="title" style={styles.sectionHeading}>
            1. Meeting Information
          </AppText>

          <AppInput
            label="Meeting Title / Topic"
            placeholder="e.g., Weekly Architecture Sync"
            value={title}
            onChangeText={v => {
              setTitle(v);
              setError(null);
            }}
            containerStyle={styles.field}
          />

          <AppInput
            label="Meeting Objective (Optional)"
            placeholder="Primary goal or outcome expected from this meeting"
            value={objective}
            onChangeText={setObjective}
            multiline
            containerStyle={styles.field}
          />

          <AppInput
            label="Description / Agenda Notes (Optional)"
            placeholder="Key discussion points or preparation notes..."
            value={description}
            onChangeText={setDescription}
            multiline
            containerStyle={styles.field}
          />

          <View style={styles.field}>
            <AppText variant="caption" style={styles.label}>
              Department / Team Scope (Optional)
            </AppText>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDeptModalOpen(true)}
              style={styles.selectorRow}>
              <Building2 size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              <View style={styles.selectorBody}>
                <AppText variant="bodyMedium">
                  {selectedDepartmentName || 'All / Organization-wide'}
                </AppText>
                <AppText variant="micro" color="textSecondary">
                  Tap to associate with a department or team
                </AppText>
              </View>
            </Pressable>
          </View>

          <AppInput
            label="Physical Location (Optional)"
            placeholder="e.g., CAD Conference Room B"
            value={location}
            onChangeText={setLocation}
            containerStyle={styles.field}
          />

          <AppInput
            label="Meeting Link (Optional HTTPS URL)"
            placeholder="https://meet.example.com/room"
            value={externalUrl}
            onChangeText={setExternalUrl}
            autoCapitalize="none"
            keyboardType="url"
            containerStyle={styles.field}
          />

          {/* Section B: Participants */}
          <AppText variant="title" style={styles.sectionHeading}>
            2. Participants
          </AppText>
          <View style={styles.field}>
            <View style={styles.participantHeader}>
              <AppText variant="caption" style={styles.label}>
                Participants ({selectedEmployeeIds.length} selected)
              </AppText>
              <View style={styles.participantBtns}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setTeamModalOpen(true)}
                  style={styles.smallActionBtn}>
                  <AppText variant="micro" color="accentPrimary" style={styles.smallActionText}>
                    + From Team
                  </AppText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setEmployeeModalOpen(true)}
                  style={styles.smallActionBtn}>
                  <AppText variant="micro" color="accentPrimary" style={styles.smallActionText}>
                    + Employees
                  </AppText>
                </Pressable>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => setEmployeeModalOpen(true)}
              style={styles.selectorRow}>
              <Users size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              <View style={styles.selectorBody}>
                <AppText variant="bodyMedium">
                  {selectedEmployeeIds.length > 0
                    ? `${selectedEmployeeIds.length} employee${
                        selectedEmployeeIds.length === 1 ? '' : 's'
                      } invited`
                    : 'Select Employee Participants'}
                </AppText>
                <AppText variant="micro" color="textSecondary">
                  Tap to search and manage invited employees
                </AppText>
              </View>
            </Pressable>

            {selectedEmployeesList.length > 0 ? (
              <View style={styles.chipWrap}>
                {selectedEmployeesList.map(emp => (
                  <View key={emp.id} style={styles.empChip}>
                    <AppText variant="micro" style={styles.empChipText}>
                      {emp.fullName}
                    </AppText>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${emp.fullName}`}
                      onPress={() => toggleEmployee(emp.id)}
                      hitSlop={6}>
                      <X size={13} color={colors.textSecondary} strokeWidth={2} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {/* Section C: Meeting Schedule */}
          <AppText variant="title" style={styles.sectionHeading}>
            3. Meeting Schedule
          </AppText>
          <View style={styles.field}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Select meeting date"
              onPress={() => setPickerState({ mode: 'date' })}
              style={styles.selectorRow}>
              <Calendar size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              <View style={styles.selectorBody}>
                <AppText variant="micro" color="textSecondary">
                  Meeting Date
                </AppText>
                <AppText variant="bodyMedium">
                  {formatMeetingDate(toIstIso(combinedStartEnd.start))}
                </AppText>
              </View>
            </Pressable>

            <View style={styles.timeGrid}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select start time"
                onPress={() => setPickerState({ mode: 'start' })}
                style={[styles.selectorRow, styles.timeCell]}>
                <Clock size={17} color={colors.accentPrimary} strokeWidth={1.75} />
                <View style={styles.selectorBody}>
                  <AppText variant="micro" color="textSecondary">
                    Start Time
                  </AppText>
                  <AppText variant="bodyMedium">
                    {formatMeetingTime(toIstIso(combinedStartEnd.start))}
                  </AppText>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select end time"
                onPress={() => setPickerState({ mode: 'end' })}
                style={[styles.selectorRow, styles.timeCell]}>
                <Clock size={17} color={colors.accentSage} strokeWidth={1.75} />
                <View style={styles.selectorBody}>
                  <AppText variant="micro" color="textSecondary">
                    End Time
                  </AppText>
                  <AppText variant="bodyMedium">
                    {formatMeetingTime(toIstIso(combinedStartEnd.end))}
                  </AppText>
                </View>
              </Pressable>
            </View>
          </View>

          {/* Section D: Agenda Submission Settings */}
          <AppText variant="title" style={styles.sectionHeading}>
            4. Agenda Submission Settings
          </AppText>
          <AppCard variant="surface" style={styles.submissionCard}>
            <View style={styles.switchRow}>
              <View style={styles.switchTextCol}>
                <View style={styles.switchTitleRow}>
                  <MessageSquarePlus
                    size={16}
                    color={colors.accentPrimary}
                    strokeWidth={1.8}
                  />
                  <AppText variant="bodyMedium">Open for Discussion</AppText>
                </View>
                <AppText variant="micro" color="textSecondary">
                  Employees will be able to submit their agenda items, suggestions
                  and discussion points during this period.
                </AppText>
              </View>
              <Switch
                accessibilityLabel="Open for Discussion"
                value={openForDiscussion}
                onValueChange={handleToggleDiscussion}
                trackColor={{ false: colors.border, true: colors.accentPrimary }}
                thumbColor={colors.surface}
              />
            </View>

            {openForDiscussion ? (
              <View style={styles.windowStack}>
                <AppText variant="micro" color="textSecondary" style={styles.windowLabel}>
                  Submission Opens
                </AppText>
                <View style={styles.timeGrid}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPickerState({ mode: 'subOpenDate' })}
                    style={[styles.selectorRow, styles.timeCell]}>
                    <Calendar size={15} color={colors.accentPrimary} />
                    <AppText variant="caption">
                      {formatMeetingDate(toIstIso(subOpenDateObj))}
                    </AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPickerState({ mode: 'subOpenTime' })}
                    style={[styles.selectorRow, styles.timeCell]}>
                    <Clock size={15} color={colors.accentPrimary} />
                    <AppText variant="caption">
                      {formatMeetingTime(toIstIso(subOpenTimeObj))}
                    </AppText>
                  </Pressable>
                </View>

                <AppText variant="micro" color="accentPrimary" style={styles.windowLabel}>
                  Submission Deadline (Closes)
                </AppText>
                <View style={styles.timeGrid}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPickerState({ mode: 'subCloseDate' })}
                    style={[styles.selectorRow, styles.timeCell]}>
                    <Calendar size={15} color={colors.accentPrimary} />
                    <AppText variant="caption">
                      {formatMeetingDate(toIstIso(subCloseDateObj))}
                    </AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPickerState({ mode: 'subCloseTime' })}
                    style={[styles.selectorRow, styles.timeCell]}>
                    <Clock size={15} color={colors.accentPrimary} />
                    <AppText variant="caption">
                      {formatMeetingTime(toIstIso(subCloseTimeObj))}
                    </AppText>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </AppCard>

          {pickerState.mode !== null ? (
            <View style={styles.pickerWrap}>
              <DateTimePicker
                value={currentPickerValue}
                mode={isDatePickerMode ? 'date' : 'time'}
                minimumDate={isDatePickerMode ? getStartOfToday() : undefined}
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={onPickerChange}
              />
              {Platform.OS === 'ios' ? (
                <AppButton
                  label="Done"
                  onPress={() => setPickerState({ mode: null })}
                />
              ) : null}
            </View>
          ) : null}

          {/* Section E: Review Before Publishing */}
          <AppText variant="title" style={styles.sectionHeading}>
            5. Review Before Publishing
          </AppText>
          <AppCard variant="sand" style={styles.reviewSummaryCard}>
            <AppText variant="bodyMedium">
              {title.trim() || 'Untitled Meeting'}
            </AppText>
            {objective.trim() ? (
              <AppText variant="micro" color="textSecondary">
                Objective: {objective.trim()}
              </AppText>
            ) : null}
            <AppText variant="caption" color="textPrimary">
              Schedule: {formatMeetingDate(toIstIso(combinedStartEnd.start))} ·{' '}
              {formatMeetingTimeRange(
                toIstIso(combinedStartEnd.start),
                toIstIso(combinedStartEnd.end),
              )}{' '}
              (IST)
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Participants: {selectedEmployeeIds.length} invited
              {selectedDepartmentName ? ` · Dept: ${selectedDepartmentName}` : ''}
            </AppText>
            <AppText variant="caption" color={openForDiscussion ? 'success' : 'textSecondary'}>
              Agenda Window:{' '}
              {openForDiscussion && combinedSubmissionWindow
                ? `${formatMeetingDateTime(toIstIso(combinedSubmissionWindow.opens))} → ${formatMeetingDateTime(toIstIso(combinedSubmissionWindow.closes))}`
                : 'Not enabled'}
            </AppText>
            <AppText variant="micro" color="neutral">
              Publishing sends in-app notifications and email invitations to all
              invited participants. Saving as Draft keeps the meeting hidden from
              employees until published.
            </AppText>
          </AppCard>

          <View style={styles.submitRow}>
            {!isEdit || isDraftEdit ? (
              <AppButton
                label="Save as Draft"
                variant="secondary"
                loading={createDraftMutation.isPending}
                disabled={isBusy}
                onPress={handleSaveAsDraft}
                style={styles.halfBtn}
              />
            ) : null}

            <AppButton
              label={
                isDraftEdit
                  ? 'Publish Meeting'
                  : isEdit
                  ? 'Save Meeting Changes'
                  : 'Schedule Meeting'
              }
              loading={isBusy && !createDraftMutation.isPending}
              disabled={isBusy}
              onPress={handlePressSubmit}
              style={!isEdit || isDraftEdit ? styles.halfBtn : styles.fullBtn}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Searchable Multi-Select Employees Modal */}
      <Modal
        visible={employeeModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setEmployeeModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheet, shadows.sheet]}>
            <View style={styles.sheetHeader}>
              <AppText variant="h2">Select Participants</AppText>
              <Pressable onPress={() => setEmployeeModalOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textPrimary} />
              </Pressable>
            </View>

            <SearchInput
              value={empSearch}
              onChangeText={setEmpSearch}
              placeholder="Search employees by name or title"
            />

            <ScrollView style={styles.modalList}>
              {filteredEmployees.map(emp => {
                const selected = selectedEmployeeIds.includes(emp.id);
                return (
                  <Pressable
                    key={emp.id}
                    accessibilityRole="button"
                    onPress={() => toggleEmployee(emp.id)}
                    style={[styles.modalRow, selected && styles.modalRowSelected]}>
                    <Avatar name={emp.fullName} size={34} />
                    <View style={styles.modalRowText}>
                      <AppText variant="bodyMedium">{emp.fullName}</AppText>
                      <AppText variant="micro" color="textSecondary">
                        {emp.jobTitle || emp.email}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.checkBox,
                        selected && styles.checkBoxSelected,
                      ]}>
                      {selected ? (
                        <Check size={14} color={colors.surface} strokeWidth={2.5} />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>

            <AppButton
              label={`Done (${selectedEmployeeIds.length} selected)`}
              onPress={() => setEmployeeModalOpen(false)}
            />
          </View>
        </View>
      </Modal>

      {/* Team Convenience Selector Modal */}
      <Modal
        visible={teamModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setTeamModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheet, shadows.sheet]}>
            <View style={styles.sheetHeader}>
              <AppText variant="h2">Add Members from Team</AppText>
              <Pressable onPress={() => setTeamModalOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textPrimary} />
              </Pressable>
            </View>
            <AppText variant="caption" color="textSecondary" style={styles.teamHint}>
              Resolves all active team members at save time. Future team changes do not auto-modify this meeting.
            </AppText>

            <ScrollView style={styles.modalList}>
              {teams.map(team => (
                <Pressable
                  key={team.id}
                  accessibilityRole="button"
                  disabled={teamLoadingId !== null}
                  onPress={() => handleSelectTeamMembers(team.id)}
                  style={styles.modalRow}>
                  <Users size={18} color={colors.accentPrimary} strokeWidth={1.75} />
                  <View style={styles.modalRowText}>
                    <AppText variant="bodyMedium">{team.name}</AppText>
                    <AppText variant="micro" color="textSecondary">
                      {team.activeMemberCount} active members
                      {team.leadEmployee ? ` • Lead: ${team.leadEmployee.fullName}` : ''}
                    </AppText>
                  </View>
                  <AppText variant="micro" color="accentPrimary">
                    {teamLoadingId === team.id ? 'Adding...' : 'Add All'}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Department / Team Scope Modal */}
      <Modal
        visible={deptModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setDeptModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheet, shadows.sheet]}>
            <View style={styles.sheetHeader}>
              <AppText variant="h2">Select Department / Team</AppText>
              <Pressable onPress={() => setDeptModalOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textPrimary} />
              </Pressable>
            </View>

            <ScrollView style={styles.modalList}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setDepartmentId(null);
                  setDeptModalOpen(false);
                }}
                style={styles.modalRow}>
                <AppText variant="bodyMedium">All / Organization-wide</AppText>
              </Pressable>
              {teams.map(team => (
                <Pressable
                  key={team.id}
                  accessibilityRole="button"
                  onPress={() => {
                    setDepartmentId(team.id);
                    setDeptModalOpen(false);
                  }}
                  style={[
                    styles.modalRow,
                    departmentId === team.id && styles.modalRowSelected,
                  ]}>
                  <Building2 size={16} color={colors.accentPrimary} />
                  <AppText variant="bodyMedium" style={styles.flex}>
                    {team.name}
                  </AppText>
                  {departmentId === team.id ? (
                    <Check size={16} color={colors.accentPrimary} />
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ConfirmModal
        visible={publishConfirmVisible}
        title="Confirm Meeting Publication"
        message={`Publishing "${title.trim()}" will immediately send in-app notifications and email invitations to all ${selectedEmployeeIds.length} selected participant(s).`}
        confirmLabel="Publish Now"
        onConfirm={runConflictCheckAndSave}
        onCancel={() => setPublishConfirmVisible(false)}
      />

      <ErrorPopupModal
        visible={Boolean(error)}
        title="Unable to Schedule Meeting"
        message={error ?? ''}
        onClose={() => setError(null)}
      />

      <Modal
        visible={Boolean(conflictModalResult)}
        animationType="fade"
        transparent
        onRequestClose={() => setConflictModalResult(null)}>
        <View style={styles.centerBackdrop}>
          <View style={[styles.conflictCard, shadows.sheet]}>
            <View style={styles.conflictHeader}>
              <AlertTriangle size={20} color={colors.warning} strokeWidth={2} />
              <AppText variant="title" style={styles.conflictTitle}>
                Schedule Overlap Detected
              </AppText>
            </View>
            <AppText variant="caption" color="textSecondary">
              The following invited employees already have an overlapping scheduled meeting:
            </AppText>

            <ScrollView style={styles.conflictList}>
              {(conflictModalResult?.conflictingEmployees ?? []).map(emp => (
                <View key={emp.employeeId} style={styles.conflictEmpBlock}>
                  <AppText variant="bodyMedium">{emp.fullName}</AppText>
                  {emp.conflicts.map(c => (
                    <AppText key={c.meetingId} variant="micro" color="textSecondary">
                      • {c.title} ({formatMeetingTimeRange(c.startAt, c.endAt, c.timeZone)})
                    </AppText>
                  ))}
                </View>
              ))}
            </ScrollView>

            <View style={styles.conflictActions}>
              <AppButton
                label="Adjust Time"
                variant="secondary"
                onPress={() => setConflictModalResult(null)}
                style={styles.conflictBtn}
              />
              <AppButton
                label={isEdit && !isDraftEdit ? 'Save Anyway' : 'Schedule Anyway'}
                loading={createMutation.isPending || updateMutation.isPending || publishMutation.isPending}
                onPress={() => performSave(isDraftEdit)}
                style={styles.conflictBtn}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.md },
  sectionHeading: {
    color: colors.textPrimary,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  field: { marginBottom: spacing.md },
  label: { color: colors.textSecondary, marginBottom: spacing.xs, fontWeight: '600' },
  selectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: touchTarget.minHeight,
  },
  selectorBody: { flex: 1 },
  timeGrid: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  timeCell: { flex: 1 },
  submissionCard: { marginBottom: spacing.md, gap: spacing.sm },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  switchTextCol: { flex: 1, gap: 4 },
  switchTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  windowStack: {
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 6,
  },
  windowLabel: { fontWeight: '600', marginTop: 4 },
  pickerWrap: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  participantHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  participantBtns: { flexDirection: 'row', gap: spacing.sm },
  smallActionBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  smallActionText: { fontWeight: '600' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  empChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  empChipText: { color: colors.textPrimary },
  reviewSummaryCard: { marginBottom: spacing.md, gap: 6 },
  submitRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  halfBtn: { flex: 1 },
  fullBtn: { flex: 1 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(41, 42, 38, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    maxHeight: '82%',
    gap: spacing.sm,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  teamHint: { marginBottom: spacing.xs },
  modalList: { maxHeight: 380 },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalRowSelected: { backgroundColor: '#FAF4EE' },
  modalRowText: { flex: 1 },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxSelected: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  centerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(41, 42, 38, 0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  conflictCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    maxHeight: '78%',
  },
  conflictHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  conflictTitle: { color: colors.textPrimary, flex: 1 },
  conflictList: { maxHeight: 240 },
  conflictEmpBlock: {
    backgroundColor: colors.bgPrimary,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.xs,
    gap: 3,
  },
  conflictActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  conflictBtn: { flex: 1 },
});
