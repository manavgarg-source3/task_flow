import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { Plus, Search, WifiOff, X } from 'lucide-react-native';
import {
  AppHeader,
  AppText,
  Avatar,
  ErrorState,
  FilterChips,
  SearchInput,
} from '../../../components';
import { useAppSelector } from '../../../app/store';
import { useSocketConnectionState } from '../../../services/socketClient';
import { colors, radius, shadows, spacing, touchTarget } from '../../../theme';
import { ChatEmptyState } from '../components/ChatEmptyState';
import { ChatLoadingState } from '../components/ChatLoadingState';
import { ChatPresenceIndicator } from '../components/ChatPresenceIndicator';
import { ConversationListItem } from '../components/ConversationListItem';
import {
  useConversations,
  useCreateDirectConversation,
  useDirectChatContacts,
} from '../hooks/useChatQueries';
import { ChatConversation, ChatParticipantProfile } from '../types/chatTypes';
import { formatConversationDisplayTitle } from '../utils/chatHelpers';

export type InboxFilterKey = 'ALL' | 'UNREAD' | 'DIRECT' | 'TASK';

type ChatInboxRoute = RouteProp<
  { ChatInbox: { initialFilter?: InboxFilterKey } | undefined },
  'ChatInbox'
>;

export const ChatInboxScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<ChatInboxRoute>();
  const user = useAppSelector(state => state.auth.user);
  const socketState = useSocketConnectionState();

  const [filter, setFilter] = useState<InboxFilterKey>(
    route.params?.initialFilter ?? 'ALL',
  );
  const [searchText, setSearchText] = useState('');
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);

  const queryParams = useMemo(() => {
    const trimmed = searchText.trim();
    return {
      ...(filter === 'DIRECT' || filter === 'TASK' ? { type: filter } : {}),
      ...(filter === 'UNREAD' ? { unreadOnly: true } : {}),
      ...(trimmed ? { search: trimmed } : {}),
      limit: 30,
    };
  }, [filter, searchText]);

  const conversationsQuery = useConversations(queryParams);
  const contactsQuery = useDirectChatContacts(newChatModalOpen);
  const createDirectMutation = useCreateDirectConversation();

  const conversations = useMemo(
    () => conversationsQuery.data?.conversations ?? [],
    [conversationsQuery.data?.conversations],
  );

  const filterOptions = useMemo(
    () => [
      { key: 'ALL' as const, label: 'All' },
      { key: 'UNREAD' as const, label: 'Unread' },
      { key: 'DIRECT' as const, label: 'Direct' },
      { key: 'TASK' as const, label: 'Tasks' },
    ],
    [],
  );

  const handleOpenConversation = (conversation: ChatConversation) => {
    if (conversation.type === 'TASK') {
      navigation.navigate('TaskDiscussion', {
        conversationId: conversation.id,
        taskId: conversation.taskId ?? undefined,
        title: formatConversationDisplayTitle(conversation),
      });
      return;
    }

    navigation.navigate('DirectChat', {
      conversationId: conversation.id,
      recipientId: conversation.otherParticipant?.id,
      recipientName: conversation.otherParticipant?.fullName,
    });
  };

  const handleStartDirectWithContact = async (
    contact: ChatParticipantProfile,
  ) => {
    try {
      const payload =
        user?.role === 'ADMIN'
          ? { employeeId: contact.id }
          : { adminId: contact.id };
      const conversation = await createDirectMutation.mutateAsync(payload);
      setNewChatModalOpen(false);
      navigation.navigate('DirectChat', {
        conversationId: conversation.id,
        recipientId: contact.id,
        recipientName: contact.fullName,
      });
    } catch {
      // Inline error handled below in modal
    }
  };

  const showReconnecting =
    socketState === 'reconnecting' || socketState === 'disconnected';

  return (
    <View style={styles.root}>
      <AppHeader
        title="Messages"
        subtitle={
          user?.role === 'ADMIN'
            ? 'Direct & Task Discussions'
            : 'Admin & Assigned Tasks'
        }
        onBack={() => navigation.goBack()}
        rightAction={
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search messages"
              onPress={() => navigation.navigate('ChatSearch')}
              style={styles.iconBtn}>
              <Search size={18} color={colors.textPrimary} strokeWidth={1.75} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Start direct message"
              onPress={() => setNewChatModalOpen(true)}
              style={styles.primaryIconBtn}>
              <Plus size={19} color={colors.surface} strokeWidth={2} />
            </Pressable>
          </View>
        }
      />

      {showReconnecting ? (
        <View style={styles.offlineStrip}>
          <WifiOff size={13} color={colors.warning} strokeWidth={1.75} />
          <AppText variant="micro" color="textSecondary">
            {socketState === 'reconnecting'
              ? 'Reconnecting real-time updates...'
              : 'Live connection offline · Pull down to refresh'}
          </AppText>
        </View>
      ) : null}

      <View style={styles.controls}>
        <SearchInput
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Filter conversations..."
        />
        <View style={styles.chipsWrap}>
          <FilterChips
            options={filterOptions}
            selected={filter}
            onSelect={setFilter}
          />
        </View>
      </View>

      {conversationsQuery.isLoading && conversations.length === 0 ? (
        <ChatLoadingState mode="inbox" />
      ) : conversationsQuery.isError && conversations.length === 0 ? (
        <ErrorState
          title="Unable to load messages"
          message="Check your network connection and try again."
          onRetry={() => conversationsQuery.refetch()}
        />
      ) : (
        <FlatList
          data={conversations}
          keyExtractor={item => item.id}
          contentContainerStyle={
            conversations.length === 0
              ? styles.emptyListContent
              : styles.listContent
          }
          refreshControl={
            <RefreshControl
              refreshing={conversationsQuery.isRefetching}
              onRefresh={() => {
                conversationsQuery.refetch();
              }}
              tintColor={colors.accentPrimary}
            />
          }
          renderItem={({ item }) => (
            <ConversationListItem
              conversation={item}
              onPress={handleOpenConversation}
            />
          )}
          ListEmptyComponent={
            <ChatEmptyState
              variant={filter === 'ALL' && !searchText.trim() ? 'inbox' : 'filtered'}
              title={
                searchText.trim()
                  ? 'No matching conversations'
                  : filter === 'UNREAD'
                    ? 'All caught up'
                    : 'No conversations yet'
              }
              message={
                searchText.trim()
                  ? 'Try another name or task keyword, or search full message history.'
                  : filter === 'UNREAD'
                    ? 'You have no unread messages across your conversations.'
                    : user?.role === 'ADMIN'
                      ? 'Message an employee or open any task discussion to collaborate.'
                      : 'Start a direct chat with your admin or discuss an assigned task.'
              }
              actionLabel={
                searchText.trim()
                  ? 'Search Messages'
                  : filter !== 'ALL'
                    ? 'Show All'
                    : 'New Direct Message'
              }
              onAction={() => {
                if (searchText.trim()) {
                  navigation.navigate('ChatSearch');
                } else if (filter !== 'ALL') {
                  setFilter('ALL');
                } else {
                  setNewChatModalOpen(true);
                }
              }}
            />
          }
        />
      )}

      <Modal
        visible={newChatModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setNewChatModalOpen(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setNewChatModalOpen(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <View>
                <AppText variant="h2">
                  {user?.role === 'ADMIN' ? 'Message Employee' : 'Message Admin'}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Select a contact in your organization
                </AppText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close contact picker"
                hitSlop={8}
                onPress={() => setNewChatModalOpen(false)}>
                <X size={18} color={colors.textSecondary} strokeWidth={1.75} />
              </Pressable>
            </View>

            {createDirectMutation.isError ? (
              <AppText variant="caption" color="error" style={styles.modalError}>
                Could not open direct conversation. Please try again.
              </AppText>
            ) : null}

            {contactsQuery.isLoading ? (
              <View style={styles.modalLoading}>
                <ActivityIndicator color={colors.accentPrimary} />
              </View>
            ) : contactsQuery.isError ? (
              <ErrorState
                title="Contacts unavailable"
                message="Could not fetch contacts right now."
                onRetry={() => contactsQuery.refetch()}
              />
            ) : (contactsQuery.data ?? []).length === 0 ? (
              <ChatEmptyState
                variant="filtered"
                title="No contacts available"
                message="There are currently no active messaging contacts in your organization."
              />
            ) : (
              <FlatList
                data={contactsQuery.data ?? []}
                keyExtractor={c => c.id}
                style={styles.contactList}
                renderItem={({ item }) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Start chat with ${item.fullName}`}
                    disabled={createDirectMutation.isPending}
                    onPress={() => handleStartDirectWithContact(item)}
                    style={({ pressed }) => [
                      styles.contactRow,
                      pressed && styles.contactRowPressed,
                    ]}>
                    <Avatar
                      name={item.fullName}
                      size={40}
                      tone={item.role === 'ADMIN' ? 'terracotta' : 'sage'}
                    />
                    <View style={styles.contactInfo}>
                      <AppText variant="bodyMedium" numberOfLines={1}>
                        {item.fullName}
                      </AppText>
                      <ChatPresenceIndicator
                        isOnline={item.isOnline}
                        lastSeenAt={item.lastSeenAt}
                        labelPrefix={
                          item.jobTitle ??
                          (item.role === 'ADMIN' ? 'Admin' : 'Employee')
                        }
                      />
                    </View>
                  </Pressable>
                )}
              />
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  iconBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryIconBtn: {
    width: touchTarget.minHeight,
    height: touchTarget.minHeight,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgSecondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  controls: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  chipsWrap: {
    marginTop: spacing.xs,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxl,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    maxHeight: '72%',
    ...shadows.sheet,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalError: {
    marginBottom: spacing.xs,
  },
  modalLoading: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
  },
  contactList: {
    maxHeight: 360,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.sm,
    gap: spacing.sm,
  },
  contactRowPressed: {
    backgroundColor: colors.bgSecondary,
  },
  contactInfo: {
    flex: 1,
  },
});
