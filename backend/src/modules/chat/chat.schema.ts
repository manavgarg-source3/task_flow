import { z } from 'zod';

export const conversationTypeValues = ['DIRECT', 'TASK'] as const;

export const ALLOWED_CHAT_REACTION_EMOJIS = [
  '👍',
  '❤️',
  '😂',
  '🎉',
  '😮',
  '🙏',
  '🔥',
  '👏',
  '✅',
  '👀',
] as const;

function sanitizeMessageContent(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    const isUnsafeControl =
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127;
    if (!isUnsafeControl) {
      out += raw[i];
    }
  }
  return out.trim();
}

export const createDirectConversationSchema = z
  .object({
    employeeId: z.string().uuid('Invalid user ID').optional(),
    adminId: z.string().uuid('Invalid user ID').optional(),
    recipientId: z.string().uuid('Invalid user ID').optional(),
  })
  .strict()
  .refine(
    data => Boolean(data.employeeId ?? data.adminId ?? data.recipientId),
    {
      message: 'Target participant ID (employeeId or recipientId) is required',
    },
  );

export const listConversationsQuerySchema = z.object({
  type: z.enum(conversationTypeValues).optional(),
  unreadOnly: z
    .preprocess(val => {
      if (val === undefined || val === null || val === '') return undefined;
      if (typeof val === 'boolean') return val;
      if (typeof val === 'string') return val.toLowerCase() === 'true';
      return val;
    }, z.boolean().optional()),
  search: z.string().trim().max(120).optional(),
  cursor: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const listMessagesQuerySchema = z.object({
  cursor: z.string().trim().max(100).optional(),
  after: z.string().trim().max(100).optional(),
  aroundMessageId: z.string().uuid('Invalid message ID').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const sendMessageSchema = z
  .object({
    content: z
      .string()
      .transform(sanitizeMessageContent)
      .pipe(
        z
          .string()
          .min(1, 'Message content cannot be empty')
          .max(4000, 'Message content must not exceed 4000 characters'),
      ),
    clientMessageId: z.string().trim().min(1).max(64).optional(),
    replyToMessageId: z.string().uuid('Invalid reply target message ID').optional(),
  })
  .strict();

export const editMessageSchema = z
  .object({
    content: z
      .string()
      .transform(sanitizeMessageContent)
      .pipe(
        z
          .string()
          .min(1, 'Message content cannot be empty')
          .max(4000, 'Message content must not exceed 4000 characters'),
      ),
  })
  .strict();

export const reactionBodySchema = z
  .object({
    emoji: z.enum(ALLOWED_CHAT_REACTION_EMOJIS, {
      errorMap: () => ({ message: 'Unsupported reaction emoji' }),
    }),
  })
  .strict();

export const searchMessagesQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(2, 'Search query must be at least 2 characters')
    .max(120, 'Search query must not exceed 120 characters'),
  conversationId: z.string().uuid('Invalid conversation ID').optional(),
  cursor: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(20),
});

export const messageIdParamSchema = z.object({
  conversationId: z.string().uuid('Invalid conversation ID'),
  messageId: z.string().uuid('Invalid message ID'),
});

export const conversationIdParamSchema = z.object({
  conversationId: z.string().uuid('Invalid conversation ID'),
});

export const markMessagesDeliveredSchema = z
  .object({
    messageIds: z
      .array(z.string().uuid('Invalid message ID'))
      .min(1, 'At least one message ID is required')
      .max(100, 'Cannot acknowledge more than 100 messages per batch'),
  })
  .strict();

export const markConversationReadBodySchema = z
  .object({
    upToMessageId: z.string().uuid('Invalid message ID').optional(),
  })
  .strict();

export const socketJoinLeaveSchema = z
  .object({
    conversationId: z.string().uuid('Invalid conversation ID'),
  })
  .strict();

export const socketDeliveredSchema = z
  .object({
    conversationId: z.string().uuid('Invalid conversation ID'),
    messageIds: z
      .array(z.string().uuid('Invalid message ID'))
      .min(1)
      .max(100),
  })
  .strict();

export const socketReadSchema = z
  .object({
    conversationId: z.string().uuid('Invalid conversation ID'),
    upToMessageId: z.string().uuid('Invalid message ID').optional(),
  })
  .strict();

export const taskIdParamSchema = z.object({
  taskId: z.string().uuid('Invalid task ID'),
});

export const assignmentGroupIdParamSchema = z.object({
  groupId: z.string().uuid('Invalid assignment group ID'),
});

export type CreateDirectConversationInput = z.infer<
  typeof createDirectConversationSchema
>;
export type ListConversationsQuery = z.infer<typeof listConversationsQuerySchema>;
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type EditMessageInput = z.infer<typeof editMessageSchema>;
export type ReactionBodyInput = z.infer<typeof reactionBodySchema>;
export type SearchMessagesQuery = z.infer<typeof searchMessagesQuerySchema>;
export type MarkMessagesDeliveredInput = z.infer<
  typeof markMessagesDeliveredSchema
>;
export type MarkConversationReadBodyInput = z.infer<
  typeof markConversationReadBodySchema
>;
