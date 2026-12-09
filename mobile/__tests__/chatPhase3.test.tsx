import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { resolveNotificationNavigation } from '../src/app/navigation/notificationRouting';
import { ReactionBar } from '../src/features/chat/components/ReactionBar';
import { ReplyPreviewBanner } from '../src/features/chat/components/ReplyPreviewBanner';
import {
  useChatNotificationPreferences,
  useDebouncedChatSearch,
  useDeleteMessage,
  useEditMessage,
  useMessageContextJump,
  useReplyDraft,
  useToggleMessageReaction,
} from '../src/features/chat/hooks/useChatQueries';
import {
  applyChatMessageDeletedToCache,
  applyChatMessageEditedToCache,
  applyChatMessageReactionUpdatedToCache,
  isViewingChatConversation,
  joinChatConversation,
  leaveChatConversation,
  resetChatRealtimeState,
} from '../src/features/chat/realtime/chatRealtimeClient';
import { ChatPlaceholderScreen } from '../src/features/chat/screens/ChatPlaceholderScreen';
import { ChatMessage } from '../src/features/chat/types/chatTypes';
import {
  canDeleteChatMessage,
  canEditChatMessage,
  DELETED_MESSAGE_PLACEHOLDER,
} from '../src/features/chat/utils/chatHelpers';
import { ApiClientError, apiClient } from '../src/services/apiClient';
import { extractTapPayload } from '../src/services/fcmService';
import {
  NOTIFICATION_CHANNELS,
  resolveChannelId,
} from '../src/services/nativeNotifications';
import { queryKeys } from '../src/services/queryKeys';
import * as socketClient from '../src/services/socketClient';

const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {
  mode: 'DIRECT',
  conversationId: 'conv-dl-1',
  highlightMessageId: 'msg-dl-1',
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack }),
  useRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('lucide-react-native', () => {
  const ReactLib = require('react');
  return new Proxy(
    {},
    {
      get: (_target, prop) => (props: Record<string, unknown>) =>
        ReactLib.createElement('Icon', { name: String(prop), ...props }),
    },
  );
});

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
}));

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn(async () => 'channel'),
    deleteChannel: jest.fn(async () => {}),
    displayNotification: jest.fn(async () => {}),
    cancelNotification: jest.fn(async () => {}),
    getInitialNotification: jest.fn(async () => null),
    onForegroundEvent: jest.fn(() => jest.fn()),
    setBadgeCount: jest.fn(async () => {}),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
  AndroidVisibility: { PRIVATE: 0, PUBLIC: 1 },
  EventType: { PRESS: 1, ACTION_PRESS: 2 },
}));

jest.mock('@react-native-firebase/messaging', () => ({
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
  getMessaging: jest.fn(() => ({})),
  getToken: jest.fn(async () => 'fcm-token'),
  requestPermission: jest.fn(async () => 1),
  onTokenRefresh: jest.fn(() => jest.fn()),
  onMessage: jest.fn(() => jest.fn()),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  getInitialNotification: jest.fn(async () => null),
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { gcTime: 0, retry: false },
      mutations: { gcTime: 0, retry: false },
    },
  });
}

function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    conversationId: 'conv-1',
    senderId: 'user-1',
    senderType: 'USER',
    messageType: 'TEXT',
    clientMessageId: null,
    content: 'Original message content',
    metadata: null,
    replyToMessageId: null,
    replyTo: null,
    reactions: [],
    sender: {
      id: 'user-1',
      fullName: 'Rahul Dev',
      jobTitle: null,
      role: 'EMPLOYEE',
    },
    deliveryState: 'SENT',
    deliverySummary: null,
    isDeleted: false,
    deletedAt: null,
    deletedById: null,
    editedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function extractText(
  node: ReactTestRenderer.ReactTestRendererJSON | ReactTestRenderer.ReactTestRendererJSON[] | null,
): string {
  if (!node) return '';
  const collect = (item: unknown): string => {
    if (typeof item === 'string' || typeof item === 'number') {
      return String(item);
    }
    if (Array.isArray(item)) {
      return item.map(collect).join(' ');
    }
    if (item && typeof item === 'object' && 'children' in item) {
      return collect((item as { children?: unknown[] }).children);
    }
    return '';
  };
  return collect(node).replace(/\s+/g, ' ').trim();
}

describe('Mobile Chat Phase 3: Replies, Edit/Delete, Reactions, Search, Preferences & Deep Links', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    resetChatRealtimeState();
    mockRouteParams = {
      mode: 'DIRECT',
      conversationId: 'conv-dl-1',
      highlightMessageId: 'msg-dl-1',
    };
  });

  it('enforces edit/delete policies and renders ReplyPreviewBanner and ReactionBar cleanly', async () => {
    const now = Date.now();
    const recentOwn = makeMsg({ createdAt: new Date(now - 5 * 60_000).toISOString() });
    const expiredOwn = makeMsg({ createdAt: new Date(now - 16 * 60_000).toISOString() });
    const otherMsg = makeMsg({ senderId: 'admin-1' });
    const sysMsg = makeMsg({ senderId: null, senderType: 'SYSTEM', messageType: 'SYSTEM_EVENT' });

    expect(canEditChatMessage(recentOwn, 'user-1', now)).toBe(true);
    expect(canEditChatMessage(expiredOwn, 'user-1', now)).toBe(false);
    expect(canEditChatMessage(otherMsg, 'user-1', now)).toBe(false);
    expect(canEditChatMessage(sysMsg, 'user-1', now)).toBe(false);
    expect(canDeleteChatMessage(recentOwn, 'user-1')).toBe(true);
    expect(canDeleteChatMessage(otherMsg, 'user-1')).toBe(false);
    expect(canDeleteChatMessage(sysMsg, 'user-1')).toBe(false);

    const onPress = jest.fn();
    const onCancel = jest.fn();
    const onToggle = jest.fn();

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <>
              <ReplyPreviewBanner
                replyTo={{
                  id: 'p-1',
                  senderId: 'admin-1',
                  senderName: 'Alice Admin',
                  senderType: 'USER',
                  messageType: 'TEXT',
                  isDeleted: true,
                  previewText: 'hidden text',
                }}
                onPress={onPress}
                onCancel={onCancel}
              />
              <ReactionBar
                reactions={[
                  {
                    emoji: '👍',
                    count: 2,
                    users: [
                      { id: 'user-1', fullName: 'Rahul' },
                      { id: 'admin-1', fullName: 'Alice' },
                    ],
                  },
                ]}
                currentUserId="user-1"
                onToggleReaction={onToggle}
              />
            </>
          </SafeAreaProvider>,
        );
      });

      const txt = extractText(renderer.toJSON());
      expect(txt).toContain('Alice Admin');
      expect(txt).toContain(DELETED_MESSAGE_PLACEHOLDER);
      expect(txt).not.toContain('hidden text');
      expect(txt).toContain('👍 2');

      const chip = renderer.root.findAll(
        node =>
          node.props.accessibilityLabel === 'Reaction 👍 2' &&
          typeof node.props.onPress === 'function',
      )[0];
      expect(chip).toBeDefined();
      await act(async () => {
        chip!.props.onPress();
      });
      expect(onToggle).toHaveBeenCalledWith('👍', true);
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
    }
  });

  it('synchronizes real-time edit/delete/reaction socket events and executes search, jump, reply & preference hooks', async () => {
    const qc = makeQueryClient();
    const parent = makeMsg({ id: 'msg-p', content: 'Old text' });
    const childReply = makeMsg({
      id: 'msg-c',
      replyToMessageId: 'msg-p',
      replyTo: {
        id: 'msg-p',
        senderId: 'user-1',
        senderName: 'Rahul Dev',
        senderType: 'USER',
        messageType: 'TEXT',
        isDeleted: false,
        previewText: 'Old text',
      },
    });

    qc.setQueryData(queryKeys.chatConversationMessages('conv-1', {}), {
      messages: [parent, childReply],
      meta: { limit: 30, hasMore: false, nextCursor: null },
    });

    // Socket edit event updates both parent and reply preview
    applyChatMessageEditedToCache(qc, {
      eventId: 'evt-edit-1',
      timestamp: new Date().toISOString(),
      conversationId: 'conv-1',
      message: makeMsg({ id: 'msg-p', content: 'Updated text', editedAt: new Date().toISOString() }),
    });

    let cached = qc.getQueryData<{ messages: ChatMessage[] }>(
      queryKeys.chatConversationMessages('conv-1', {}),
    )!;
    expect(cached.messages[0].content).toBe('Updated text');
    expect(cached.messages[1].replyTo?.previewText).toBe('Updated text');

    // Socket reaction update applies cleanly
    applyChatMessageReactionUpdatedToCache(qc, {
      eventId: 'evt-react-1',
      timestamp: new Date().toISOString(),
      conversationId: 'conv-1',
      messageId: 'msg-p',
      reactions: [{ emoji: '🔥', count: 1, users: [{ id: 'admin-1', fullName: 'Alice' }] }],
    });
    cached = qc.getQueryData<{ messages: ChatMessage[] }>(
      queryKeys.chatConversationMessages('conv-1', {}),
    )!;
    expect(cached.messages[0].reactions?.[0].emoji).toBe('🔥');

    // Socket delete event masks message + child reply preview
    applyChatMessageDeletedToCache(qc, {
      eventId: 'evt-del-1',
      timestamp: new Date().toISOString(),
      conversationId: 'conv-1',
      messageId: 'msg-p',
      deletedAt: new Date().toISOString(),
      deletedById: 'user-1',
    });
    cached = qc.getQueryData<{ messages: ChatMessage[] }>(
      queryKeys.chatConversationMessages('conv-1', {}),
    )!;
    expect(cached.messages[0].isDeleted).toBe(true);
    expect(cached.messages[0].content).toBe(DELETED_MESSAGE_PLACEHOLDER);
    expect(cached.messages[1].replyTo?.isDeleted).toBe(true);
    expect(cached.messages[1].replyTo?.previewText).toBe(DELETED_MESSAGE_PLACEHOLDER);

    // Hook mutations & debounced search & notification preferences
    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/conversations/search') {
        return {
          data: {
            success: true,
            data: {
              results: [
                {
                  id: 'msg-hit-1',
                  conversationId: 'conv-1',
                  conversationType: 'DIRECT',
                  taskId: null,
                  conversationTitle: 'Alice Admin',
                  sender: { id: 'admin-1', fullName: 'Alice Admin', jobTitle: null, role: 'ADMIN' },
                  senderType: 'USER',
                  messageType: 'TEXT',
                  preview: 'Release ready',
                  replyTo: null,
                  createdAt: new Date().toISOString(),
                },
              ],
            },
            meta: { limit: 20, hasMore: false, nextCursor: null },
          },
        };
      }
      if (url === '/settings/notifications') {
        return {
          data: {
            success: true,
            data: {
              preferences: {
                pushEnabled: true,
                emailEnabled: true,
                deadlineReminders: true,
                buzzerEnabled: true,
                chatDirectPushEnabled: true,
                chatTaskPushEnabled: true,
                chatMuteActiveConversation: true,
              },
            },
          },
        };
      }
      if (url === '/conversations/conv-1/messages') {
        return {
          data: {
            success: true,
            data: { messages: [makeMsg({ id: 'msg-hit-1', content: 'Release ready' })] },
            meta: { limit: 30, hasMore: false, nextCursor: null },
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const patchSpy = jest.spyOn(apiClient, 'patch').mockResolvedValue({
      data: {
        success: true,
        data: {
          message: makeMsg({ id: 'msg-hit-1', content: 'Edited hook' }),
          preferences: {
            pushEnabled: true,
            emailEnabled: true,
            deadlineReminders: true,
            buzzerEnabled: true,
            chatDirectPushEnabled: false,
            chatTaskPushEnabled: true,
            chatMuteActiveConversation: true,
          },
        },
      },
    });
    jest.spyOn(apiClient, 'delete').mockResolvedValue({
      data: {
        success: true,
        data: { message: makeMsg({ id: 'msg-hit-1', isDeleted: true }) },
      },
    });
    jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          messageId: 'msg-hit-1',
          reactions: [{ emoji: '👍', count: 1, users: [{ id: 'user-1', fullName: 'Rahul' }] }],
        },
      },
    });

    let probeApi!: {
      search: ReturnType<typeof useDebouncedChatSearch>;
      reply: ReturnType<typeof useReplyDraft>;
      edit: ReturnType<typeof useEditMessage>;
      del: ReturnType<typeof useDeleteMessage>;
      react: ReturnType<typeof useToggleMessageReaction>;
      jump: ReturnType<typeof useMessageContextJump>;
      prefs: ReturnType<typeof useChatNotificationPreferences>;
    };

    function Probe() {
      const search = useDebouncedChatSearch('conv-1', 20);
      const reply = useReplyDraft();
      const edit = useEditMessage('conv-1');
      const del = useDeleteMessage('conv-1');
      const react = useToggleMessageReaction('conv-1');
      const jump = useMessageContextJump('conv-1');
      const prefs = useChatNotificationPreferences();

      probeApi = { search, reply, edit, del, react, jump, prefs };
      return (
        <Text>
          {`hits:${search.query.data?.results.length ?? 0}|reply:${reply.replyingTo?.id ?? 'none'}|directPush:${String(prefs.prefsQuery.data?.chatDirectPushEnabled)}`}
        </Text>
      );
    }

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <QueryClientProvider client={qc}>
              <Probe />
            </QueryClientProvider>
          </SafeAreaProvider>,
        );
      });

      await act(async () => {
        probeApi.reply.startReplyFromMessage(parent);
        probeApi.search.setSearchInput('Release');
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 150));
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });

      expect(extractText(renderer.toJSON())).toContain('hits:1|reply:msg-p');

      await act(async () => {
        probeApi.reply.cancelReply();
        await probeApi.edit.mutateAsync({ messageId: 'msg-hit-1', content: 'Edited hook' });
        await probeApi.del.mutateAsync('msg-hit-1');
        await probeApi.react.mutateAsync({ messageId: 'msg-hit-1', emoji: '👍', reacted: false });
        await probeApi.jump.mutateAsync('msg-hit-1');
        await probeApi.prefs.updateMutation.mutateAsync({ chatDirectPushEnabled: false });
      });

      expect(patchSpy).toHaveBeenCalledWith('/settings/notifications', {
        chatDirectPushEnabled: false,
      });
      expect(extractText(renderer.toJSON())).toContain('reply:none|directPush:false');
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      qc.clear();
    }
  });

  it('handles FCM channel resolution, notification deep linking across cold-start/revoked states, and active viewing suppression', async () => {
    expect(resolveChannelId('CHAT_DIRECT_MESSAGE')).toBe(
      NOTIFICATION_CHANNELS.CHAT_MESSAGES,
    );
    expect(resolveChannelId('CHAT_MESSAGE_REPLY')).toBe(
      NOTIFICATION_CHANNELS.CHAT_MESSAGES,
    );

    const payload = extractTapPayload({
      eventType: 'CHAT_TASK_MESSAGE',
      conversationId: 'conv-task-1',
      messageId: 'msg-task-9',
      conversationType: 'TASK',
      taskId: 'task-1',
      targetScreen: 'ChatThread',
    });
    expect(payload).toMatchObject({
      conversationId: 'conv-task-1',
      messageId: 'msg-task-9',
      conversationType: 'TASK',
      taskId: 'task-1',
    });

    // Cold-start before hydration -> returns null until auth ready
    expect(
      resolveNotificationNavigation(payload, {
        isHydrated: false,
        isAuthenticated: false,
        user: null,
      }),
    ).toBeNull();

    // Authenticated user navigates cleanly to TaskDiscussion with deep-link params
    expect(
      resolveNotificationNavigation(payload, {
        isHydrated: true,
        isAuthenticated: true,
        user: {
          id: 'emp-1',
          fullName: 'Rahul',
          email: 'r@t.co',
          role: 'EMPLOYEE',
          mustChangePassword: false,
        },
      }),
    ).toEqual({
      screen: 'TaskDiscussion',
      params: {
        conversationId: 'conv-task-1',
        taskId: 'task-1',
        highlightMessageId: 'msg-task-9',
      },
    });

    // Active conversation viewing state tracks join/leave cleanly
    jest.spyOn(socketClient, 'getSocketInstance').mockReturnValue(null);
    joinChatConversation('conv-task-1');
    expect(isViewingChatConversation('conv-task-1')).toBe(true);
    leaveChatConversation('conv-task-1');
    expect(isViewingChatConversation('conv-task-1')).toBe(false);

    // Revoked/unauthorized deep link displays safe message and exposes zero private content
    const qc = makeQueryClient();
    jest.spyOn(apiClient, 'get').mockRejectedValue(
      new ApiClientError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'You no longer have access',
        isNetworkError: false,
      }),
    );

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <QueryClientProvider client={qc}>
              <ChatPlaceholderScreen />
            </QueryClientProvider>
          </SafeAreaProvider>,
        );
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });
      expect(extractText(renderer.toJSON())).toContain('Access Unavailable');
      expect(extractText(renderer.toJSON())).toContain(
        'You no longer have permission to view this conversation.',
      );
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      qc.clear();
    }
  });
});
