import React, { useEffect } from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  formatConversationDisplayTitle,
  formatUnreadBadge,
  mergeChatMessagesChronologically,
  normalizeOutgoingMessageContent,
  validateOutgoingMessageContent,
} from '../src/features/chat/utils/chatHelpers';
import {
  useConversationMessages,
  useConversations,
  useMarkConversationRead,
  useSendMessage,
  useTaskConversation,
} from '../src/features/chat/hooks/useChatQueries';
import { ChatPlaceholderScreen } from '../src/features/chat/screens/ChatPlaceholderScreen';
import {
  ChatConversation,
  ChatMessage,
} from '../src/features/chat/types/chatTypes';
import { ApiClientError, apiClient } from '../src/services/apiClient';
import {
  createOrGetDirectConversation,
  getTaskConversation,
  listConversationMessages,
  listConversations,
  markConversationRead,
  sendConversationMessage,
} from '../src/services/chatService';
import { queryKeys } from '../src/services/queryKeys';

const mockGoBack = jest.fn();
let mockRouteParams: Record<string, unknown> = { mode: 'DIRECT' };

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

function makeConversation(
  overrides: Partial<ChatConversation> = {},
): ChatConversation {
  return {
    id: 'conv-1',
    type: 'DIRECT',
    taskId: null,
    lastMessageAt: '2026-12-08T10:00:00.000Z',
    lastReadAt: null,
    unreadCount: 2,
    otherParticipant: {
      id: 'emp-1',
      fullName: 'Rahul Dev',
      jobTitle: 'Backend Engineer',
      role: 'EMPLOYEE',
      isActive: true,
    },
    participants: [],
    task: null,
    lastMessage: null,
    createdAt: '2026-12-08T09:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    conversationId: 'conv-1',
    senderId: 'admin-1',
    senderType: 'USER',
    messageType: 'TEXT',
    clientMessageId: null,
    content: 'Please review PR #42.',
    replyToMessageId: null,
    sender: {
      id: 'admin-1',
      fullName: 'Alice Admin',
      jobTitle: null,
      role: 'ADMIN',
    },
    editedAt: null,
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

function extractText(
  node: ReactTestRenderer.ReactTestRendererJSON | ReactTestRenderer.ReactTestRendererJSON[] | null,
): string {
  if (!node) {
    return '';
  }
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

describe('Mobile Chat Phase 1 Foundation', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockRouteParams = { mode: 'DIRECT' };
  });

  it('normalizes input, merges messages chronologically without duplicates, and formats display helpers', () => {
    expect(normalizeOutgoingMessageContent('  Hi\u0000\u0007 Team!  ')).toBe(
      'Hi Team!',
    );
    expect(validateOutgoingMessageContent('   \u0000   ').valid).toBe(false);
    expect(validateOutgoingMessageContent('a'.repeat(4001)).valid).toBe(false);
    expect(validateOutgoingMessageContent(' Valid text ')).toEqual({
      valid: true,
      content: 'Valid text',
    });

    const m1 = makeMessage({
      id: 'm1',
      createdAt: '2026-12-08T09:00:00.000Z',
      content: 'First',
    });
    const m2 = makeMessage({
      id: 'm2',
      createdAt: '2026-12-08T09:05:00.000Z',
      content: 'Second',
    });
    const merged = mergeChatMessagesChronologically([m2], [m1, m2]);
    expect(merged.map(m => m.id)).toEqual(['m1', 'm2']);

    expect(formatConversationDisplayTitle(makeConversation())).toBe(
      'Rahul Dev',
    );
    expect(
      formatConversationDisplayTitle(
        makeConversation({
          type: 'TASK',
          taskId: 't1',
          task: {
            id: 't1',
            title: 'Deploy Cluster',
            status: 'IN_PROGRESS',
            priority: 'HIGH',
            submissionDeadline: '2026-12-10T18:00:00.000Z',
            assignee: null,
          },
        }),
      ),
    ).toBe('Deploy Cluster');
    expect(formatUnreadBadge(0)).toBeNull();
    expect(formatUnreadBadge(7)).toBe('7');
    expect(formatUnreadBadge(125)).toBe('99+');
  });

  it('calls backend chat endpoints cleanly and propagates normalized 401/403 API errors', async () => {
    const conv = makeConversation();
    const msg = makeMessage();

    const postSpy = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({ data: { success: true, data: { conversation: conv } } })
      .mockResolvedValueOnce({ data: { success: true, data: { message: msg } } })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            conversationId: conv.id,
            userId: 'admin-1',
            lastReadAt: '2026-12-08T10:05:00.000Z',
          },
        },
      });

    const getSpy = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { conversations: [conv] },
          meta: { limit: 20, hasMore: false, nextCursor: null },
        },
      })
      .mockResolvedValueOnce({
        data: { success: true, data: { conversation: conv } },
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { messages: [msg] },
          meta: { limit: 30, hasMore: false, nextCursor: null },
        },
      });

    const created = await createOrGetDirectConversation({ employeeId: 'emp-1' });
    expect(created.id).toBe('conv-1');
    expect(postSpy).toHaveBeenCalledWith('/conversations/direct', {
      employeeId: 'emp-1',
    });

    const listed = await listConversations({ type: 'DIRECT' });
    expect(listed.conversations).toHaveLength(1);
    expect(getSpy).toHaveBeenCalledWith('/conversations', {
      params: { type: 'DIRECT' },
    });

    const taskConv = await getTaskConversation('task-99');
    expect(taskConv.id).toBe('conv-1');

    const msgs = await listConversationMessages('conv-1', { limit: 30 });
    expect(msgs.messages).toHaveLength(1);

    const sent = await sendConversationMessage('conv-1', {
      content: 'Please review PR #42.',
      clientMessageId: 'cid-1',
    });
    expect(sent.id).toBe('msg-1');

    const readRes = await markConversationRead('conv-1');
    expect(readRes.conversationId).toBe('conv-1');

    jest.spyOn(apiClient, 'get').mockRejectedValueOnce(
      new ApiClientError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'You are not an active participant in this conversation',
        isNetworkError: false,
      }),
    );

    await expect(listConversationMessages('conv-2')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    jest.spyOn(apiClient, 'get').mockRejectedValueOnce(
      new ApiClientError({
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Authentication required',
        isNetworkError: false,
      }),
    );

    await expect(listConversations()).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('manages loading, empty, error states and invalidates chat queries on send/read mutations', async () => {
    const qc = makeQueryClient();
    const invalidateSpy = jest.spyOn(qc, 'invalidateQueries');

    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/conversations') {
        return {
          data: {
            success: true,
            data: { conversations: [] },
            meta: { limit: 20, hasMore: false, nextCursor: null },
          },
        };
      }
      if (url === '/tasks/task-1/conversation') {
        return {
          data: {
            success: true,
            data: {
              conversation: makeConversation({ id: 'task-conv-1', type: 'TASK', taskId: 'task-1' }),
            },
          },
        };
      }
      if (url === '/conversations/task-conv-1/messages') {
        throw new ApiClientError({
          status: 403,
          code: 'FORBIDDEN',
          message: 'Access denied',
          isNetworkError: false,
        });
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    jest.spyOn(apiClient, 'post').mockImplementation(async url => {
      if (url === '/conversations/task-conv-1/messages') {
        return {
          data: {
            success: true,
            data: { message: makeMessage({ conversationId: 'task-conv-1' }) },
          },
        };
      }
      return {
        data: {
          success: true,
          data: {
            conversationId: 'task-conv-1',
            userId: 'admin-1',
            lastReadAt: '2026-12-08T10:10:00.000Z',
          },
        },
      };
    });

    function HookProbe() {
      const convs = useConversations();
      const taskConv = useTaskConversation('task-1');
      const msgs = useConversationMessages('task-conv-1');
      const sendMut = useSendMessage('task-conv-1');
      const readMut = useMarkConversationRead('task-conv-1');

      useEffect(() => {
        if (taskConv.isSuccess && !sendMut.isSuccess && !sendMut.isPending) {
          sendMut.mutate({ content: 'Hello from hook' });
          readMut.mutate();
        }
      }, [taskConv.isSuccess, sendMut, readMut]);

      if (convs.isLoading || taskConv.isLoading) {
        return <Text>Loading chat</Text>;
      }
      return (
        <Text>
          {`empty:${convs.data?.conversations.length ?? -1}|task:${taskConv.data?.id ?? ''}|err:${msgs.error ? (msgs.error as ApiClientError).code : 'none'}`}
        </Text>
      );
    }

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={SAFE_AREA}>
          <QueryClientProvider client={qc}>
            <HookProbe />
          </QueryClientProvider>
        </SafeAreaProvider>,
      );
    });

    expect(extractText(renderer.toJSON())).toContain('Loading chat');

    await act(async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 40));
    });

    expect(extractText(renderer.toJSON())).toBe(
      'empty:0|task:task-conv-1|err:FORBIDDEN',
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.chatConversationMessagesRoot('task-conv-1'),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.chatRoot,
    });
  });

  it('renders ChatPlaceholderScreen cleanly for both DIRECT and TASK routes', async () => {
    const qc = makeQueryClient();
    const conv = makeConversation({
      id: 'conv-task-1',
      type: 'TASK',
      taskId: 'task-1',
      task: {
        id: 'task-1',
        title: 'Sprint Review Thread',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        submissionDeadline: '2026-12-10T18:00:00.000Z',
        assignee: null,
      },
    });
    jest.spyOn(apiClient, 'get').mockImplementation(async url => {
      if (url === '/tasks/task-1/conversation' || url === '/conversations/conv-task-1') {
        return { data: { success: true, data: { conversation: conv } } };
      }
      return {
        data: {
          success: true,
          data: { messages: [] },
          meta: { limit: 30, hasMore: false, nextCursor: null },
        },
      };
    });

    mockRouteParams = { mode: 'TASK', title: 'Sprint Review Thread', taskId: 'task-1' };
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
        await new Promise<void>(resolve => setTimeout(resolve, 40));
      });
      expect(extractText(renderer.toJSON())).toContain('Sprint Review Thread');
      expect(extractText(renderer.toJSON())).toContain(
        'Task discussion API foundation is registered for this task.',
      );
    } finally {
      await act(async () => {
        renderer?.unmount();
      });
      qc.clear();
    }
  });
});
