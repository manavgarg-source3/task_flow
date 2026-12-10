import { NextFunction, Request, Response, Router } from 'express';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
} from '../../middleware/auth';
import {
  chatMessageRateLimiter,
  chatSearchRateLimiter,
} from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  assignmentGroupIdParamSchema,
  conversationIdParamSchema,
  createDirectConversationSchema,
  editMessageSchema,
  listConversationsQuerySchema,
  listMessagesQuerySchema,
  markConversationReadBodySchema,
  markMessagesDeliveredSchema,
  messageIdParamSchema,
  reactionBodySchema,
  searchMessagesQuerySchema,
  sendMessageSchema,
  taskIdParamSchema,
} from './chat.schema';
import {
  acknowledgeMessagesDelivered,
  addMessageReaction,
  createOrGetDirectConversation,
  deleteConversationMessage,
  editConversationMessage,
  getConversationDetails,
  getOrCreateBatchConversation,
  getOrCreateTaskConversation,
  getUserUnreadSummary,
  listConversationMessages,
  listDirectChatContacts,
  listUserConversations,
  markConversationRead,
  removeMessageReaction,
  searchChatMessages,
  sendConversationMessage,
} from './chat.service';

function parseConversationId(params: Record<string, unknown>): string {
  const parsed = conversationIdParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid conversation ID');
  }
  return parsed.data.conversationId;
}

function parseTaskId(params: Record<string, unknown>): string {
  const parsed = taskIdParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid task ID');
  }
  return parsed.data.taskId;
}

function parseGroupId(params: Record<string, unknown>): string {
  const parsed = assignmentGroupIdParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid assignment group ID');
  }
  return parsed.data.groupId;
}

function parseMessageParams(params: Record<string, unknown>): {
  conversationId: string;
  messageId: string;
} {
  const parsed = messageIdParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Invalid conversation or message ID',
    );
  }
  return parsed.data;
}

export function createChatRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  router.use('/conversations', authenticateJwt, requirePasswordChanged);

  router.post(
    '/conversations/direct',
    validateBody(createDirectConversationSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createOrGetDirectConversation(req.auth!, req.body);
        sendSuccess(
          res,
          { conversation: result.conversation },
          result.created ? 201 : 200,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/conversations',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listConversationsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Invalid conversation query parameters',
          );
        }
        const result = await listUserConversations(req.auth!, parsed.data);
        sendSuccess(res, { conversations: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/conversations/unread-summary',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const summary = await getUserUnreadSummary(req.auth!);
        sendSuccess(res, summary);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/conversations/contacts',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await listDirectChatContacts(req.auth!);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/conversations/search',
    chatSearchRateLimiter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = searchMessagesQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid search parameters');
        }
        const result = await searchChatMessages(req.auth!, parsed.data);
        sendSuccess(res, { results: result.results }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/conversations/:conversationId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const conversationId = parseConversationId(req.params);
        const result = await getConversationDetails(conversationId, req.auth!);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/conversations/:conversationId/messages',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const conversationId = parseConversationId(req.params);
        const parsed = listMessagesQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Invalid message pagination parameters',
          );
        }
        const result = await listConversationMessages(
          conversationId,
          req.auth!,
          parsed.data,
        );
        sendSuccess(res, { messages: result.messages }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/conversations/:conversationId/messages',
    chatMessageRateLimiter,
    validateBody(sendMessageSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const conversationId = parseConversationId(req.params);
        const result = await sendConversationMessage(
          conversationId,
          req.auth!,
          req.body,
        );
        sendSuccess(
          res,
          { message: result.message },
          result.created ? 201 : 200,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/conversations/:conversationId/messages/:messageId',
    validateBody(editMessageSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { conversationId, messageId } = parseMessageParams(req.params);
        const result = await editConversationMessage(
          conversationId,
          messageId,
          req.auth!,
          req.body,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/conversations/:conversationId/messages/:messageId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { conversationId, messageId } = parseMessageParams(req.params);
        const result = await deleteConversationMessage(
          conversationId,
          messageId,
          req.auth!,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/conversations/:conversationId/messages/:messageId/reactions',
    validateBody(reactionBodySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { conversationId, messageId } = parseMessageParams(req.params);
        const result = await addMessageReaction(
          conversationId,
          messageId,
          req.auth!,
          req.body.emoji,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/conversations/:conversationId/messages/:messageId/reactions',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { conversationId, messageId } = parseMessageParams(req.params);
        const rawEmoji =
          typeof req.query.emoji === 'string'
            ? req.query.emoji
            : (req.body as Record<string, unknown> | undefined)?.emoji;
        const parsed = reactionBodySchema.safeParse({ emoji: rawEmoji });
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Unsupported reaction emoji');
        }
        const result = await removeMessageReaction(
          conversationId,
          messageId,
          req.auth!,
          parsed.data.emoji,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/conversations/:conversationId/messages/:messageId/reactions/:emoji',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { conversationId, messageId } = parseMessageParams(req.params);
        const parsed = reactionBodySchema.safeParse({
          emoji: decodeURIComponent(String(req.params.emoji ?? '')),
        });
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Unsupported reaction emoji');
        }
        const result = await removeMessageReaction(
          conversationId,
          messageId,
          req.auth!,
          parsed.data.emoji,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/conversations/:conversationId/delivered',
    validateBody(markMessagesDeliveredSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const conversationId = parseConversationId(req.params);
        const result = await acknowledgeMessagesDelivered(
          conversationId,
          req.auth!,
          req.body.messageIds,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/conversations/:conversationId/read',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const conversationId = parseConversationId(req.params);
        const parsed = markConversationReadBodySchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid read receipt payload');
        }
        const result = await markConversationRead(
          conversationId,
          req.auth!,
          parsed.data.upToMessageId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/tasks/:taskId/conversation',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const taskId = parseTaskId(req.params);
        const result = await getOrCreateTaskConversation(req.auth!, taskId);
        sendSuccess(res, { conversation: result.conversation });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/assignment-groups/:groupId/conversation',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const groupId = parseGroupId(req.params);
        const result = await getOrCreateBatchConversation(req.auth!, groupId);
        sendSuccess(res, { conversation: result.conversation });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
