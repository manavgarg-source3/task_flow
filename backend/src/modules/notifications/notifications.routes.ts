import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
} from '../../middleware/auth';
import { createAuthRateLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  acceptEmployeeInvitation,
  getNotificationPreferences,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  registerDeviceToken,
  revokeDeviceToken,
  updateNotificationPreferences,
} from './notifications.service';

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const notificationIdParamSchema = z.object({
  id: z.string().uuid('Invalid notification ID'),
});

const updatePreferencesSchema = z.object({
  pushEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  deadlineReminders: z.boolean().optional(),
  buzzerEnabled: z.boolean().optional(),
  chatDirectPushEnabled: z.boolean().optional(),
  chatTaskPushEnabled: z.boolean().optional(),
  chatMuteActiveConversation: z.boolean().optional(),
});

const registerDeviceSchema = z.object({
  fcmToken: z.string().trim().min(10, 'Valid fcmToken is required').max(512),
  platform: z.enum(['ios', 'android']),
});

const revokeDeviceSchema = z.object({
  fcmToken: z.string().trim().min(10).max(512),
});

const acceptInvitationSchema = z.object({
  token: z.string().trim().min(16, 'Valid invitation token is required').max(256),
  newPassword: z.string().min(8).max(128),
});

const deviceRateLimiter = createAuthRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many device registration requests. Please try again later.',
});

const invitationRateLimiter = createAuthRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many invitation attempts. Please try again later.',
});

export function createNotificationsRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  // Public single-use invitation acceptance
  router.post(
    '/auth/accept-invitation',
    invitationRateLimiter,
    validateBody(acceptInvitationSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await acceptEmployeeInvitation(req.body);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Authenticated In-App Notifications
  router.get(
    '/notifications',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = paginationQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination parameters');
        }
        const result = await listUserNotifications(
          req.auth!.userId,
          parsed.data.page,
          parsed.data.limit,
        );
        sendSuccess(
          res,
          { notifications: result.items, unreadCount: result.unreadCount },
          200,
          result.meta,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/notifications/read-all',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const updatedCount = await markAllNotificationsRead(req.auth!.userId);
        sendSuccess(res, { updatedCount });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/notifications/:id/read',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = notificationIdParamSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid notification ID');
        }
        const notification = await markNotificationRead(
          req.auth!.userId,
          parsed.data.id,
        );
        sendSuccess(res, { notification });
      } catch (err) {
        next(err);
      }
    },
  );

  // Notification Preferences
  router.get(
    '/settings/notifications',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const preferences = await getNotificationPreferences(req.auth!.userId);
        sendSuccess(res, { preferences });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/settings/notifications',
    authenticateJwt,
    requirePasswordChanged,
    validateBody(updatePreferencesSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const preferences = await updateNotificationPreferences(
          req.auth!.userId,
          req.body,
        );
        sendSuccess(res, { preferences });
      } catch (err) {
        next(err);
      }
    },
  );

  // FCM Device Token Registration & Revocation
  router.post(
    '/devices/token',
    authenticateJwt,
    deviceRateLimiter,
    validateBody(registerDeviceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const device = await registerDeviceToken(req.auth!.userId, req.body);
        sendSuccess(res, { device });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/devices/token',
    authenticateJwt,
    validateBody(revokeDeviceSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const revoked = await revokeDeviceToken(
          req.auth!.userId,
          req.body.fcmToken,
        );
        sendSuccess(res, { revoked });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
