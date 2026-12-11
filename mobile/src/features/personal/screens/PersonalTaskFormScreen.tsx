import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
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
import { Bell, Calendar, Clock, Plus, Repeat, Trash2, X } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ErrorPopupModal,
  LoadingState,
} from '../../../components';
import { normalizeApiError } from '../../../services/apiClient';
import {
  useCreatePersonalCategoryMutation,
  useCreatePersonalTaskMutation,
  usePersonalCategories,
  usePersonalTaskDetail,
  useUpdatePersonalTaskMutation,
} from '../../../services/hooks';
import {
  createPersonalRecurrence,
  updatePersonalRecurrence,
} from '../../../services/personalTasksService';
import { reconcilePersonalReminderTriggers } from '../../../services/personalReminderScheduler';
import { useQueryClient } from '@tanstack/react-query';
import { colors, radius, spacing } from '../../../theme';
import {
  CustomRecurrenceUnit,
  MonthlyRecurrenceRule,
  PersonalReminderOffsetType,
  PersonalTaskPriority,
  RecurrenceFrequency,
  ReminderOffsetConfig,
} from '../../../types/domain';
import {
  CUSTOM_UNIT_OPTIONS,
  formatReminderOffsetLabel,
  FREQUENCY_OPTIONS,
  getDeviceTimezone,
  MONTHLY_RULE_OPTIONS,
  REMINDER_OFFSET_OPTIONS,
  validateRecurrenceFormInput,
  WEEKDAY_OPTIONS,
} from '../utils/personalRecurrenceUi';
import {
  formatPersonalDateTime,
  validatePersonalTaskForm,
} from '../utils/personalTaskUi';

const PRIORITIES: Array<{ key: PersonalTaskPriority; label: string }> = [
  { key: 'URGENT', label: 'Urgent' },
  { key: 'HIGH', label: 'High' },
  { key: 'NORMAL', label: 'Normal' },
  { key: 'LOW', label: 'Low' },
];

type PickerField = 'start' | 'due' | 'rec_start' | 'rec_end' | 'custom_rem';

export const PersonalTaskFormScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const queryClient = useQueryClient();
  const editTaskId: string | undefined = route.params?.taskId;
  const isEdit = Boolean(editTaskId);

  const { data: detailData, isLoading: detailLoading } = usePersonalTaskDetail(
    editTaskId ?? '',
  );
  const { data: categories } = usePersonalCategories();
  const createTaskMutation = useCreatePersonalTaskMutation();
  const updateTaskMutation = useUpdatePersonalTaskMutation(editTaskId ?? '');
  const createCategoryMutation = useCreatePersonalCategoryMutation();

  const initializedRef = useRef(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [priority, setPriority] = useState<PersonalTaskPriority>('NORMAL');
  const [startAt, setStartAt] = useState<Date | null>(null);
  const [dueAt, setDueAt] = useState<Date | null>(null);
  const [estimatedDurationText, setEstimatedDurationText] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [showNewCategoryInput, setShowNewCategoryInput] = useState(false);

  // Recurrence state (Phase 2)
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('DAILY');
  const [intervalText, setIntervalText] = useState('1');
  const [weekdays, setWeekdays] = useState<number[]>(() => [new Date().getDay()]);
  const [dayOfMonthText, setDayOfMonthText] = useState(() =>
    String(new Date().getDate()),
  );
  const [monthlyRule, setMonthlyRule] = useState<MonthlyRecurrenceRule>(
    'CLAMP_TO_MONTH_END',
  );
  const [customUnit, setCustomUnit] = useState<CustomRecurrenceUnit>('DAYS');
  const [recurrenceStartDate, setRecurrenceStartDate] = useState<Date>(
    () => new Date(Date.now() + 60 * 60_000),
  );
  const [recurrenceEndDate, setRecurrenceEndDate] = useState<Date | null>(null);
  const [editRecurrenceScope, setEditRecurrenceScope] = useState<
    'ENTIRE_SERIES' | 'THIS_AND_FUTURE'
  >('THIS_AND_FUTURE');

  // Reminders state (Phase 2 — disabled by default unless user toggles ON)
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [selectedOffset, setSelectedOffset] =
    useState<PersonalReminderOffsetType>('MINUTES_15');
  const [customReminderDate, setCustomReminderDate] = useState<Date>(
    () => new Date(Date.now() + 30 * 60_000),
  );
  const [configuredReminders, setConfiguredReminders] = useState<
    ReminderOffsetConfig[]
  >([]);

  const [nativePicker, setNativePicker] = useState<{
    field: PickerField;
    mode: 'date' | 'time';
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deviceTimezone = useMemo(() => getDeviceTimezone(), []);
  const clientRequestIdRef = useRef(
    `pt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  );

  useEffect(() => {
    if (isEdit && detailData?.task && !initializedRef.current) {
      initializedRef.current = true;
      const t = detailData.task;
      setTitle(t.title);
      setDescription(t.description ?? '');
      setCategoryId(t.categoryId);
      setPriority(t.priority);
      setStartAt(t.startAt ? new Date(t.startAt) : null);
      setDueAt(t.dueAt ? new Date(t.dueAt) : null);
      setEstimatedDurationText(
        t.estimatedDurationMinutes ? String(t.estimatedDurationMinutes) : '',
      );

      if (t.recurrence) {
        const rec = t.recurrence;
        setRepeatEnabled(true);
        setFrequency(rec.frequency);
        setIntervalText(String(rec.interval));
        setWeekdays(rec.weekdays.length > 0 ? rec.weekdays : [new Date().getDay()]);
        setDayOfMonthText(rec.dayOfMonth ? String(rec.dayOfMonth) : '1');
        setMonthlyRule(rec.monthlyRule);
        if (rec.customUnit) setCustomUnit(rec.customUnit);
        setRecurrenceStartDate(new Date(rec.startDate));
        setRecurrenceEndDate(rec.endDate ? new Date(rec.endDate) : null);
        if (rec.defaultReminders && rec.defaultReminders.length > 0) {
          setRemindersEnabled(true);
          setConfiguredReminders(rec.defaultReminders);
        }
      } else if (detailData.occurrences && detailData.occurrences.length > 0) {
        const activeRems = detailData.occurrences[0].reminders.filter(
          r => r.status === 'PENDING' || r.status === 'SNOOZED',
        );
        if (activeRems.length > 0) {
          setRemindersEnabled(true);
          setConfiguredReminders(
            activeRems.map(r => ({
              offsetType: r.offsetType,
              ...(r.offsetType === 'CUSTOM'
                ? { customReminderAt: r.reminderAt }
                : {}),
            })),
          );
        }
      }
    }
  }, [isEdit, detailData?.task, detailData?.occurrences]);

  const handlePickerChange = (
    event: DateTimePickerEvent,
    selected?: Date,
  ) => {
    const active = nativePicker;
    setNativePicker(null);
    if (event.type !== 'set' || !selected || !active) {
      return;
    }

    const baseMap: Record<PickerField, Date> = {
      start: startAt ?? new Date(),
      due: dueAt ?? new Date(),
      rec_start: recurrenceStartDate,
      rec_end: recurrenceEndDate ?? new Date(recurrenceStartDate.getTime() + 7 * 86400_000),
      custom_rem: customReminderDate,
    };

    const next = new Date(baseMap[active.field].getTime());
    if (active.mode === 'date') {
      next.setFullYear(
        selected.getFullYear(),
        selected.getMonth(),
        selected.getDate(),
      );
    } else {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }

    if (active.field === 'start') setStartAt(next);
    else if (active.field === 'due') setDueAt(next);
    else if (active.field === 'rec_start') setRecurrenceStartDate(next);
    else if (active.field === 'rec_end') setRecurrenceEndDate(next);
    else setCustomReminderDate(next);
    setError(null);
  };

  const toggleWeekday = (dow: number) => {
    setWeekdays(prev =>
      prev.includes(dow)
        ? prev.filter(d => d !== dow)
        : [...prev, dow].sort((a, b) => a - b),
    );
    setError(null);
  };

  const handleAddReminderChip = () => {
    if (configuredReminders.length >= 5) {
      setError('Maximum 5 reminders can be configured per task occurrence.');
      return;
    }
    const candidate: ReminderOffsetConfig =
      selectedOffset === 'CUSTOM'
        ? { offsetType: 'CUSTOM', customReminderAt: customReminderDate.toISOString() }
        : { offsetType: selectedOffset };

    const duplicate = configuredReminders.some(
      r =>
        r.offsetType === candidate.offsetType &&
        (candidate.offsetType !== 'CUSTOM' ||
          r.customReminderAt === candidate.customReminderAt),
    );
    if (duplicate) {
      setError('That reminder timing is already added.');
      return;
    }
    setConfiguredReminders(prev => [...prev, candidate]);
    setError(null);
  };

  const handleQuickCreateCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setError('Enter a name for the custom category.');
      return;
    }
    setError(null);
    try {
      const created = await createCategoryMutation.mutateAsync({
        name: trimmed,
      });
      setCategoryId(created.id);
      setNewCategoryName('');
      setShowNewCategoryInput(false);
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  };

  const handleSubmit = async () => {
    if (isSaving || createTaskMutation.isPending || updateTaskMutation.isPending) {
      return;
    }

    const validationError = validatePersonalTaskForm({
      title,
      startAt,
      dueAt,
      estimatedDurationText,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    const recError = validateRecurrenceFormInput({
      enabled: repeatEnabled,
      frequency,
      intervalText,
      weekdays,
      dayOfMonthText,
      startDate: recurrenceStartDate,
      endDate: recurrenceEndDate,
    });
    if (recError) {
      setError(recError);
      return;
    }

    setError(null);
    setIsSaving(true);
    const trimmedDur = estimatedDurationText.trim();
    const parsedDuration = trimmedDur ? Number(trimmedDur) : null;
    const effectiveReminders = remindersEnabled ? configuredReminders : [];

    try {
      let targetTaskId = editTaskId;
      const hadRecurrenceBefore = Boolean(detailData?.task?.recurrence);

      if (isEdit && editTaskId) {
        await updateTaskMutation.mutateAsync({
          title: title.trim(),
          description: description.trim() ? description.trim() : null,
          categoryId,
          priority,
          startAt: startAt ? startAt.toISOString() : null,
          dueAt: dueAt ? dueAt.toISOString() : null,
          estimatedDurationMinutes: parsedDuration,
          ...(!repeatEnabled && !hadRecurrenceBefore
            ? { reminders: effectiveReminders }
            : {}),
        });
      } else {
        const created = await createTaskMutation.mutateAsync({
          title: title.trim(),
          description: description.trim() ? description.trim() : null,
          categoryId,
          priority,
          startAt: startAt ? startAt.toISOString() : null,
          dueAt: dueAt ? dueAt.toISOString() : null,
          estimatedDurationMinutes: parsedDuration,
          clientRequestId: clientRequestIdRef.current,
          ...(!repeatEnabled && effectiveReminders.length > 0
            ? { reminders: effectiveReminders }
            : {}),
        });
        targetTaskId = created.id;
      }

      if (repeatEnabled && targetTaskId) {
        const timeOfDayMinutes =
          recurrenceStartDate.getHours() * 60 + recurrenceStartDate.getMinutes();
        const interval = Math.max(1, Number(intervalText.trim() || '1'));
        const dayOfMonth =
          frequency === 'MONTHLY'
            ? Number(dayOfMonthText.trim() || recurrenceStartDate.getDate())
            : null;
        const recurringReminders = effectiveReminders.filter(
          r => r.offsetType !== 'CUSTOM',
        );

        if (hadRecurrenceBefore) {
          await updatePersonalRecurrence(targetTaskId, {
            scope: editRecurrenceScope,
            frequency,
            interval,
            weekdays: frequency === 'WEEKLY' ? weekdays : [],
            dayOfMonth,
            monthlyRule,
            customUnit: frequency === 'CUSTOM' ? customUnit : null,
            timeOfDayMinutes,
            durationMinutes: parsedDuration,
            startDate: recurrenceStartDate.toISOString(),
            endDate: recurrenceEndDate ? recurrenceEndDate.toISOString() : null,
            timezone: deviceTimezone,
            defaultReminders: recurringReminders,
            title: title.trim(),
            description: description.trim() ? description.trim() : null,
            priority,
          });
        } else {
          await createPersonalRecurrence(targetTaskId, {
            frequency,
            interval,
            weekdays: frequency === 'WEEKLY' ? weekdays : [],
            dayOfMonth,
            monthlyRule,
            customUnit: frequency === 'CUSTOM' ? customUnit : null,
            timeOfDayMinutes,
            durationMinutes: parsedDuration,
            startDate: recurrenceStartDate.toISOString(),
            endDate: recurrenceEndDate ? recurrenceEndDate.toISOString() : null,
            timezone: deviceTimezone,
            defaultReminders: recurringReminders,
          });
        }
        await queryClient.invalidateQueries({ queryKey: ['personal'] });
        reconcilePersonalReminderTriggers().catch(() => {});
      }

      navigation.goBack();
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setIsSaving(false);
    }
  };

  if (isEdit && detailLoading && !detailData) {
    return (
      <View style={styles.root}>
        <AppHeader
          title="Edit Personal Task"
          onBack={() => navigation.goBack()}
        />
        <View style={styles.loaderPad}>
          <LoadingState rows={3} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <AppHeader
        title={isEdit ? 'Edit Personal Task' : 'Create Personal Task'}
        subtitle="Private to your account"
        onBack={() => navigation.goBack()}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        {error ? (
          <AppCard variant="surface" style={styles.errorCard}>
            <AppText variant="caption" color="error">
              {error}
            </AppText>
          </AppCard>
        ) : null}

        <AppInput
          label="Title *"
          placeholder="e.g. Read 20 pages, Exercise, Learn React Native"
          value={title}
          onChangeText={val => {
            setTitle(val);
            setError(null);
          }}
          maxLength={180}
          containerStyle={styles.fieldGap}
        />

        <AppInput
          label="Description (Optional)"
          placeholder="Notes, outline, or personal context..."
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={4000}
          containerStyle={styles.fieldGap}
        />

        {/* Category Picker */}
        <View style={styles.sectionHeader}>
          <AppText variant="caption">Category</AppText>
          <Pressable
            onPress={() => setShowNewCategoryInput(prev => !prev)}
            style={styles.inlineLink}>
            <Plus size={13} color={colors.accentPrimary} strokeWidth={2} />
            <AppText variant="micro" color="accentPrimary" style={styles.inlineLinkText}>
              {showNewCategoryInput ? 'Close' : 'New Custom'}
            </AppText>
          </Pressable>
        </View>

        {showNewCategoryInput ? (
          <View style={styles.quickCatRow}>
            <View style={styles.quickCatInput}>
              <AppInput
                placeholder="Custom category name"
                value={newCategoryName}
                onChangeText={setNewCategoryName}
                maxLength={60}
              />
            </View>
            <AppButton
              label="Add"
              fullWidth={false}
              loading={createCategoryMutation.isPending}
              onPress={handleQuickCreateCategory}
            />
          </View>
        ) : null}

        <View style={styles.chipsWrap}>
          <Pressable
            onPress={() => setCategoryId(null)}
            style={[
              styles.chip,
              categoryId === null && styles.chipActive,
            ]}>
            <AppText
              variant="micro"
              color={categoryId === null ? 'accentPrimary' : 'textSecondary'}>
              Uncategorized
            </AppText>
          </Pressable>

          {(categories ?? []).map(cat => {
            const active = categoryId === cat.id;
            return (
              <Pressable
                key={cat.id}
                onPress={() => setCategoryId(cat.id)}
                style={[styles.chip, active && styles.chipActive]}>
                <View style={[styles.catDot, { backgroundColor: cat.color }]} />
                <AppText
                  variant="micro"
                  color={active ? 'accentPrimary' : 'textSecondary'}>
                  {cat.name}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {/* Priority Picker */}
        <AppText variant="caption" style={styles.sectionLabel}>
          Priority
        </AppText>
        <View style={styles.priorityRow}>
          {PRIORITIES.map(p => {
            const active = priority === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => setPriority(p.key)}
                style={[styles.priorityPill, active && styles.priorityActive]}>
                <AppText
                  variant="micro"
                  color={active ? 'accentPrimary' : 'textSecondary'}>
                  {p.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {/* Optional Start Date & Time (non-recurring tasks) */}
        {!repeatEnabled ? (
          <>
            <AppText variant="caption" style={styles.sectionLabel}>
              Start Date & Time (Optional)
            </AppText>
            <View style={styles.dateBox}>
              <AppText variant="body" color={startAt ? 'textPrimary' : 'textSecondary'}>
                {startAt ? formatPersonalDateTime(startAt.toISOString()) : 'Not scheduled'}
              </AppText>
              <View style={styles.dateActions}>
                <Pressable
                  onPress={() => setNativePicker({ field: 'start', mode: 'date' })}
                  style={styles.pickerBtn}>
                  <Calendar size={14} color={colors.textPrimary} strokeWidth={1.75} />
                  <AppText variant="micro" style={styles.pickerText}>
                    Date
                  </AppText>
                </Pressable>
                <Pressable
                  onPress={() => setNativePicker({ field: 'start', mode: 'time' })}
                  style={styles.pickerBtn}>
                  <Clock size={14} color={colors.textPrimary} strokeWidth={1.75} />
                  <AppText variant="micro" style={styles.pickerText}>
                    Time
                  </AppText>
                </Pressable>
                {startAt ? (
                  <Pressable
                    accessibilityLabel="Clear start date"
                    onPress={() => setStartAt(null)}
                    style={styles.pickerBtn}>
                    <X size={14} color={colors.error} strokeWidth={1.75} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            <AppText variant="caption" style={styles.sectionLabel}>
              Due Date & Time (Optional)
            </AppText>
            <View style={styles.dateBox}>
              <AppText variant="body" color={dueAt ? 'textPrimary' : 'textSecondary'}>
                {dueAt ? formatPersonalDateTime(dueAt.toISOString()) : 'No due date'}
              </AppText>
              <View style={styles.dateActions}>
                <Pressable
                  onPress={() => setNativePicker({ field: 'due', mode: 'date' })}
                  style={styles.pickerBtn}>
                  <Calendar size={14} color={colors.textPrimary} strokeWidth={1.75} />
                  <AppText variant="micro" style={styles.pickerText}>
                    Date
                  </AppText>
                </Pressable>
                <Pressable
                  onPress={() => setNativePicker({ field: 'due', mode: 'time' })}
                  style={styles.pickerBtn}>
                  <Clock size={14} color={colors.textPrimary} strokeWidth={1.75} />
                  <AppText variant="micro" style={styles.pickerText}>
                    Time
                  </AppText>
                </Pressable>
                {dueAt ? (
                  <Pressable
                    accessibilityLabel="Clear due date"
                    onPress={() => setDueAt(null)}
                    style={styles.pickerBtn}>
                    <X size={14} color={colors.error} strokeWidth={1.75} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          </>
        ) : null}

        <AppInput
          label="Estimated Duration in Minutes (Optional)"
          placeholder="e.g. 30, 60, 120"
          value={estimatedDurationText}
          onChangeText={val => {
            setEstimatedDurationText(val.replace(/[^0-9]/g, ''));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={4}
          containerStyle={styles.fieldGap}
        />

        {/* Recurrence Section */}
        <AppCard variant="surface" style={styles.sectionCard}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleTitleWrap}>
              <Repeat size={16} color={colors.accentSage} strokeWidth={1.75} />
              <View style={styles.toggleLabelCol}>
                <AppText variant="bodyMedium">Repeat Schedule</AppText>
                <AppText variant="micro" color="textSecondary">
                  Generate independent scheduled occurrences
                </AppText>
              </View>
            </View>
            <Switch
              accessibilityLabel="Repeat Schedule"
              value={repeatEnabled}
              onValueChange={val => {
                setRepeatEnabled(val);
                setError(null);
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentSage }}
              thumbColor={colors.surface}
            />
          </View>

          {repeatEnabled ? (
            <View style={styles.subPanel}>
              <AppText variant="micro" color="textSecondary" style={styles.subLabel}>
                Frequency
              </AppText>
              <View style={styles.priorityRow}>
                {FREQUENCY_OPTIONS.map(opt => {
                  const active = frequency === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => setFrequency(opt.value)}
                      style={[styles.priorityPill, active && styles.priorityActive]}>
                      <AppText
                        variant="micro"
                        color={active ? 'accentPrimary' : 'textSecondary'}>
                        {opt.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>

              <AppInput
                label="Repeat Every (Interval)"
                value={intervalText}
                onChangeText={val => setIntervalText(val.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                maxLength={3}
                placeholder="1"
                containerStyle={styles.fieldGap}
              />

              {frequency === 'CUSTOM' ? (
                <>
                  <AppText variant="micro" color="textSecondary" style={styles.subLabel}>
                    Custom Unit
                  </AppText>
                  <View style={styles.priorityRow}>
                    {CUSTOM_UNIT_OPTIONS.map(u => {
                      const active = customUnit === u.value;
                      return (
                        <Pressable
                          key={u.value}
                          onPress={() => setCustomUnit(u.value)}
                          style={[styles.priorityPill, active && styles.priorityActive]}>
                          <AppText
                            variant="micro"
                            color={active ? 'accentPrimary' : 'textSecondary'}>
                            {u.label}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {frequency === 'WEEKLY' ? (
                <>
                  <AppText variant="micro" color="textSecondary" style={styles.subLabel}>
                    Select Weekdays
                  </AppText>
                  <View style={styles.chipsWrap}>
                    {WEEKDAY_OPTIONS.map(w => {
                      const active = weekdays.includes(w.value);
                      return (
                        <Pressable
                          key={w.value}
                          onPress={() => toggleWeekday(w.value)}
                          style={[styles.chip, active && styles.chipActive]}>
                          <AppText
                            variant="micro"
                            color={active ? 'accentPrimary' : 'textSecondary'}>
                            {w.short}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {frequency === 'MONTHLY' ? (
                <>
                  <AppInput
                    label="Day of Month (1 - 31)"
                    value={dayOfMonthText}
                    onChangeText={val =>
                      setDayOfMonthText(val.replace(/[^0-9]/g, ''))
                    }
                    keyboardType="number-pad"
                    maxLength={2}
                    containerStyle={styles.fieldGap}
                  />
                  <AppText variant="micro" color="textSecondary" style={styles.subLabel}>
                    Shorter Month Rule (e.g. Feb / Apr for day 31)
                  </AppText>
                  <View style={styles.chipsWrap}>
                    {MONTHLY_RULE_OPTIONS.map(opt => {
                      const active = monthlyRule === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          onPress={() => setMonthlyRule(opt.value)}
                          style={[styles.chip, active && styles.chipActive]}>
                          <AppText
                            variant="micro"
                            color={active ? 'accentPrimary' : 'textSecondary'}>
                            {opt.label}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : null}

              <AppText variant="micro" color="textSecondary" style={styles.subLabel}>
                Starts On & Scheduled Time
              </AppText>
              <View style={styles.dateBox}>
                <AppText variant="body">
                  {formatPersonalDateTime(recurrenceStartDate.toISOString())}
                </AppText>
                <View style={styles.dateActions}>
                  <Pressable
                    onPress={() =>
                      setNativePicker({ field: 'rec_start', mode: 'date' })
                    }
                    style={styles.pickerBtn}>
                    <AppText variant="micro">Date</AppText>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      setNativePicker({ field: 'rec_start', mode: 'time' })
                    }
                    style={styles.pickerBtn}>
                    <AppText variant="micro">Time</AppText>
                  </Pressable>
                </View>
              </View>

              <AppText variant="micro" color="textSecondary" style={styles.subLabel}>
                Optional End Date
              </AppText>
              <View style={styles.dateBox}>
                <AppText
                  variant="body"
                  color={recurrenceEndDate ? 'textPrimary' : 'textSecondary'}>
                  {recurrenceEndDate
                    ? formatPersonalDateTime(recurrenceEndDate.toISOString())
                    : 'No end date (30-day rolling horizon)'}
                </AppText>
                <View style={styles.dateActions}>
                  <Pressable
                    onPress={() =>
                      setNativePicker({ field: 'rec_end', mode: 'date' })
                    }
                    style={styles.pickerBtn}>
                    <AppText variant="micro">Date</AppText>
                  </Pressable>
                  {recurrenceEndDate ? (
                    <Pressable
                      onPress={() => setRecurrenceEndDate(null)}
                      style={styles.pickerBtn}>
                      <X size={14} color={colors.error} strokeWidth={1.75} />
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <AppText variant="micro" color="textSecondary">
                Timezone: {deviceTimezone} (DST-aware)
              </AppText>

              {isEdit && detailData?.task?.recurrence ? (
                <View style={styles.scopeBox}>
                  <AppText variant="micro" style={styles.subLabel}>
                    Recurrence Edit Impact
                  </AppText>
                  <View style={styles.priorityRow}>
                    <Pressable
                      onPress={() => setEditRecurrenceScope('THIS_AND_FUTURE')}
                      style={[
                        styles.priorityPill,
                        editRecurrenceScope === 'THIS_AND_FUTURE' &&
                          styles.priorityActive,
                      ]}>
                      <AppText
                        variant="micro"
                        color={
                          editRecurrenceScope === 'THIS_AND_FUTURE'
                            ? 'accentPrimary'
                            : 'textSecondary'
                        }>
                        This & Future
                      </AppText>
                    </Pressable>
                    <Pressable
                      onPress={() => setEditRecurrenceScope('ENTIRE_SERIES')}
                      style={[
                        styles.priorityPill,
                        editRecurrenceScope === 'ENTIRE_SERIES' &&
                          styles.priorityActive,
                      ]}>
                      <AppText
                        variant="micro"
                        color={
                          editRecurrenceScope === 'ENTIRE_SERIES'
                            ? 'accentPrimary'
                            : 'textSecondary'
                        }>
                        Entire Schedule
                      </AppText>
                    </Pressable>
                  </View>
                  <AppText variant="micro" color="textSecondary">
                    Completed and skipped past occurrences are always preserved.
                  </AppText>
                </View>
              ) : null}
            </View>
          ) : null}
        </AppCard>

        {/* Reminder Section */}
        <AppCard variant="surface" style={styles.sectionCard}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleTitleWrap}>
              <Bell size={16} color={colors.accentPrimary} strokeWidth={1.75} />
              <View style={styles.toggleLabelCol}>
                <AppText variant="bodyMedium">Personal Reminders</AppText>
                <AppText variant="micro" color="textSecondary">
                  Reminders on this device, with optional phone notifications
                </AppText>
              </View>
            </View>
            <Switch
              accessibilityLabel="Enable Personal Reminders"
              value={remindersEnabled}
              onValueChange={val => {
                setRemindersEnabled(val);
                if (val && configuredReminders.length === 0) {
                  setConfiguredReminders([{ offsetType: 'MINUTES_15' }]);
                }
                setError(null);
              }}
              trackColor={{ false: colors.bgSecondary, true: colors.accentPrimary }}
              thumbColor={colors.surface}
            />
          </View>

          {remindersEnabled ? (
            <View style={styles.subPanel}>
              <AppText variant="micro" color="textSecondary" style={styles.subLabel}>
                Reminder Timing Presets
              </AppText>
              <View style={styles.chipsWrap}>
                {REMINDER_OFFSET_OPTIONS.filter(
                  opt => !repeatEnabled || opt.value !== 'CUSTOM',
                ).map(opt => {
                  const active = selectedOffset === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      onPress={() => setSelectedOffset(opt.value)}
                      style={[styles.chip, active && styles.chipActive]}>
                      <AppText
                        variant="micro"
                        color={active ? 'accentPrimary' : 'textSecondary'}>
                        {opt.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>

              {selectedOffset === 'CUSTOM' && !repeatEnabled ? (
                <View style={styles.dateBox}>
                  <AppText variant="caption">
                    {formatPersonalDateTime(customReminderDate.toISOString())}
                  </AppText>
                  <View style={styles.dateActions}>
                    <Pressable
                      onPress={() =>
                        setNativePicker({ field: 'custom_rem', mode: 'date' })
                      }
                      style={styles.pickerBtn}>
                      <AppText variant="micro">Date</AppText>
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        setNativePicker({ field: 'custom_rem', mode: 'time' })
                      }
                      style={styles.pickerBtn}>
                      <AppText variant="micro">Time</AppText>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              <AppButton
                label="Add Reminder Option"
                variant="secondary"
                leftIcon={
                  <Plus size={14} color={colors.textPrimary} strokeWidth={2} />
                }
                onPress={handleAddReminderChip}
                style={styles.addRemBtn}
              />

              {configuredReminders.map((rem, idx) => (
                <View
                  key={`${rem.offsetType}-${rem.customReminderAt ?? idx}`}
                  style={styles.remRow}>
                  <AppText variant="caption">
                    {formatReminderOffsetLabel(rem.offsetType)}
                    {rem.offsetType === 'CUSTOM' && rem.customReminderAt
                      ? ` (${formatPersonalDateTime(rem.customReminderAt)})`
                      : ''}
                  </AppText>
                  <Pressable
                    accessibilityLabel="Remove configured reminder"
                    onPress={() =>
                      setConfiguredReminders(prev =>
                        prev.filter((_, i) => i !== idx),
                      )
                    }>
                    <Trash2 size={14} color={colors.error} strokeWidth={1.75} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
        </AppCard>

        {nativePicker ? (
          <DateTimePicker
            value={
              nativePicker.field === 'start'
                ? startAt ?? new Date()
                : nativePicker.field === 'due'
                  ? dueAt ?? new Date()
                  : nativePicker.field === 'rec_start'
                    ? recurrenceStartDate
                    : nativePicker.field === 'rec_end'
                      ? recurrenceEndDate ?? recurrenceStartDate
                      : customReminderDate
            }
            mode={nativePicker.mode}
            minimumDate={
              nativePicker.mode === 'date'
                ? (() => {
                    const t = new Date();
                    t.setHours(0, 0, 0, 0);
                    return t;
                  })()
                : undefined
            }
            display="default"
            onChange={handlePickerChange}
          />
        ) : null}

        <ErrorPopupModal
          visible={Boolean(error)}
          title="Cannot Save Task"
          message={error ?? ''}
          onClose={() => setError(null)}
        />

        <View style={styles.submitActions}>
          <AppButton
            label="Cancel"
            variant="secondary"
            onPress={() => navigation.goBack()}
            style={styles.halfBtn}
          />
          <AppButton
            label={isEdit ? 'Save Changes' : 'Save Task'}
            loading={
              isSaving ||
              createTaskMutation.isPending ||
              updateTaskMutation.isPending
            }
            onPress={handleSubmit}
            style={styles.halfBtn}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  loaderPad: { padding: spacing.lg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  errorCard: {
    marginBottom: spacing.md,
    borderColor: colors.statusRejectedBorder,
    backgroundColor: colors.statusRejectedBg,
  },
  fieldGap: { marginBottom: spacing.md },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  inlineLink: { flexDirection: 'row', alignItems: 'center' },
  inlineLinkText: { marginLeft: 3 },
  quickCatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  quickCatInput: { flex: 1 },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  catDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    marginRight: 5,
  },
  sectionLabel: { marginBottom: spacing.xs },
  priorityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  priorityPill: {
    flex: 1,
    minWidth: 72,
    alignItems: 'center',
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  priorityActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  dateBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  dateActions: { flexDirection: 'row', gap: spacing.xs },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    paddingHorizontal: spacing.xs,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  pickerText: { marginLeft: 4 },
  sectionCard: { marginBottom: spacing.md },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toggleTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: spacing.sm,
  },
  toggleLabelCol: { marginLeft: spacing.sm, flex: 1 },
  subPanel: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  subLabel: { marginBottom: spacing.xs },
  scopeBox: { marginTop: spacing.sm },
  addRemBtn: { marginBottom: spacing.sm },
  remRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.bgSecondary,
  },
  submitActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  halfBtn: { flex: 1 },
});
