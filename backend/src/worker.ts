import { loadEnv } from './config/env';
import { disconnectPrisma } from './database/prisma';
import { createEmailProvider, EmailProvider } from './modules/notifications/email.provider';
import { FcmPushProvider, PushProvider } from './modules/notifications/fcm.provider';
import { logger } from './utils/logger';
import { runDeadlineScan } from './worker/deadlineScheduler';
import { runMonthlyReportCron } from './worker/monthlyReportWorker';
import { runMeetingReminderCycle } from './worker/meetingReminderWorker';
import { runMeetingSubmissionWindowCycle } from './worker/meetingSubmissionWindowWorker';
import { runOutboxCycle } from './worker/outboxWorker';
import { runPersonalRecurrenceCycle } from './worker/personalRecurrenceWorker';
import { runPersonalReminderCycle } from './worker/personalReminderWorker';
import { runPresenceExpiryCycle } from './worker/presenceExpiryWorker';

async function startWorker(): Promise<void> {
  const env = loadEnv();

  let emailProvider: EmailProvider | null = null;
  let pushProvider: PushProvider | null = null;

  try {
    emailProvider = createEmailProvider(env);
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : err },
      'Email provider not configured; RESEND outbox items will retry when configured',
    );
  }

  try {
    pushProvider = new FcmPushProvider(env);
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : err },
      'FCM provider not configured; FCM outbox items will retry when configured',
    );
  }

  let shuttingDown = false;

  const outboxTimer = setInterval(() => {
    if (shuttingDown) return;
    runOutboxCycle({ emailProvider, pushProvider }).catch((err: unknown) => {
      logger.error({ err }, 'Outbox worker cycle failed');
    });
  }, env.OUTBOX_POLL_INTERVAL_MS);

  const deadlineTimer = setInterval(() => {
    if (shuttingDown) return;
    runDeadlineScan(env.DEADLINE_REMINDER_HOURS).catch((err: unknown) => {
      logger.error({ err }, 'Deadline scan failed');
    });
  }, env.DEADLINE_CRON_INTERVAL_MS);

  const personalRecurrenceTimer = setInterval(() => {
    if (shuttingDown) return;
    runPersonalRecurrenceCycle({
      defaultHorizonDays: env.PERSONAL_RECURRENCE_HORIZON_DAYS,
    }).catch((err: unknown) => {
      logger.error({ err }, 'Personal recurrence worker cycle failed');
    });
  }, env.PERSONAL_RECURRENCE_CRON_INTERVAL_MS);

  const personalReminderTimer = setInterval(() => {
    if (shuttingDown) return;
    runPersonalReminderCycle({ pushProvider }).catch((err: unknown) => {
      logger.error({ err }, 'Personal reminder worker cycle failed');
    });
  }, env.PERSONAL_REMINDER_POLL_INTERVAL_MS);

  const monthlyReportTimer = setInterval(() => {
    if (shuttingDown) return;
    runMonthlyReportCron({
      orgTimezone: env.ORG_TIMEZONE,
      sendDay: env.MONTHLY_REPORT_SEND_DAY,
      sendHourUtc: env.MONTHLY_REPORT_SEND_HOUR_UTC,
    }).catch((err: unknown) => {
      logger.error({ err }, 'Monthly report cron failed');
    });
  }, env.MONTHLY_REPORT_CRON_INTERVAL_MS);

  const presenceExpiryTimer = setInterval(() => {
    if (shuttingDown) return;
    runPresenceExpiryCycle({
      staleThresholdMs: env.PRESENCE_STALE_THRESHOLD_MS,
      expiryTimeoutMs: env.PRESENCE_EXPIRY_TIMEOUT_MS,
    }).catch((err: unknown) => {
      logger.error({ err }, 'Presence expiry worker cycle failed');
    });
  }, env.PRESENCE_SWEEP_INTERVAL_MS);

  const meetingReminderTimer = setInterval(() => {
    if (shuttingDown) return;
    runMeetingReminderCycle({
      emailProvider,
      pushProvider,
      dispatchOutbox: false,
    }).catch((err: unknown) => {
      logger.error({ err }, 'Meeting reminder worker cycle failed');
    });
  }, env.MEETING_REMINDER_POLL_INTERVAL_MS);

  const meetingSubmissionTimer = setInterval(() => {
    if (shuttingDown) return;
    runMeetingSubmissionWindowCycle({
      emailProvider,
      pushProvider,
      orgTimezone: env.ORG_TIMEZONE,
      reminderMinutes: env.MEETING_SUBMISSION_REMINDER_MINUTES,
      dispatchOutbox: false,
    }).catch((err: unknown) => {
      logger.error({ err }, 'Meeting submission window worker cycle failed');
    });
  }, env.MEETING_SUBMISSION_POLL_INTERVAL_MS);

  logger.info(
    {
      outboxPollMs: env.OUTBOX_POLL_INTERVAL_MS,
      deadlineCronMs: env.DEADLINE_CRON_INTERVAL_MS,
      personalRecurrenceCronMs: env.PERSONAL_RECURRENCE_CRON_INTERVAL_MS,
      personalReminderPollMs: env.PERSONAL_REMINDER_POLL_INTERVAL_MS,
      meetingReminderPollMs: env.MEETING_REMINDER_POLL_INTERVAL_MS,
      meetingSubmissionPollMs: env.MEETING_SUBMISSION_POLL_INTERVAL_MS,
      orgTimezone: env.ORG_TIMEZONE,
    },
    'TaskFlow background worker started',
  );

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Stopping TaskFlow background worker');
    clearInterval(outboxTimer);
    clearInterval(deadlineTimer);
    clearInterval(personalRecurrenceTimer);
    clearInterval(personalReminderTimer);
    clearInterval(monthlyReportTimer);
    clearInterval(presenceExpiryTimer);
    clearInterval(meetingReminderTimer);
    clearInterval(meetingSubmissionTimer);
    await disconnectPrisma();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

startWorker().catch(err => {
  logger.fatal({ err }, 'Failed to start TaskFlow worker');
  process.exit(1);
});
