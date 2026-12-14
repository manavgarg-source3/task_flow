import { Router } from 'express';
import { AppEnv } from '../config/env';
import { createAuthRouter } from '../modules/auth/auth.routes';
import { createAvailabilityRouter } from '../modules/availability/availability.routes';
import { createBuzzerRouter } from '../modules/buzzer/buzzer.routes';
import { createChatRouter } from '../modules/chat/chat.routes';
import { createEmployeesRouter } from '../modules/employees/employees.routes';
import { createAnalyticsRouter } from '../modules/analytics/analytics.routes';
import { createNotificationsRouter } from '../modules/notifications/notifications.routes';
import { createPersonalTasksRouter } from '../modules/personalTasks/personalTasks.routes';
import { createTasksRouter } from '../modules/tasks/tasks.routes';
import { createMeetingsRouter } from '../modules/meetings/meetings.routes';
import { createTeamsRouter } from '../modules/teams/teams.routes';
import { createVoiceNotesRouter } from '../modules/voiceNotes/voiceNotes.routes';
import { createHealthRouter, HealthRouterDeps } from './health.routes';

export interface V1RouterOptions {
  env: AppEnv;
  healthDeps?: HealthRouterDeps;
}

export function createV1Router({ env, healthDeps }: V1RouterOptions): Router {
  const router = Router();
  router.use(createHealthRouter(healthDeps));
  router.use(createAuthRouter(env));
  router.use(createEmployeesRouter(env));
  router.use(createTeamsRouter(env));
  router.use(createNotificationsRouter(env));
  router.use(createTasksRouter(env));
  router.use(createBuzzerRouter(env));
  router.use(createPersonalTasksRouter(env));
  router.use(createAnalyticsRouter(env));
  router.use(createAvailabilityRouter(env));
  router.use(createChatRouter(env));
  router.use(createMeetingsRouter(env));
  router.use(createVoiceNotesRouter(env));
  return router;
}
