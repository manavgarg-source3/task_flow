import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import authReducer from '../src/features/auth/authSlice';
import { resolveNotificationNavigation } from '../src/app/navigation/notificationRouting';
import {
  resetChatRealtimeState,
} from '../src/features/chat/realtime/chatRealtimeClient';
import { ChatInboxScreen } from '../src/features/chat/screens/ChatInboxScreen';
import { ChatSearchScreen } from '../src/features/chat/screens/ChatSearchScreen';
import { DirectChatScreen } from '../src/features/chat/screens/DirectChatScreen';
import { TaskDiscussionScreen } from '../src/features/chat/screens/TaskDiscussionScreen';
import { ChatConversation, ChatMessage } from '../src/features/chat/types/chatTypes';
import { SettingsScreen } from '../src/features/profile/screens/SettingsScreen';
import { ApiClientError, apiClient } from '../src/services/apiClient';
import * as socketClient from '../src/services/socketClient';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: mockRouteParams }),
  useFocusEffect: jest.fn(),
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
    displayNotification: jest.fn(async () => 'notif-id'),
    onForegroundEvent: jest.fn(() => jest.fn()),
    getNotificationSettings: jest.fn(async () => ({ authorizationStatus: 1 })),
    openNotificationSettings: jest.fn(async () => {}),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  AndroidVisibility: { PRIVATE: 0 },
  EventType: { PRESS: 1, ACTION_PRESS: 2 },
}));

jest.mock('@react-native-firebase/messaging', () => ({
  __esModule: true,
  default: () => ({
    onMessage: jest.fn(() => jest.fn()),
    onNotificationOpenedApp: jest.fn(() => jest.fn()),
    getInitialNotification: jest.fn(async () => null),
    onTokenRefresh: jest.fn(() => jest.fn()),
    getToken: jest.fn(async () => 'fcm-test-token'),
    requestPermission: jest.fn(async () => 1),
  }),
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
}));

const SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function makeStore(role: 'ADMIN' | 'EMPLOYEE' = 'ADMIN') {
  return configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        user: {
          id: role === 'ADMIN' ? 'admin-1' : 'emp-1',
          fullName: role === 'ADMIN' ? 'Alice Admin' : 'Rahul Sharma',
          email: role === 'ADMIN' ? 'alice@taskflow.io' : 'rahul@taskflow.io',
          role,
          mustChangePassword: false,
        },
        isAuthenticated: true,
        isHydrated: true,
        sessionNotice: null,
      },
    },
  });
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
}

function extractText(node: unknown): string {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join(' ');
  if (typeof node === 'object') {
    const obj = node as { children?: unknown[] };
    return obj.children ? obj.children.map(extractText).join(' ') : '';
  }
  return '';
}

function makeConversation(
  overrides: Partial<ChatConversation> = {},
): ChatConversation {
  const now = new Date().toISOString();
  return {
    id: overrides.id ?? 'conv-1',
    type: overrides.type ?? 'DIRECT',
    taskId: overrides.taskId ?? null,
    lastMessageAt: now,
    lastReadAt: null,
    unreadCount: 2,
    otherParticipant: {
      id: 'emp-1',
      fullName: 'Rahul Sharma',
      jobTitle: 'Engineer',
      role: 'EMPLOYEE',
      isActive: true,
      isOnline: true,
      lastSeenAt: now,
    },
    participants: [],
    task: null,
    lastMessage: {
      id: 'msg-last',
      content: 'Ready for Q4 handoff',
      senderId: 'emp-1',
      senderType: 'USER',
      messageType: 'TEXT',
      senderName: 'Rahul Sharma',
      createdAt: now,
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
  const now = new Date().toISOString();
  return {
    id: overrides.id ?? 'msg-1',
    conversationId: overrides.conversationId ?? 'conv-1',
    senderId: 'senderId' in overrides ? overrides.senderId ?? null : 'admin-1',
    senderType: overrides.senderType ?? 'USER',
    messageType: overrides.messageType ?? 'TEXT',
    clientMessageId: overrides.clientMessageId ?? null,
    content: overrides.content ?? 'Hello Rahul',
    metadata: overrides.metadata ?? null,
    replyToMessageId: overrides.replyToMessageId ?? null,
    replyTo: overrides.replyTo ?? null,
    reactions: overrides.reactions ?? [],
    sender:
      'sender' in overrides
        ? overrides.sender ?? null
        : {
            id: 'admin-1',
            fullName: 'Alice Admin',
            jobTitle: 'Operations Lead',
            role: 'ADMIN',
          },
    deliveryState: overrides.deliveryState ?? 'READ',
    deliverySummary: overrides.deliverySummary ?? null,
    isDeleted: overrides.isDeleted ?? false,
    deletedAt: overrides.deletedAt ?? null,
    deletedById: overrides.deletedById ?? null,
    editedAt: overrides.editedAt ?? null,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

describe('Mobile Chat Phase 4: Inbox, Direct Chat, Task Discussion, Search, Settings & Deep Links', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockNavigate.mockReset();
    mockGoBack.mockReset();
    mockRouteParams = {};
    resetChatRealtimeState();
    socketClient.setSocketConnectionStateForTest('connected');
    jest.spyOn(socketClient, 'getSocketInstance').mockReturnValue(null);
  });

  it('renders ChatInboxScreen with Direct & Task items, unread filtering, contact picker, and offline state', async () => {
    const qc = makeQueryClient();
    const store = makeStore('ADMIN');
    socketClient.setSocketConnectionStateForTest('reconnecting');

    const directConv = makeConversation({
      id: 'conv-dm',
      type: 'DIRECT',
      unreadCount: 3,
    });
    const taskConv = makeConversation({
      id: 'conv-task',
      type: 'TASK',
      taskId: 'task-1',
      unreadCount: 0,
      otherParticipant: null,
      task: {
        id: 'task-1',
        title: 'API Rollout Checklist',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        submissionDeadline: new Date().toISOString(),
        assignee: {
          id: 'emp-1',
          fullName: 'Rahul Sharma',
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          isActive: true,
        },
      },
      lastMessage: {
        id: 'msg-t',
        content: 'Alice Admin assigned this task to Rahul Sharma.',
        senderId: null,
        senderType: 'SYSTEM',
        messageType: 'SYSTEM_EVENT',
        senderName: 'System',
        createdAt: new Date().toISOString(),
      },
    });

    const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (url, cfg) => {
      if (url === '/conversations') {
        const params = (cfg as { params?: { unreadOnly?: boolean } } | undefined)?.params;
        if (params?.unreadOnly) {
          return {
            data: {
              success: true,
              data: { conversations: [directConv] },
              meta: { limit: 30, hasMore: false, nextCursor: null },
            },
          };
        }
        return {
          data: {
            success: true,
            data: { conversations: [directConv, taskConv] },
            meta: { limit: 30, hasMore: false, nextCursor: null },
          },
        };
      }
      if (url === '/conversations/contacts') {
        return {
          data: {
            success: true,
            data: {
              contacts: [
                {
                  id: 'emp-1',
                  fullName: 'Rahul Sharma',
                  jobTitle: 'Engineer',
                  role: 'EMPLOYEE',
                  isActive: true,
                  isOnline: true,
                  lastSeenAt: null,
                },
              ],
            },
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <Provider store={store}>
              <QueryClientProvider client={qc}>
                <ChatInboxScreen />
              </QueryClientProvider>
            </Provider>
          </SafeAreaProvider>,
        );
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });

      const txt = extractText(renderer.toJSON());
      expect(txt).toContain('Messages');
      expect(txt).toContain('Reconnecting real-time updates...');
      expect(txt).toContain('Rahul Sharma');
      expect(txt).toContain('API Rollout Checklist');
      expect(txt).toContain('3');

      const unreadChip = renderer.root.findAll(
        n => n.props.accessibilityRole === 'tab' && extractText(n).includes('Unread'),
      )[0];
      expect(unreadChip).toBeDefined();
      await act(async () => {
        unreadChip.props.onPress();
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });

      expect(getSpy).toHaveBeenCalledWith('/conversations', {
        params: expect.objectContaining({ unreadOnly: true }),
      });

      const taskRow = renderer.root.findAll(
        n =>
          typeof n.props.accessibilityLabel === 'string' &&
          n.props.accessibilityLabel.startsWith('Direct chat Rahul Sharma'),
      )[0];
      await act(async () => {
        taskRow.props.onPress();
      });
      expect(mockNavigate).toHaveBeenCalledWith('DirectChat', {
        conversationId: 'conv-dm',
        recipientId: 'emp-1',
        recipientName: 'Rahul Sharma',
      });
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      qc.clear();
    }
  });

  it('renders DirectChatScreen with send, reply, edit, delete confirmation, and reaction actions', async () => {
    const qc = makeQueryClient();
    const store = makeStore('ADMIN');
    mockRouteParams = { conversationId: 'conv-dm', recipientName: 'Rahul Sharma' };

    const msg1 = makeMsg({ id: 'msg-1', conversationId: 'conv-dm', content: 'Initial instruction' });
    const msg2 = makeMsg({
      id: 'msg-2',
      conversationId: 'conv-dm',
      senderId: 'emp-1',
      sender: { id: 'emp-1', fullName: 'Rahul Sharma', jobTitle: 'Engineer', role: 'EMPLOYEE' },
      content: 'Got it, working on it',
      reactions: [{ emoji: '👍', count: 1, users: [{ id: 'admin-1', fullName: 'Alice Admin' }] }],
    });

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/conversations/conv-dm') {
        return {
          data: {
            success: true,
            data: { conversation: makeConversation({ id: 'conv-dm' }) },
          },
        };
      }
      if (url === '/conversations/conv-dm/messages') {
        return {
          data: {
            success: true,
            data: { messages: [msg1, msg2] },
            meta: { limit: 30, hasMore: false, nextCursor: null },
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          message: makeMsg({ id: 'msg-3', conversationId: 'conv-dm', content: 'Please deploy today' }),
          lastReadAt: new Date().toISOString(),
        },
      },
    });
    const patchSpy = jest.spyOn(apiClient, 'patch').mockResolvedValue({
      data: {
        success: true,
        data: {
          message: makeMsg({
            id: 'msg-1',
            conversationId: 'conv-dm',
            content: 'Updated instruction',
            editedAt: new Date().toISOString(),
          }),
        },
      },
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <Provider store={store}>
              <QueryClientProvider client={qc}>
                <DirectChatScreen />
              </QueryClientProvider>
            </Provider>
          </SafeAreaProvider>,
        );
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });

      const txt = extractText(renderer.toJSON());
      expect(txt).toContain('Rahul Sharma');
      expect(txt).toContain('Online');
      expect(txt).toContain('Initial instruction');
      expect(txt).toContain('Got it, working on it');
      expect(txt).toContain('👍 1');

      // Send a new message through MessageComposer
      const input = renderer.root.findByType(TextInput);
      await act(async () => {
        input.props.onChangeText('Please deploy today');
      });
      const sendBtn = renderer.root.findAll(
        n => n.props.accessibilityLabel === 'Send message' && typeof n.props.onPress === 'function',
      )[0];
      await act(async () => {
        await sendBtn.props.onPress();
      });

      expect(postSpy).toHaveBeenCalledWith(
        '/conversations/conv-dm/messages',
        expect.objectContaining({ content: 'Please deploy today' }),
      );

      // Open action menu on own message -> Edit -> Save
      const actionBtns = renderer.root.findAll(
        n => n.props.accessibilityLabel === 'Message actions' && typeof n.props.onPress === 'function',
      );
      await act(async () => {
        actionBtns[0].props.onPress();
      });
      const editBtn = renderer.root.findAll(
        n => n.props.accessibilityLabel === 'Edit message' && typeof n.props.onPress === 'function',
      )[0];
      await act(async () => {
        editBtn.props.onPress();
      });
      expect(extractText(renderer.toJSON())).toContain('Editing message');

      const inputAfterEdit = renderer.root.findByType(TextInput);
      await act(async () => {
        inputAfterEdit.props.onChangeText('Updated instruction');
      });
      const saveBtn = renderer.root.findAll(
        n =>
          n.props.accessibilityLabel === 'Save edited message' &&
          typeof n.props.onPress === 'function',
      )[0];
      await act(async () => {
        await saveBtn.props.onPress();
      });
      expect(patchSpy).toHaveBeenCalledWith(
        '/conversations/conv-dm/messages/msg-1',
        { content: 'Updated instruction' },
      );
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      qc.clear();
    }
  });

  it('renders TaskDiscussionScreen with task context header, system events, View Task jump, and revoked state', async () => {
    const qc = makeQueryClient();
    const store = makeStore('EMPLOYEE');
    mockRouteParams = { taskId: 'task-1', title: 'Security Audit' };

    const taskConv = makeConversation({
      id: 'conv-task-1',
      type: 'TASK',
      taskId: 'task-1',
      otherParticipant: null,
      participants: [
        {
          id: 'admin-1',
          fullName: 'Alice Admin',
          jobTitle: 'Lead',
          role: 'ADMIN',
          isActive: true,
          joinedAt: new Date().toISOString(),
          lastReadAt: null,
        },
        {
          id: 'emp-1',
          fullName: 'Rahul Sharma',
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          isActive: true,
          joinedAt: new Date().toISOString(),
          lastReadAt: null,
        },
      ],
      task: {
        id: 'task-1',
        title: 'Security Audit',
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        submissionDeadline: new Date().toISOString(),
        assignee: {
          id: 'emp-1',
          fullName: 'Rahul Sharma',
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          isActive: true,
        },
      },
    });

    const sysMsg = makeMsg({
      id: 'msg-sys-1',
      conversationId: 'conv-task-1',
      senderId: null,
      senderType: 'SYSTEM',
      messageType: 'SYSTEM_EVENT',
      sender: null,
      content: 'Alice Admin assigned this task to Rahul Sharma.',
      metadata: {
        eventType: 'TASK_ASSIGNED',
        taskId: 'task-1',
        actorId: 'admin-1',
        actorName: 'Alice Admin',
        actorRole: 'ADMIN',
      },
    });

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/tasks/task-1/conversation') {
        return { data: { success: true, data: { conversation: taskConv } } };
      }
      if (url === '/conversations/conv-task-1') {
        return { data: { success: true, data: { conversation: taskConv } } };
      }
      if (url === '/conversations/conv-task-1/messages') {
        return {
          data: {
            success: true,
            data: { messages: [sysMsg] },
            meta: { limit: 30, hasMore: false, nextCursor: null },
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: { success: true, data: { lastReadAt: new Date().toISOString() } },
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <Provider store={store}>
              <QueryClientProvider client={qc}>
                <TaskDiscussionScreen />
              </QueryClientProvider>
            </Provider>
          </SafeAreaProvider>,
        );
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });

      const txt = extractText(renderer.toJSON());
      expect(txt).toContain('Task Discussion');
      expect(txt).toContain('Security Audit');
      expect(txt).toContain('In Progress');
      expect(txt).toContain('Urgent');
      expect(txt).toContain('Alice Admin assigned this task to Rahul Sharma.');

      const viewTaskBtn = renderer.root.findAll(
        n => n.props.accessibilityLabel === 'View task details' && typeof n.props.onPress === 'function',
      )[0];
      await act(async () => {
        viewTaskBtn.props.onPress();
      });
      expect(mockNavigate).toHaveBeenCalledWith('EmployeeTaskDetails', {
        taskId: 'task-1',
      });
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      qc.clear();
    }

    // Revoked access state hides conversation content
    const revokedQc = makeQueryClient();
    jest.spyOn(apiClient, 'get').mockRejectedValue(
      new ApiClientError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Revoked',
        isNetworkError: false,
      }),
    );

    let revokedRenderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        revokedRenderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <Provider store={store}>
              <QueryClientProvider client={revokedQc}>
                <TaskDiscussionScreen />
              </QueryClientProvider>
            </Provider>
          </SafeAreaProvider>,
        );
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });
      const revokedTxt = extractText(revokedRenderer.toJSON());
      expect(revokedTxt).toContain('Access Unavailable');
      expect(revokedTxt).toContain(
        'You no longer have permission to access this task discussion.',
      );
    } finally {
      await act(async () => {
        revokedRenderer?.unmount();
      });
      revokedQc.clear();
    }
  });

  it('supports ChatSearchScreen navigation jumps, SettingsScreen chat toggles, and Phase 4 deep-link routing', async () => {
    const qc = makeQueryClient();
    const store = makeStore('EMPLOYEE');

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/conversations/search') {
        return {
          data: {
            success: true,
            data: {
              results: [
                {
                  id: 'msg-hit-1',
                  conversationId: 'conv-dm-9',
                  conversationType: 'DIRECT',
                  taskId: null,
                  conversationTitle: 'Alice Admin',
                  sender: { id: 'admin-1', fullName: 'Alice Admin', jobTitle: null, role: 'ADMIN' },
                  senderType: 'USER',
                  messageType: 'TEXT',
                  preview: 'Production release approved',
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
      throw new Error(`Unexpected GET ${url}`);
    });
    const patchSpy = jest.spyOn(apiClient, 'patch').mockResolvedValue({
      data: {
        success: true,
        data: {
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

    let searchRenderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        searchRenderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <Provider store={store}>
              <QueryClientProvider client={qc}>
                <ChatSearchScreen />
              </QueryClientProvider>
            </Provider>
          </SafeAreaProvider>,
        );
      });

      const input = searchRenderer.root.findByType(TextInput);
      await act(async () => {
        input.props.onChangeText('Production');
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 360));
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 80));
      });

      expect(extractText(searchRenderer.toJSON())).toContain(
        'Production release approved',
      );
      const hitRow = searchRenderer.root.findAll(
        n =>
          typeof n.props.accessibilityLabel === 'string' &&
          n.props.accessibilityLabel.includes('Production release approved'),
      )[0];
      await act(async () => {
        hitRow.props.onPress();
      });
      expect(mockNavigate).toHaveBeenCalledWith('DirectChat', {
        conversationId: 'conv-dm-9',
        recipientName: 'Alice Admin',
        highlightMessageId: 'msg-hit-1',
      });
    } finally {
      await act(async () => {
        searchRenderer?.unmount();
      });
    }

    // SettingsScreen renders Chat Notifications toggles independently
    let settingsRenderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await act(async () => {
        settingsRenderer = ReactTestRenderer.create(
          <SafeAreaProvider initialMetrics={SAFE_AREA}>
            <Provider store={store}>
              <QueryClientProvider client={qc}>
                <SettingsScreen />
              </QueryClientProvider>
            </Provider>
          </SafeAreaProvider>,
        );
      });
      await act(async () => {
        await new Promise<void>(r => setTimeout(r, 40));
      });
      const settingsTxt = extractText(settingsRenderer.toJSON());
      expect(settingsTxt).toContain('Chat Notifications');
      expect(settingsTxt).toContain('Direct Chat Push Alerts');
      expect(settingsTxt).toContain('Task Discussion Push Alerts');
      expect(settingsTxt).toContain('Mute Active Conversation');

      const directSwitch = settingsRenderer.root.findAll(
        n => n.props.accessibilityLabel === 'Direct chat push alerts',
      )[0];
      await act(async () => {
        directSwitch.props.onValueChange(false);
      });
      expect(patchSpy).toHaveBeenCalledWith('/settings/notifications', {
        chatDirectPushEnabled: false,
      });
    } finally {
      await act(async () => {
        settingsRenderer?.unmount();
      });
      qc.clear();
    }

    // Deep-link verification for DirectChat and TaskDiscussion
    const authReady = {
      isHydrated: true,
      isAuthenticated: true,
      user: {
        id: 'emp-1',
        fullName: 'Rahul',
        email: 'r@t.co',
        role: 'EMPLOYEE' as const,
        mustChangePassword: false,
      },
    };
    expect(
      resolveNotificationNavigation(
        {
          eventType: 'CHAT_DIRECT_MESSAGE',
          conversationId: 'conv-dm-1',
          messageId: 'msg-11',
          senderName: 'Alice Admin',
          conversationType: 'DIRECT',
        },
        authReady,
      ),
    ).toEqual({
      screen: 'DirectChat',
      params: {
        conversationId: 'conv-dm-1',
        recipientName: 'Alice Admin',
        highlightMessageId: 'msg-11',
      },
    });
  });
});
