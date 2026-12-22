import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Calendar } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
  SearchInput,
} from '../../../components';
import { useMyMeetings } from '../../../services/hooks';
import { MyMeetingsFilter } from '../../../services/meetingsService';
import { MeetingItem } from '../../../types/domain';
import { colors, radius, spacing } from '../../../theme';
import {
  MeetingStatusBadge,
  MeetingSubmissionStatusBadge,
} from '../components/MeetingStatusBadge';
import {
  formatMeetingDate,
  formatMeetingDateTime,
  formatMeetingTimeRange,
  formatSubmissionCountdown,
} from '../utils/meetingDateTime';

type EmployeeTabKey = 'upcoming' | 'open' | 'closed' | 'past';

const TABS: Array<{ key: EmployeeTabKey; label: string; apiFilter: MyMeetingsFilter }> = [
  { key: 'upcoming', label: 'Upcoming', apiFilter: 'upcoming' },
  { key: 'open', label: 'Open for Discussion', apiFilter: 'open' },
  { key: 'closed', label: 'Submission Closed', apiFilter: 'closed' },
  { key: 'past', label: 'Past Meetings', apiFilter: 'past' },
];

export const EmployeeMeetingsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<EmployeeTabKey>('upcoming');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(25);

  const apiFilter = useMemo(
    () => TABS.find(t => t.key === activeTab)?.apiFilter ?? 'upcoming',
    [activeTab],
  );

  const listQuery = useMyMeetings({
    filter: apiFilter,
    search: search.trim() ? search.trim() : undefined,
    page: 1,
    limit,
  });

  const meetings = listQuery.data?.meetings ?? [];
  const meta = listQuery.data?.meta;

  const renderCard = ({ item }: { item: MeetingItem }) => {
    const isOpen = item.status === 'SCHEDULED' && item.submissionStatus === 'OPEN';
    const countdown = isOpen
      ? formatSubmissionCountdown(item.submissionClosesAt)
      : null;
    const myCount = item.mySubmissionCount ?? 0;

    return (
      <AppCard
        variant="surface"
        style={isOpen ? styles.cardOpen : styles.card}>
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('MeetingDetails', { meetingId: item.id })}
          style={styles.cardBody}>
          <View style={styles.topRow}>
            <AppText variant="title" style={styles.title} numberOfLines={2}>
              {item.title}
            </AppText>
            <MeetingStatusBadge status={item.status} isInProgress={item.isInProgress} />
          </View>

          <View style={styles.badgeRow}>
            {item.submissionClosesAt || item.submissionStatus !== 'NOT_OPEN' ? (
              <MeetingSubmissionStatusBadge status={item.submissionStatus} />
            ) : null}
            {countdown ? (
              <AppText variant="micro" color="success" style={styles.boldText}>
                {countdown}
              </AppText>
            ) : null}
          </View>

          <AppText variant="caption" color="textPrimary">
            {formatMeetingDate(item.startAt, item.timeZone)} ·{' '}
            {formatMeetingTimeRange(item.startAt, item.endAt, item.timeZone)} (IST)
          </AppText>

          <AppText variant="micro" color="textSecondary">
            Organizer: {item.createdBy.fullName}
            {item.location ? ` · ${item.location}` : ''}
          </AppText>

          {item.submissionClosesAt ? (
            <View style={styles.subMetaRow}>
              <AppText
                variant="micro"
                color={isOpen ? 'accentPrimary' : 'textSecondary'}
                style={styles.flexOne}>
                {isOpen ? 'Closes: ' : 'Closed: '}
                {formatMeetingDateTime(item.submissionClosesAt, item.timeZone)}
              </AppText>
              <AppText
                variant="micro"
                color={myCount > 0 ? 'success' : 'neutral'}
                style={styles.boldText}>
                {myCount > 0
                  ? `${myCount} submitted`
                  : isOpen
                  ? 'No submission yet'
                  : 'None submitted'}
              </AppText>
            </View>
          ) : null}
        </Pressable>

        {isOpen ? (
          <View style={styles.cardActionRow}>
            <AppButton
              label="Submit Agenda / Suggestion"
              fullWidth={false}
              onPress={() =>
                navigation.navigate('MeetingSubmissionForm', {
                  meetingId: item.id,
                })
              }
              style={styles.actionHalf}
            />
            {myCount > 0 ? (
              <AppButton
                label={`My Items (${myCount})`}
                variant="secondary"
                fullWidth={false}
                onPress={() =>
                  navigation.navigate('MyMeetingSubmissions', {
                    meetingId: item.id,
                  })
                }
              />
            ) : null}
          </View>
        ) : null}
      </AppCard>
    );
  };

  const emptyCopy = useMemo(() => {
    if (search.trim()) {
      return {
        title: 'No search results',
        description: 'No invited meetings matched your search query.',
      };
    }
    switch (activeTab) {
      case 'open':
        return {
          title: 'No open discussions',
          description:
            'Meetings accepting agenda items, suggestions, or discussion points will appear here.',
        };
      case 'closed':
        return {
          title: 'No closed submission windows',
          description: 'Meetings whose agenda deadlines have closed appear here.',
        };
      case 'past':
        return {
          title: 'No past meetings',
          description: 'Your completed and past invited meetings appear here.',
        };
      default:
        return {
          title: 'No meetings scheduled',
          description: 'You currently have no upcoming meetings scheduled.',
        };
    }
  }, [activeTab, search]);

  return (
    <View style={styles.container}>
      <AppHeader
        title="My Meetings"
        subtitle="Invited sessions & agenda submissions"
        onBack={() => navigation.goBack()}
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Meeting Calendar"
            onPress={() => navigation.navigate('MeetingCalendar')}
            style={styles.calBtn}>
            <Calendar size={18} color={colors.textPrimary} strokeWidth={1.8} />
          </Pressable>
        }
      />

      <View style={styles.controlsWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}>
          {TABS.map(tab => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                onPress={() => setActiveTab(tab.key)}
                style={[styles.tabPill, active && styles.tabPillActive]}>
                <AppText
                  variant="caption"
                  style={active ? styles.tabTextActive : styles.tabText}>
                  {tab.label}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>

        <SearchInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search invited meetings"
        />
      </View>

      {listQuery.isLoading ? (
        <View style={styles.statePad}>
          <LoadingState rows={3} />
        </View>
      ) : listQuery.error ? (
        <View style={styles.statePad}>
          <ErrorState
            message={
              listQuery.error instanceof Error
                ? listQuery.error.message
                : 'Unable to load your meetings.'
            }
            onRetry={listQuery.refetch}
          />
        </View>
      ) : (
        <FlatList
          data={meetings}
          keyExtractor={item => item.id}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: insets.bottom + spacing.xxxl },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={listQuery.isFetching}
              onRefresh={() => {
                listQuery.refetch();
              }}
              tintColor={colors.accentPrimary}
            />
          }
          renderItem={renderCard}
          ListFooterComponent={
            meta?.hasMore ? (
              <AppButton
                label="Load More"
                variant="secondary"
                onPress={() => setLimit(prev => prev + 25)}
                style={styles.loadMoreBtn}
              />
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              title={emptyCopy.title}
              description={emptyCopy.description}
            />
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  calBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.bgSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  controlsWrap: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.sm,
  },
  tabsRow: { gap: spacing.xs },
  tabPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabPillActive: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  tabText: { color: colors.textSecondary, fontWeight: '500' },
  tabTextActive: { color: colors.surface, fontWeight: '600' },
  statePad: { padding: spacing.md },
  listContent: { padding: spacing.md },
  card: { marginBottom: spacing.sm, gap: spacing.xs },
  cardOpen: { marginBottom: spacing.sm, gap: spacing.xs, borderColor: colors.statusApprovedBorder },
  cardBody: { gap: 6 },
  cardActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  actionHalf: { flex: 1 },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  title: { flex: 1, color: colors.textPrimary },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  boldText: { fontWeight: '600' },
  subMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  flexOne: { flex: 1 },
  loadMoreBtn: { marginTop: spacing.sm },
});
