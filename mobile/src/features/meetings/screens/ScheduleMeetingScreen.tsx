import React, { useEffect, useMemo, useState } from 'react';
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
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Link2,
  MapPin,
  Users,
  X,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppHeader,
  AppInput,
  AppText,
  Avatar,
  ErrorPopupModal,
  LoadingState,
  SearchInput,
} from '../../../components';
import { getAdminTeamDetails } from '../../../services/teamsService';
import {
  useAdminEmployees,
  useAdminTeams,
  useCheckMeetingConflictsMutation,
  useCreateMeetingMutation,
  useMeetingDetail,
  useUpdateMeetingMutation,
} from '../../../services/hooks';
import { MeetingConflictCheckResult } from '../../../types/domain';
import { colors, radius, shadows, spacing, touchTarget } from '../../../theme';
import { validateExternalUrl } from '../../../utils/urlValidator';
import {
  formatMeetingDate,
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
  const startOfToday = getStartOfToday();
  if (initialDateKey && /^\d{4}-\d{2}-\d{2}$/.test(initialDateKey)) {
    const [y, m, d] = initialDateKey.split('-').map(Number);
    const candidate = new Date(y, m - 1, d, hour, minute, 0, 0);
    if (candidate.getTime() >= startOfToday.getTime()) {
      if (candidate.getTime() < Date.now()) {
        const bumped = new Date(Date.now() + 60 * 60 * 1000);
        bumped.setMinutes(0, 0, 0);
        return bumped;
      }
      return candidate;
    }
  }
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  if (d.getTime() < Date.now()) {
    d.setDate(d.getDate() + 1);
  }
  return d;
}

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
  const updateMutation = useUpdateMeetingMutation(editMeetingId ?? '');

  const [hydrated, setHydrated] = useState(false);
  const [clientRequestId] = useState(
    () => `mtg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dateObj, setDateObj] = useState<Date>(() =>
    buildInitialDateTime(initialDateKey, 10, 0),
  );
  const [startTimeObj, setStartTimeObj] = useState<Date>(() =>
    buildInitialDateTime(initialDateKey, 10, 0),
  );
  const [endTimeObj, setEndTimeObj] = useState<Date>(() =>
    buildInitialDateTime(initialDateKey, 11, 0),
  );
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [location, setLocation] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [pickerState, setPickerState] = useState<{
    mode: 'date' | 'start' | 'end' | null;
  }>({ mode: null });
  const [employeeModalOpen, setEmployeeModalOpen] = useState(false);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [teamLoadingId, setTeamLoadingId] = useState<string | null>(null);
  const [conflictModalResult, setConflictModalResult] =
    useState<MeetingConflictCheckResult | null>(null);

  useEffect(() => {
    if (!isEdit || hydrated || !detailData?.meeting) return;
    const m = detailData.meeting;
    const s = toIstPickerDate(m.startAt);
    const e = toIstPickerDate(m.endAt);
    setTitle(m.title);
    setDescription(m.description ?? '');
    setDateObj(s);
    setStartTimeObj(s);
    setEndTimeObj(e);
    setSelectedEmployeeIds(m.participants.map(p => p.employeeId));
    setLocation(m.location ?? '');
    setExternalUrl(m.externalUrl ?? '');
    setHydrated(true);
  }, [isEdit, hydrated, detailData]);

  const employees = useMemo(() => empData?.employees ?? [], [empData]);
  const teams = useMemo(() => teamsData?.teams ?? [], [teamsData]);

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
            email: p.employee.email,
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
    if (Platform.OS === 'android') {
      const currentMode = pickerState.mode;
      setPickerState({ mode: null });
      if (event.type !== 'set' || !selected) return;
      if (currentMode === 'date') setDateObj(selected);
      if (currentMode === 'start') setStartTimeObj(selected);
      if (currentMode === 'end') setEndTimeObj(selected);
      return;
    }

    if (!selected) return;
    if (pickerState.mode === 'date') setDateObj(selected);
    if (pickerState.mode === 'start') setStartTimeObj(selected);
    if (pickerState.mode === 'end') setEndTimeObj(selected);
  };

  const validateBeforeSave = (): string | null => {
    if (title.trim().length < 2) {
      return 'Meeting title must be at least 2 characters.';
    }
    if (combinedStartEnd.start.getTime() < Date.now()) {
      return 'Meeting date and start time cannot be in the past.';
    }
    if (combinedStartEnd.end.getTime() <= combinedStartEnd.start.getTime()) {
      return 'End time must be strictly after start time.';
    }
    if (selectedEmployeeIds.length === 0) {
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
    return null;
  };

  const performSave = async () => {
    const payload = {
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      startAt: toIstIso(combinedStartEnd.start),
      endAt: toIstIso(combinedStartEnd.end),
      location: location.trim() ? location.trim() : null,
      externalUrl: externalUrl.trim() ? externalUrl.trim() : null,
      participantIds: selectedEmployeeIds,
    };

    try {
      setConflictModalResult(null);
      if (isEdit && editMeetingId) {
        await updateMutation.mutateAsync(payload);
      } else {
        await createMutation.mutateAsync({ ...payload, clientRequestId });
      }
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save meeting.');
    }
  };

  const handlePressSubmit = async () => {
    setError(null);
    const validationErr = validateBeforeSave();
    if (validationErr) {
      setError(validationErr);
      return;
    }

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

      await performSave();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to check schedule conflicts.',
      );
    }
  };

  const isBusy =
    checkConflictsMutation.isPending ||
    createMutation.isPending ||
    updateMutation.isPending;

  if (isEdit && loadingDetail) {
    return (
      <View style={styles.container}>
        <AppHeader title="Edit Meeting" onBack={() => navigation.goBack()} />
        <LoadingState rows={4} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <AppHeader
        title={isEdit ? 'Edit Meeting' : 'Schedule Meeting'}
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
            label="Description / Agenda (Optional)"
            placeholder="Key discussion points or preparation notes..."
            value={description}
            onChangeText={setDescription}
            multiline
            containerStyle={styles.field}
          />

          {/* Date & Time Selection */}
          <View style={styles.field}>
            <AppText variant="caption" style={styles.label}>
              Date & Time
            </AppText>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Select meeting date"
              onPress={() => setPickerState({ mode: 'date' })}
              style={styles.selectorRow}>
              <Calendar size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              <View style={styles.selectorBody}>
                <AppText variant="micro" color="textSecondary">
                  Date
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

          {pickerState.mode !== null ? (
            <View style={styles.pickerWrap}>
              <DateTimePicker
                value={
                  pickerState.mode === 'date'
                    ? dateObj
                    : pickerState.mode === 'start'
                    ? startTimeObj
                    : endTimeObj
                }
                mode={pickerState.mode === 'date' ? 'date' : 'time'}
                minimumDate={
                  pickerState.mode === 'date' ? getStartOfToday() : undefined
                }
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

          {/* Participants */}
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

          <AppInput
            label="Physical Location (Optional)"
            placeholder="e.g., CAD Conference Room B"
            value={location}
            onChangeText={setLocation}
            containerStyle={styles.field}
          />

          <AppInput
            label="External Meeting URL (Optional HTTPS Link)"
            placeholder="https://meet.example.com/room"
            value={externalUrl}
            onChangeText={setExternalUrl}
            autoCapitalize="none"
            keyboardType="url"
            containerStyle={styles.field}
          />

          <AppButton
            label={isEdit ? 'Save Meeting Changes' : 'Schedule Meeting'}
            loading={isBusy}
            disabled={isBusy}
            onPress={handlePressSubmit}
            style={styles.submitBtn}
          />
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

      {/* Participant Overlap Conflict Warning Modal */}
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
                label={isEdit ? 'Save Anyway' : 'Schedule Anyway'}
                loading={createMutation.isPending || updateMutation.isPending}
                onPress={performSave}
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
  container: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  flex: {
    flex: 1,
  },
  content: {
    padding: spacing.md,
  },
  field: {
    marginBottom: spacing.md,
  },
  label: {
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    fontWeight: '600',
  },
  errorBanner: {
    borderColor: colors.error,
    backgroundColor: '#F6E5E2',
    marginBottom: spacing.md,
  },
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
  selectorBody: {
    flex: 1,
  },
  timeGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  timeCell: {
    flex: 1,
  },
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
  participantBtns: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  smallActionBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  smallActionText: {
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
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
  empChipText: {
    color: colors.textPrimary,
  },
  submitBtn: {
    marginTop: spacing.sm,
  },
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
  teamHint: {
    marginBottom: spacing.xs,
  },
  modalList: {
    maxHeight: 380,
  },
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
  modalRowSelected: {
    backgroundColor: '#FAF4EE',
  },
  modalRowText: {
    flex: 1,
  },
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
  conflictHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  conflictTitle: {
    color: colors.textPrimary,
    flex: 1,
  },
  conflictList: {
    maxHeight: 240,
  },
  conflictEmpBlock: {
    backgroundColor: colors.bgPrimary,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.xs,
    gap: 3,
  },
  conflictActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  conflictBtn: {
    flex: 1,
  },
});
