import { NextFunction, Request, Response, Router } from 'express';
import { AppEnv } from '../../config/env';
import {
  createAuthenticateJwt,
  requirePasswordChanged,
  requireRole,
} from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import {
  adminPerformanceFilterQuerySchema,
  adminTeamAnalyticsQuerySchema,
  analyticsRangeQuerySchema,
  heatmapQuerySchema,
  monthlyReportQuerySchema,
  triggerMonthlyReportBodySchema,
} from './analytics.schema';
import { generateAndEnqueueMonthlyReports } from './monthlyReport.service';
import {
  exportAdminOrgAnalyticsCsv,
  getAdminEmployeePerformanceBreakdown,
  getAdminOrgAnalyticsSummary,
  getAdminOrgMonthlyReport,
  getAdminOrgStatusDistribution,
  getAdminOrgTaskTrends,
  getAdminTeamAnalytics,
  getAdminWorkloadDistribution,
  getEmployeeOwnOrgAnalytics,
} from './orgAnalytics.service';
import {
  exportPersonalAnalyticsCsv,
  getPersonalAnalyticsSummary,
  getPersonalCalendarHeatmap,
  getPersonalCategoryBreakdown,
  getPersonalMonthlyReport,
  getPersonalPriorityBreakdown,
  getPersonalRecurrenceConsistency,
  getPersonalStatusDistribution,
  getPersonalTrends,
} from './personalAnalytics.service';

export function createAnalyticsRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);
  const requireAdmin = requireRole('ADMIN');

  // Personal Analytics — Strictly Owner-Scoped (req.auth.userId ONLY; no userId query/param accepted)
  router.get(
    '/personal-productivity/summary',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid analytics range parameters');
        }
        const summary = await getPersonalAnalyticsSummary(req.auth!.userId, parsed.data);
        sendSuccess(res, summary);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/trends',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid trend parameters');
        }
        const trends = await getPersonalTrends(req.auth!.userId, parsed.data);
        sendSuccess(res, trends);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/status-distribution',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid date range parameters');
        }
        const distribution = await getPersonalStatusDistribution(req.auth!.userId, parsed.data);
        sendSuccess(res, distribution);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/category-breakdown',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid date range parameters');
        }
        const data = await getPersonalCategoryBreakdown(req.auth!.userId, parsed.data);
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/priority-breakdown',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid date range parameters');
        }
        const data = await getPersonalPriorityBreakdown(req.auth!.userId, parsed.data);
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/recurrence-consistency',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid date range parameters');
        }
        const data = await getPersonalRecurrenceConsistency(req.auth!.userId, parsed.data);
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/calendar-heatmap',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = heatmapQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid calendar heatmap query');
        }
        const heatmap = await getPersonalCalendarHeatmap(req.auth!.userId, parsed.data);
        sendSuccess(res, heatmap);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/monthly-report',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = monthlyReportQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid monthly report query');
        }
        const report = await getPersonalMonthlyReport(req.auth!.userId, parsed.data);
        sendSuccess(res, report);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/personal-productivity/export',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid export query parameters');
        }
        const { filename, csv } = await exportPersonalAnalyticsCsv(
          req.auth!.userId,
          parsed.data,
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.status(200).send(csv);
      } catch (err) {
        next(err);
      }
    },
  );

  // Employee's Own Organization Task Performance (Org Tasks Only)
  router.get(
    '/employee/org-analytics',
    authenticateJwt,
    requirePasswordChanged,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const report = await getEmployeeOwnOrgAnalytics(req.auth!.userId, parsed.data);
        sendSuccess(res, report);
      } catch (err) {
        next(err);
      }
    },
  );

  // Admin Organization Analytics (ADMIN Role Only — Strictly Zero Personal Data)
  router.get(
    '/admin/analytics/summary',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const summary = await getAdminOrgAnalyticsSummary(parsed.data);
        sendSuccess(res, summary);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/analytics/task-trends',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const trends = await getAdminOrgTaskTrends(parsed.data);
        sendSuccess(res, trends);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/analytics/status-distribution',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const dist = await getAdminOrgStatusDistribution(parsed.data);
        sendSuccess(res, dist);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/analytics/employee-performance',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = adminPerformanceFilterQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid employee filter query');
        }
        const perf = await getAdminEmployeePerformanceBreakdown(parsed.data);
        sendSuccess(res, perf);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/analytics/workload-distribution',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const data = await getAdminWorkloadDistribution(parsed.data);
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/analytics/monthly-report',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = monthlyReportQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid monthly report query');
        }
        const report = await getAdminOrgMonthlyReport({
          ...parsed.data,
          ianaTimeZone: env.ORG_TIMEZONE,
        });
        sendSuccess(res, report);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/analytics/monthly-reports/trigger',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    validateBody(triggerMonthlyReportBodySchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await generateAndEnqueueMonthlyReports({
          orgTimezone: env.ORG_TIMEZONE,
          year: req.body.year,
          month: req.body.month,
          force: req.body.force,
        });
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/analytics/teams',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = adminTeamAnalyticsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid team analytics query');
        }
        const data = await getAdminTeamAnalytics(parsed.data);
        sendSuccess(res, data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/analytics/export',
    authenticateJwt,
    requirePasswordChanged,
    requireAdmin,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = analyticsRangeQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid export query parameters');
        }
        const { filename, csv } = await exportAdminOrgAnalyticsCsv(parsed.data);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.status(200).send(csv);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
