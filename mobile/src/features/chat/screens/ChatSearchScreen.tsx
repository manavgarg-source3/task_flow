import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { CornerDownRight, MessageSquare } from 'lucide-react-native';
import {
  AppHeader,
  AppText,
  ErrorState,
  SearchInput,
} from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { ChatEmptyState } from '../components/ChatEmptyState';
import { useDebouncedChatSearch } from '../hooks/useChatQueries';
import { ChatSearchResultItem } from '../types/chatTypes';
import { formatConversationTimestamp } from '../utils/chatHelpers';

type ChatSearchRoute = RouteProp<
  {
    ChatSearch:
      | { conversationId?: string; conversationTitle?: string }
      | undefined;
  },
  'ChatSearch'
>;

export const ChatSearchScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<ChatSearchRoute>();
  const conversationId = route.params?.conversationId;
  const conversationTitle = route.params?.conversationTitle;

  const { searchInput, setSearchInput, debouncedQuery, query } =
    useDebouncedChatSearch(conversationId, 300);

  const results = query.data?.results ?? [];

  const handleOpenResult = (item: ChatSearchResultItem) => {
    if (item.conversationType === 'TASK') {
      navigation.navigate('TaskDiscussion', {
        conversationId: item.conversationId,
        taskId: item.taskId ?? undefined,
        title: item.conversationTitle,
        highlightMessageId: item.id,
      });
      return;
    }

    navigation.navigate('DirectChat', {
      conversationId: item.conversationId,
      recipientName: item.conversationTitle,
      highlightMessageId: item.id,
    });
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Search Messages"
        subtitle={
          conversationTitle
            ? `In ${conversationTitle}`
            : 'Across your authorized conversations'
        }
        onBack={() => navigation.goBack()}
      />

      <View style={styles.searchBarWrap}>
        <SearchInput
          value={searchInput}
          onChangeText={setSearchInput}
          placeholder="Search message text (min 2 chars)..."
        />
      </View>

      {searchInput.trim().length < 2 ? (
        <ChatEmptyState
          variant="search"
          title="Search your conversations"
          message="Type at least 2 characters to search messages in your authorized direct chats and task discussions."
        />
      ) : query.isLoading || query.isFetching ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.accentPrimary} />
          <AppText variant="caption" color="textSecondary">
            Searching messages...
          </AppText>
        </View>
      ) : query.isError ? (
        <ErrorState
          title="Search failed"
          message="Unable to search messages right now. Please try again."
          onRetry={() => query.refetch()}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={item => item.id}
          contentContainerStyle={
            results.length === 0 ? styles.emptyContainer : styles.listContent
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Message from ${item.sender?.fullName ?? 'System'} in ${item.conversationTitle}: ${item.preview}`}
              onPress={() => handleOpenResult(item)}
              style={({ pressed }) => [
                styles.resultCard,
                pressed && styles.resultCardPressed,
              ]}>
              <View style={styles.resultTop}>
                <View style={styles.titleWrap}>
                  <MessageSquare
                    size={13}
                    color={colors.accentPrimary}
                    strokeWidth={1.75}
                  />
                  <AppText
                    variant="micro"
                    color="accentPrimary"
                    numberOfLines={1}
                    style={styles.convTitle}>
                    {item.conversationTitle}
                  </AppText>
                </View>
                <AppText variant="micro" color="textSecondary">
                  {formatConversationTimestamp(item.createdAt)}
                </AppText>
              </View>

              <AppText variant="bodyMedium" numberOfLines={1}>
                {item.senderType === 'SYSTEM'
                  ? 'System Task Event'
                  : item.sender?.fullName ?? 'Participant'}
              </AppText>

              {item.replyTo ? (
                <View style={styles.replyMeta}>
                  <CornerDownRight
                    size={11}
                    color={colors.textSecondary}
                    strokeWidth={1.75}
                  />
                  <AppText
                    variant="micro"
                    color="textSecondary"
                    numberOfLines={1}>
                    {`${item.replyTo.senderName}: ${item.replyTo.previewText}`}
                  </AppText>
                </View>
              ) : null}

              <AppText
                variant="body"
                color="textSecondary"
                numberOfLines={2}
                style={styles.preview}>
                {item.preview}
              </AppText>
            </Pressable>
          )}
          ListEmptyComponent={
            <ChatEmptyState
              variant="search"
              title="No matching messages"
              message={`No messages matched "${debouncedQuery}". Deleted messages are excluded from search.`}
            />
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  searchBarWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  loadingWrap: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  resultCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  resultCardPressed: {
    backgroundColor: colors.bgSecondary,
  },
  resultTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    gap: spacing.sm,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  convTitle: {
    fontWeight: '600',
    flex: 1,
  },
  replyMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  preview: {
    marginTop: 4,
  },
});
