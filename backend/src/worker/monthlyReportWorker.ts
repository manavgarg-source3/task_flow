import { generateAndEnqueueMonthlyReports } from '../modules/analytics/monthlyReport.service';
import { getZonedDateParts, isValidIanaTimeZone } from '../modules/personalTasks/recurrenceEngine';
import { logger } from '../utils/logger';

export async function runMonthlyReportCron(options: {
  orgTimezone: string;
  sendDay?: number;
  sendHourUtc?: number;
  now?: Date;
}) {
  const now = options.now ?? new Date();
  const tz = isValidIanaTimeZone(options.orgTimezone) ? options.orgTimezone : 'UTC';
  const sendDay = options.sendDay ?? 1;
  const sendHour = options.sendHourUtc ?? 8;

  const localNow = getZonedDateParts(now, tz);
  const currentUtcHour = now.getUTCHours();

  // Only fire on or after configured day/hour; idempotency keys ensure each completed month sends at most once
  if (localNow.day < sendDay || (localNow.day === sendDay && currentUtcHour < sendHour)) {
    return null;
  }

  const summary = await generateAndEnqueueMonthlyReports({
    now,
    orgTimezone: tz,
  });

  if (summary.enqueuedEmployeeReports > 0 || summary.enqueuedAdminReports > 0) {
    logger.info(summary, 'Generated monthly productivity & organization report emails');
  }

  return summary;
}
