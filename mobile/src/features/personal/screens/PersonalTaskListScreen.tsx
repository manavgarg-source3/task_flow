import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Calendar, Plus, X } from 'lucide-react-native';
import {
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  FilterChips,
  LoadingState,
  SearchInput,
} from '../../../components';
import {
  usePersonalCategories,
  usePersonalTasks,
} from '../../../services/hooks';
import {
  PersonalTaskSortBy,
  PersonalTaskSortOrder,
  PersonalTaskViewFilter,
} from '../../../services/personalTasksService';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { PersonalTaskPriority } from '../../../types/domain';
import {
  formatDurationLabel,
  formatLocalDateYmd,
  formatPersonalDateTime,
  getPersonalPriorityStyle,
  getPersonalStatusStyle,
} from '../utils/personalTaskUi';

const VIEW_OPTIONS: Array<{ key: PersonalTaskViewFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'today', label: 'Today' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'cancelled', label: 'Cancelled' },
];

const PRIORITY_FILTERS: Array<{
  key: 'ALL' | PersonalTaskPriority;
  label: string;
}> = [
  { key: 'ALL', label: 'Any Priority' },
  { key: 'URGENT', label: 'Urgent' },
  { key: 'HIGH', label: 'High' },
  { key: 'NORMAL', label: 'Normal' },
  { key: 'LOW', label: 'Low' },
];

const SORT_OPTIONS: Array<{
  key: PersonalTaskSortBy;
  label: string;
  defaultOrder: PersonalTaskSortOrder;
}> = [
  { key: 'dueAt', label: 'Due Date', defaultOrder: 'asc' },
  { key: 'priority', label: 'Priority', defaultOrder: 'desc' },
  { key: 'createdAt', label: 'Created', defaultOrder: 'desc' },
];

export const PersonalTaskListScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const initialView: PersonalTaskViewFilter =
    route.params?.initialView ?? 'all';

  const [view, setView] = useState<PersonalTaskViewFilter>(initialView);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('ALL');
  const [priority, setPriority] = useState<'ALL' | PersonalTaskPriority>('ALL');
  const [dueDateFilter, setDueDateFilter] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [sortBy, setSortBy] = useState<PersonalTaskSortBy>('dueAt');
  const [sortOrder, setSortOrder] = useState<PersonalTaskSortOrder>('asc');

  const { data: categories } = usePersonalCategories();
  const { data, isLoading, error, refetch } = usePersonalTasks({
    page: 1,
    limit: 50,
    view,
    search: search.trim() || undefined,
    categoryId: categoryId === 'ALL' ? undefined : categoryId,
    priority: priority === 'ALL' ? undefined : priority,
    dueDate: dueDateFilter ? formatLocalDateYmd(dueDateFilter) : undefined,
    sortBy,
    sortOrder,
  });

  const tasks = useMemo(() => data?.tasks ?? [], [data?.tasks]);

  const handleDateChange = (
    event: DateTimePickerEvent,
    selected?: Date,
  ) => {
    setShowDatePicker(false);
    if (event.type === 'set' && selected) {
      setDueDateFilter(selected);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="My Personal Tasks"
        subtitle={`${data?.meta?.total ?? tasks.length} tasks`}
        onBack={() => navigation.goBack()}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add personal task"
            onPress={() => navigation.navigate('PersonalTaskForm')}
            style={styles.addBtn}>
            <Plus size={20} color={colors.surface} strokeWidth={2} />
          </Pressable>
        }
      />

      <View style={styles.controls}>
        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search personal tasks..."
        />

        <View style={styles.chipsGap}>
          <FilterChips
            options={VIEW_OPTIONS}
            selected={view}
            onSelect={setView}
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.secondaryChips}>
          <Pressable
            onPress={() => setShowDatePicker(true)}
            style={[
              styles.toolChip,
              dueDateFilter && styles.toolChipActive,
            ]}>
            <Calendar
              size={13}
              color={dueDateFilter ? colors.accentPrimary : colors.textSecondary}
              strokeWidth={1.75}
            />
            <AppText
              variant="micro"
              color={dueDateFilter ? 'accentPrimary' : 'textSecondary'}
              style={styles.chipText}>
              {dueDateFilter
                ? formatLocalDateYmd(dueDateFilter)
                : 'Filter Due Date'}
            </AppText>
            {dueDateFilter ? (
              <Pressable
                hitSlop={6}
                onPress={() => setDueDateFilter(null)}
                style={styles.clearDate}>
                <X size={12} color={colors.accentPrimary} strokeWidth={2} />
              </Pressable>
            ) : null}
          </Pressable>

          {SORT_OPTIONS.map(opt => {
            const active = sortBy === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => {
                  if (active) {
                    setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
                  } else {
                    setSortBy(opt.key);
                    setSortOrder(opt.defaultOrder);
                  }
                }}
                style={[styles.toolChip, active && styles.toolChipActive]}>
                <AppText
                  variant="micro"
                  color={active ? 'accentPrimary' : 'textSecondary'}>
                  Sort: {opt.label}{' '}
                  {active ? (sortOrder === 'asc' ? '↑' : '↓') : ''}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.secondaryChips}>
          {PRIORITY_FILTERS.map(p => {
            const active = priority === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => setPriority(p.key)}
                style={[styles.toolChip, active && styles.toolChipActive]}>
                <AppText
                  variant="micro"
                  color={active ? 'accentPrimary' : 'textSecondary'}>
                  {p.label}
                </AppText>
              </Pressable>
            );
          })}

          <Pressable
            onPress={() => setCategoryId('ALL')}
            style={[styles.toolChip, categoryId === 'ALL' && styles.toolChipActive]}>
            <AppText
              variant="micro"
              color={categoryId === 'ALL' ? 'accentPrimary' : 'textSecondary'}>
              All Categories
            </AppText>
          </Pressable>

          <Pressable
            onPress={() => setCategoryId('uncategorized')}
            style={[
              styles.toolChip,
              categoryId === 'uncategorized' && styles.toolChipActive,
            ]}>
            <AppText
              variant="micro"
              color={
                categoryId === 'uncategorized'
                  ? 'accentPrimary'
                  : 'textSecondary'
              }>
              Uncategorized
            </AppText>
          </Pressable>

          {(categories ?? []).map(c => {
            const active = categoryId === c.id;
            return (
              <Pressable
                key={c.id}
                onPress={() => setCategoryId(c.id)}
                style={[styles.toolChip, active && styles.toolChipActive]}>
                <View style={[styles.catDot, { backgroundColor: c.color }]} />
                <AppText
                  variant="micro"
                  color={active ? 'accentPrimary' : 'textSecondary'}>
                  {c.name}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {showDatePicker ? (
        <DateTimePicker
          value={dueDateFilter ?? new Date()}
          mode="date"
          display="default"
          onChange={handleDateChange}
        />
      ) : null}

      {isLoading ? (
        <View style={styles.statePad}>
          <LoadingState rows={4} />
        </View>
      ) : error ? (
        <View style={styles.statePad}>
          <ErrorState
            title="Could not load personal tasks"
            message="Please check your connection and try again."
            onRetry={refetch}
          />
        </View>
      ) : (
        <FlatList
          data={tasks}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const statusStyle = getPersonalStatusStyle(item.status);
            const priStyle = getPersonalPriorityStyle(item.priority);
            return (
              <AppCard
                variant="surface"
                onPress={() =>
                  navigation.navigate('PersonalTaskDetails', {
                    taskId: item.id,
                  })
                }
                style={styles.taskCard}>
                <View style={styles.rowTop}>
                  <View style={styles.badgesLeft}>
                    {item.category ? (
                      <View style={styles.catBadge}>
                        <View
                          style={[
                            styles.catDot,
                            { backgroundColor: item.category.color },
                          ]}
                        />
                        <AppText variant="micro" color="textSecondary">
                          {item.category.name}
                        </AppText>
                      </View>
                    ) : (
                      <AppText variant="micro" color="textSecondary">
                        Uncategorized
                      </AppText>
                    )}
                    {item.isOverdue ? (
                      <View style={styles.overdueBadge}>
                        <AppText variant="micro" color="statusRejectedText">
                          Overdue
                        </AppText>
                      </View>
                    ) : null}
                  </View>

                  <View
                    style={[styles.priBadge, { backgroundColor: priStyle.bg }]}>
                    <AppText variant="micro" style={{ color: priStyle.color }}>
                      {priStyle.label}
                    </AppText>
                  </View>
                </View>

                <AppText variant="bodyMedium" style={styles.taskTitle}>
                  {item.title}
                </AppText>

                {item.description ? (
                  <AppText
                    variant="caption"
                    color="textSecondary"
                    numberOfLines={2}
                    style={styles.taskDesc}>
                    {item.description}
                  </AppText>
                ) : null}

                <View style={styles.rowBottom}>
                  <AppText variant="micro" color="textSecondary">
                    Due: {formatPersonalDateTime(item.dueAt)}
                    {item.estimatedDurationMinutes
                      ? ` · ${formatDurationLabel(item.estimatedDurationMinutes)}`
                      : ''}
                  </AppText>
                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor: statusStyle.bg,
                        borderColor: statusStyle.border,
                      },
                    ]}>
                    <AppText variant="micro" style={{ color: statusStyle.text }}>
                      {statusStyle.label}
                    </AppText>
                  </View>
                </View>
              </AppCard>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              title="No matching personal tasks"
              description="Try clearing a filter or create a new personal task."
              actionLabel="Add Personal Task"
              onAction={() => navigation.navigate('PersonalTaskForm')}
            />
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  addBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  chipsGap: { marginTop: spacing.xs },
  secondaryChips: {
    paddingTop: spacing.xs,
    gap: spacing.xs,
    alignItems: 'center',
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toolChipActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  chipText: { marginLeft: 4 },
  clearDate: { marginLeft: 4 },
  catDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    marginRight: 5,
  },
  statePad: { padding: spacing.lg },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  taskCard: { paddingVertical: spacing.md },
  rowTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  badgesLeft: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    flexShrink: 1,
    gap: spacing.xs,
  },
  catBadge: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  overdueBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.statusRejectedBg,
  },
  priBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  taskTitle: { marginBottom: 2 },
  taskDesc: { marginBottom: spacing.xs },
  rowBottom: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  statusBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
});
