import {
  MonthlyReportStatus,
  MonthlyReportType,
  NotificationType,
  OutboxChannel,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../database/prisma';
import {
  renderAdminOrgMonthlyReportEmail,
  renderEmployeeMonthlyReportEmail,
} from '../notifications/email.templates';
import { resolveCompletedMonthForReport } from './analyticsDateRange';
import {
  getAdminOrgMonthlyReport,
  getEmployeeOwnOrgAnalytics,
} from './orgAnalytics.service';
import { getPersonalMonthlyReport } from './personalAnalytics.service';

export interface MonthlyReportGenerationSummary {
  monthLabel: string;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  isCompleteMonth: boolean;
  enqueuedEmployeeReports: number;
  enqueuedAdminReports: number;
  skippedAlreadyGenerated: number;
  skippedEmailDisabled: number;
}

export async function generateAndEnqueueMonthlyReports(
  options: {
    now?: Date;
    orgTimezone?: string;
    year?: number;
    month?: number;
    force?: boolean;
  } = {},
): Promise<MonthlyReportGenerationSummary> {
  const now = options.now ?? new Date();
  const orgTimezone = options.orgTimezone ?? 'UTC';

  const period = resolveCompletedMonthForReport(
    {
      year: options.year,
      month: options.month,
      ianaTimeZone: orgTimezone,
    },
    now,
  );

  // Never send reports for an incomplete calendar month
  if (!period.isCompleteMonth) {
    return {
      monthLabel: period.monthLabel,
      reportingPeriodStart: period.start.toISOString(),
      reportingPeriodEnd: period.end.toISOString(),
      isCompleteMonth: false,
      enqueuedEmployeeReports: 0,
      enqueuedAdminReports: 0,
      skippedAlreadyGenerated: 0,
      skippedEmailDisabled: 0,
    };
  }

  const activeUsers = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      notificationPref: {
        select: { emailEnabled: true },
      },
    },
  });

  const employees = activeUsers.filter(u => u.role === 'EMPLOYEE');
  const admins = activeUsers.filter(u => u.role === 'ADMIN');

  let enqueuedEmployeeReports = 0;
  let enqueuedAdminReports = 0;
  let skippedAlreadyGenerated = 0;
  let skippedEmailDisabled = 0;

  const periodTag = `${period.year}-${String(period.month).padStart(2, '0')}`;

  // 1. Admin Organization-Only Monthly Reports (ZERO personal data from any user)
  let sharedAdminOrgReport: Awaited<ReturnType<typeof getAdminOrgMonthlyReport>> | null = null;
  if (admins.length > 0) {
    sharedAdminOrgReport = await getAdminOrgMonthlyReport(
      { year: period.year, month: period.month, ianaTimeZone: orgTimezone },
      now,
    );
  }

  for (const admin of admins) {
    const emailEnabled = admin.notificationPref?.emailEnabled ?? true;
    if (!emailEnabled) {
      skippedEmailDisabled += 1;
      continue;
    }

    const baseIdemKey = `MONTHLY:${MonthlyReportType.ADMIN_ORG_MONTHLY}:${admin.id}:${periodTag}`;
    const existing = await prisma.monthlyReportDelivery.findUnique({
      where: {
        reportType_recipientUserId_reportingPeriodStart: {
          reportType: MonthlyReportType.ADMIN_ORG_MONTHLY,
          recipientUserId: admin.id,
          reportingPeriodStart: period.start,
        },
      },
    });

    if (existing) {
      const canRegenerate =
        options.force &&
        (existing.status === MonthlyReportStatus.FAILED ||
          existing.status === MonthlyReportStatus.DEAD_LETTER);
      if (!canRegenerate) {
        skippedAlreadyGenerated += 1;
        continue;
      }
    }

    const rendered = renderAdminOrgMonthlyReportEmail({
      adminName: admin.fullName,
      monthLabel: period.monthLabel,
      organization: {
        totalTasks: sharedAdminOrgReport!.overview.totalTasks,
        approved: sharedAdminOrgReport!.overview.approved,
        submitted: sharedAdminOrgReport!.overview.submitted,
        rejected: sharedAdminOrgReport!.overview.rejected,
        pending: sharedAdminOrgReport!.overview.pending,
        overdue: sharedAdminOrgReport!.overview.overdue,
        onTimeSubmissionRate: sharedAdminOrgReport!.overview.onTimeSubmissionRate,
        previousMonthApprovedDelta:
          sharedAdminOrgReport!.comparisonWithPreviousMonth.approvedDelta,
        employees: sharedAdminOrgReport!.employeePerformance.map(e => ({
          fullName: e.fullName,
          assigned: e.assigned,
          approved: e.approved,
          overdue: e.overdue,
          approvalRate: e.approvalRate,
        })),
      },
    });

    await prisma.$transaction(async tx => {
      const delivery = existing
        ? await tx.monthlyReportDelivery.update({
            where: { id: existing.id },
            data: {
              status: MonthlyReportStatus.PENDING,
              lastError: null,
              failedAt: null,
              generatedAt: now,
            },
          })
        : await tx.monthlyReportDelivery.create({
            data: {
              recipientUserId: admin.id,
              reportType: MonthlyReportType.ADMIN_ORG_MONTHLY,
              reportingPeriodStart: period.start,
              reportingPeriodEnd: period.end,
              timezone: orgTimezone,
              status: MonthlyReportStatus.PENDING,
              idempotencyKey: baseIdemKey,
              generatedAt: now,
            },
          });

      const outboxKey = existing
        ? `${baseIdemKey}:RETRY:${now.getTime()}`
        : `${baseIdemKey}:OUTBOX`;

      await tx.notificationOutbox.create({
        data: {
          idempotencyKey: outboxKey,
          userId: admin.id,
          monthlyReportDeliveryId: delivery.id,
          channel: OutboxChannel.RESEND,
          eventType: NotificationType.ORGANIZATION_MONTHLY_REPORT,
          status: 'PENDING',
          payload: {
            templateType: 'MONTHLY_REPORT',
            suppressCc: true,
            to: admin.email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
          } as unknown as Prisma.InputJsonValue,
        },
      });
    });

    enqueuedAdminReports += 1;
  }

  // 2. Employee Private Monthly Reports (Section A Org + Section B Personal; strictly recipient only!)
  for (const emp of employees) {
    const emailEnabled = emp.notificationPref?.emailEnabled ?? true;
    if (!emailEnabled) {
      skippedEmailDisabled += 1;
      continue;
    }

    const baseIdemKey = `MONTHLY:${MonthlyReportType.EMPLOYEE_MONTHLY}:${emp.id}:${periodTag}`;
    const existing = await prisma.monthlyReportDelivery.findUnique({
      where: {
        reportType_recipientUserId_reportingPeriodStart: {
          reportType: MonthlyReportType.EMPLOYEE_MONTHLY,
          recipientUserId: emp.id,
          reportingPeriodStart: period.start,
        },
      },
    });

    if (existing) {
      const canRegenerate =
        options.force &&
        (existing.status === MonthlyReportStatus.FAILED ||
          existing.status === MonthlyReportStatus.DEAD_LETTER);
      if (!canRegenerate) {
        skippedAlreadyGenerated += 1;
        continue;
      }
    }

    const [orgMetrics, personalReport] = await Promise.all([
      getEmployeeOwnOrgAnalytics(
        emp.id,
        {
          preset: 'custom',
          from: period.start.toISOString(),
          to: period.end.toISOString(),
        },
        now,
      ),
      getPersonalMonthlyReport(
        emp.id,
        { year: period.year, month: period.month, ianaTimeZone: orgTimezone },
        now,
      ),
    ]);

    const rendered = renderEmployeeMonthlyReportEmail({
      employeeName: emp.fullName,
      monthLabel: period.monthLabel,
      org: {
        assigned: orgMetrics.kpis.assigned,
        approved: orgMetrics.kpis.approved,
        submitted: orgMetrics.kpis.submitted,
        rejected: orgMetrics.kpis.rejected,
        pending: orgMetrics.kpis.pending,
        overdue: orgMetrics.kpis.overdue,
        onTimeSubmissionRate: orgMetrics.kpis.onTimeSubmissionRate,
        previousMonthApprovedDelta: orgMetrics.comparison.approvedDelta,
      },
      personal: {
        created: personalReport.overview.totalTasks,
        completed: personalReport.overview.completedTasks,
        pending: personalReport.overview.pendingTasks,
        overdue: personalReport.overview.overdueTasks,
        completionRate: personalReport.overview.completionRate,
        recurrenceConsistency: personalReport.recurrenceConsistency.consistencyRate,
        previousMonthCompletedDelta:
          personalReport.comparisonWithPreviousMonth.completedDelta,
        topCategories: personalReport.categoryBreakdown.map(c => ({
          name: c.name,
          total: c.total,
          completed: c.completed,
          completionRate: c.completionRate,
        })),
      },
    });

    await prisma.$transaction(async tx => {
      const delivery = existing
        ? await tx.monthlyReportDelivery.update({
            where: { id: existing.id },
            data: {
              status: MonthlyReportStatus.PENDING,
              lastError: null,
              failedAt: null,
              generatedAt: now,
            },
          })
        : await tx.monthlyReportDelivery.create({
            data: {
              recipientUserId: emp.id,
              reportType: MonthlyReportType.EMPLOYEE_MONTHLY,
              reportingPeriodStart: period.start,
              reportingPeriodEnd: period.end,
              timezone: orgTimezone,
              status: MonthlyReportStatus.PENDING,
              idempotencyKey: baseIdemKey,
              generatedAt: now,
            },
          });

      const outboxKey = existing
        ? `${baseIdemKey}:RETRY:${now.getTime()}`
        : `${baseIdemKey}:OUTBOX`;

      await tx.notificationOutbox.create({
        data: {
          idempotencyKey: outboxKey,
          userId: emp.id,
          monthlyReportDeliveryId: delivery.id,
          channel: OutboxChannel.RESEND,
          eventType: NotificationType.PERSONAL_MONTHLY_REPORT,
          status: 'PENDING',
          payload: {
            templateType: 'MONTHLY_REPORT',
            suppressCc: true,
            to: emp.email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
          } as unknown as Prisma.InputJsonValue,
        },
      });
    });

    enqueuedEmployeeReports += 1;
  }

  return {
    monthLabel: period.monthLabel,
    reportingPeriodStart: period.start.toISOString(),
    reportingPeriodEnd: period.end.toISOString(),
    isCompleteMonth: true,
    enqueuedEmployeeReports,
    enqueuedAdminReports,
    skippedAlreadyGenerated,
    skippedEmailDisabled,
  };
}
