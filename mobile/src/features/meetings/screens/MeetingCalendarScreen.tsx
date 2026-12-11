import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Plus } from 'lucide-react-native';
import { useAppSelector } from '../../../app/store';
import {
  AppButton,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  FilterChips,
  LoadingState,
  SearchInput,
} from '../../../components';
import {
  useAdminMeetings,
  useEmployeeMeetings,
  useMeetingCalendar,
} from '../../../services/hooks';
import { MeetingItem, MeetingStatus } from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import { MeetingListItemCard } from '../components/MeetingListItemCard';
import { MeetingMonthCalendar } from '../components/MeetingMonthCalendar';
import {
  addDaysToDateKey,
  addMonthsToYearMonth,
  formatDateKeyLabel,
  getLocalTodayDateKey,
} from '../utils/meetingDateTime';

type ListSectionTab = 'selected' | 'upcoming' | 'past';
type StatusFilter = MeetingStatus | 'ALL';

const STATUS_OPTIONS: Array<{ key: StatusFilter; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'SCHEDULED', label: 'Scheduled' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

export const MeetingCalendarScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const user = useAppSelector(state => state.auth.user);
  const isAdmin = user?.role === 'ADMIN';

  const initialDateParam: string | undefined = route.params?.initialDate;
  const localToday = useMemo(() => getLocalTodayDateKey(), []);
  const initialDate = initialDateParam ?? localToday;
  const [initYear, initMonth] = initialDate.split('-').map(Number);

  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [year, setYear] = useState<number>(initYear || new Date().getFullYear());
  const [month, setMonth] = useState<number>(initMonth || new Date().getMonth() + 1);
  const [weekStart, setWeekStart] = useState<string>(initialDate);
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [activeSection, setActiveSection] = useState<ListSectionTab>('selected');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [search, setSearch] = useState('');

  const calendarQuery = useMeetingCalendar({
    mode,
    year: mode === 'month' ? year : undefined,
    month: mode === 'month' ? month : undefined,
    weekStart: mode === 'week' ? weekStart : undefined,
    selectedDate,
    status: statusFilter,
  });

  const listParams = useMemo(
    () => ({
      view: activeSection === 'past' ? ('past' as const) : ('upcoming' as const),
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      search: search.trim() ? search.trim() : undefined,
      page: 1,
      limit: 50,
    }),
    [activeSection, statusFilter, search],
  );

  const adminListQuery = useAdminMeetings(listParams, {
    enabled: isAdmin && activeSection !== 'selected',
  });
  const employeeListQuery = useEmployeeMeetings(listParams, {
    enabled: !isAdmin && activeSection !== 'selected',
  });

  const calendarData = calendarQuery.data;
  const activeTimeZone = 'Asia/Kolkata';
  const todayDateKey = calendarData?.todayDateKey ?? localToday;

  const displayedMeetings: MeetingItem[] = useMemo(() => {
    if (activeSection === 'selected') {
      const dayItems = calendarData?.selectedDateMeetings ?? [];
      if (!search.trim()) return dayItems;
      const q = search.trim().toLowerCase();
      return dayItems.filter(
        m =>
          m.title.toLowerCase().includes(q) ||
          (m.location ?? '').toLowerCase().includes(q),
      );
    }
    return isAdmin
      ? adminListQuery.data?.meetings ?? []
      : employeeListQuery.data?.meetings ?? [];
  }, [
    activeSection,
    calendarData,
    search,
    isAdmin,
    adminListQuery.data,
    employeeListQuery.data,
  ]);

  const isLoading =
    activeSection === 'selected'
      ? calendarQuery.isLoading
      : isAdmin
      ? adminListQuery.isLoading
      : employeeListQuery.isLoading;

  const isFetching =
    calendarQuery.isFetching ||
    (isAdmin ? adminListQuery.isFetching : employeeListQuery.isFetching);

  const errorObj =
    activeSection === 'selected'
      ? calendarQuery.error
      : isAdmin
      ? adminListQuery.error
      : employeeListQuery.error;

  const handlePrevPeriod = () => {
    if (mode === 'week') {
      const base = calendarData?.fromDateKey ?? weekStart;
      const nextWeekStart = addDaysToDateKey(base, -7);
      setWeekStart(nextWeekStart);
      setSelectedDate(nextWeekStart);
      return;
    }
    const next = addMonthsToYearMonth(year, month, -1);
    setYear(next.year);
    setMonth(next.month);
    const firstKey = `${String(next.year).padStart(4, '0')}-${String(next.month).padStart(2, '0')}-01`;
    setSelectedDate(firstKey);
  };

  const handleNextPeriod = () => {
    if (mode === 'week') {
      const base = calendarData?.fromDateKey ?? weekStart;
      const nextWeekStart = addDaysToDateKey(base, 7);
      setWeekStart(nextWeekStart);
      setSelectedDate(nextWeekStart);
      return;
    }
    const next = addMonthsToYearMonth(year, month, 1);
    setYear(next.year);
    setMonth(next.month);
    const firstKey = `${String(next.year).padStart(4, '0')}-${String(next.month).padStart(2, '0')}-01`;
    setSelectedDate(firstKey);
  };

  const handlePressToday = () => {
    const [y, m] = todayDateKey.split('-').map(Number);
    if (y && m) {
      setYear(y);
      setMonth(m);
    }
    setWeekStart(todayDateKey);
    setSelectedDate(todayDateKey);
    setActiveSection('selected');
  };

  const handleChangeMode = (nextMode: 'month' | 'week') => {
    setMode(nextMode);
    if (nextMode === 'week') {
      setWeekStart(selectedDate);
    } else {
      const [y, m] = selectedDate.split('-').map(Number);
      if (y && m) {
        setYear(y);
        setMonth(m);
      }
    }
  };

  const handleRefresh = () => {
    calendarQuery.refetch();
    if (activeSection !== 'selected') {
      if (isAdmin) {
        adminListQuery.refetch();
      } else {
        employeeListQuery.refetch();
      }
    }
  };

  const renderHeader = () => (
    <View style={styles.listHeader}>
      <MeetingMonthCalendar
        mode={mode}
        year={calendarData?.year ?? year}
        month={calendarData?.month ?? month}
        weekFromDateKey={calendarData?.fromDateKey ?? weekStart}
        selectedDateKey={selectedDate}
        todayDateKey={todayDateKey}
        dayMarkers={calendarData?.dayMarkers ?? {}}
        onSelectDate={dateKey => {
          setSelectedDate(dateKey);
          setActiveSection('selected');
        }}
        onChangeMode={handleChangeMode}
        onPrevPeriod={handlePrevPeriod}
        onNextPeriod={handleNextPeriod}
        onPressToday={handlePressToday}
      />

      <View style={styles.tzRow}>
        <AppText variant="micro" color="textSecondary">
          Calendar times shown in {activeTimeZone}
        </AppText>
      </View>

      <View style={styles.sectionTabs}>
        {(
          [
            { key: 'selected', label: 'Selected Date' },
            { key: 'upcoming', label: 'Upcoming' },
            { key: 'past', label: 'Past & History' },
          ] as Array<{ key: ListSectionTab; label: string }>
        ).map(tab => {
          const active = activeSection === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="button"
              onPress={() => setActiveSection(tab.key)}
              style={[styles.sectionTab, active && styles.sectionTabActive]}>
              <AppText
                variant="caption"
                style={active ? styles.sectionTabTextActive : styles.sectionTabText}>
                {tab.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      <FilterChips
        options={STATUS_OPTIONS}
        selected={statusFilter}
        onSelect={key => setStatusFilter(key as StatusFilter)}
      />

      <SearchInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search meetings by title or location"
      />

      <View style={styles.sectionSubHeader}>
        <AppText variant="title">
          {activeSection === 'selected'
            ? `Meetings on ${formatDateKeyLabel(selectedDate)}`
            : activeSection === 'upcoming'
            ? 'Upcoming Meetings'
            : 'Past & Historical Meetings'}
        </AppText>
        <AppText variant="caption" color="textSecondary" tabularNums>
          {displayedMeetings.length}
        </AppText>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <AppHeader
        title="Meeting Calendar"
        subtitle={
          isAdmin ? 'Schedule & manage organization meetings' : 'Your invited meetings'
        }
        onBack={() => navigation.goBack()}
        rightAction={
          isAdmin ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Schedule new meeting"
              onPress={() =>
                navigation.navigate('ScheduleMeeting', {
                  initialDate:
                    selectedDate < todayDateKey ? todayDateKey : selectedDate,
                })
              }
              style={styles.headerAddBtn}>
              <Plus size={18} color={colors.surface} strokeWidth={2.2} />
            </Pressable>
          ) : undefined
        }
      />

      {isLoading ? (
        <View style={styles.stateWrap}>
          {renderHeader()}
          <LoadingState rows={3} />
        </View>
      ) : errorObj ? (
        <View style={styles.stateWrap}>
          <ErrorState
            message={
              errorObj instanceof Error
                ? errorObj.message
                : 'Unable to load meetings.'
            }
            onRetry={handleRefresh}
          />
        </View>
      ) : (
        <FlatList
          data={displayedMeetings}
          keyExtractor={item => item.id}
          ListHeaderComponent={renderHeader}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isFetching}
              onRefresh={handleRefresh}
              tintColor={colors.accentPrimary}
            />
          }
          renderItem={({ item }) => (
            <MeetingListItemCard
              meeting={item}
              onPress={() =>
                navigation.navigate('MeetingDetails', { meetingId: item.id })
              }
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <EmptyState
                title={
                  activeSection === 'selected'
                    ? 'No meetings on this date'
                    : 'No meetings found'
                }
                description={
                  isAdmin
                    ? 'Tap Schedule Meeting to set up a session with your team.'
                    : 'You have no meetings matching this view.'
                }
              />
              {isAdmin ? (
                <AppButton
                  label="Schedule Meeting"
                  onPress={() =>
                    navigation.navigate('ScheduleMeeting', {
                      initialDate:
                        selectedDate < todayDateKey ? todayDateKey : selectedDate,
                    })
                  }
                  style={styles.emptyCta}
                />
              ) : null}
            </View>
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  headerAddBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  stateWrap: {
    padding: spacing.md,
  },
  listHeader: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  tzRow: {
    alignItems: 'flex-end',
  },
  sectionTabs: {
    flexDirection: 'row',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: 3,
    gap: 4,
  },
  sectionTab: {
    flex: 1,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  sectionTabActive: {
    backgroundColor: colors.surface,
  },
  sectionTabText: {
    color: colors.textSecondary,
  },
  sectionTabTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  sectionSubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  emptyWrap: {
    marginTop: spacing.md,
  },
  emptyCta: {
    marginTop: spacing.md,
  },
});
