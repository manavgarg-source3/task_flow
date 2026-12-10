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
  addTeamMembersSchema,
  assignTeamLeadSchema,
  createTeamSchema,
  listTeamMembersQuerySchema,
  listTeamsQuerySchema,
  memberParamsSchema,
  setPrimaryTeamSchema,
  teamHistoryQuerySchema,
  updateTeamSchema,
  updateTeamStatusSchema,
  uuidParamSchema,
} from './teams.schema';
import {
  addTeamMembers,
  assignTeamLead,
  createTeam,
  getAdminEmployeeTeams,
  getEmployeeTeamMembershipHistory,
  getMyEmployeeTeams,
  getTeamDetails,
  getTeamMembershipHistory,
  listTeamMembers,
  listTeams,
  removeTeamMember,
  setEmployeePrimaryTeam,
  setTeamStatus,
  updateTeam,
} from './teams.service';

function parseUuidId(params: Record<string, unknown>, label = 'team ID'): string {
  const parsed = uuidParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', `Invalid ${label}`);
  }
  return parsed.data.id;
}

export function createTeamsRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  // Admin Team Management Endpoints
  router.use('/admin/teams', authenticateJwt, requirePasswordChanged, requireRole('ADMIN'));

  router.get(
    '/admin/teams',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listTeamsQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listTeams(parsed.data, req.auth!.userId);
        sendSuccess(res, { teams: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/teams',
    validateBody(createTeamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createTeam(req.body, req.auth!.userId);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/teams/:id',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const teamId = parseUuidId(req.params);
        const result = await getTeamDetails(teamId, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/teams/:id',
    validateBody(updateTeamSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const teamId = parseUuidId(req.params);
        const result = await updateTeam(teamId, req.body, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/teams/:id/status',
    validateBody(updateTeamStatusSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const teamId = parseUuidId(req.params);
        const result = await setTeamStatus(
          teamId,
          req.body.status,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/teams/:id/members',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const teamId = parseUuidId(req.params);
        const parsed = listTeamMembersQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listTeamMembers(
          teamId,
          Boolean(parsed.data.includeInactive),
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/teams/:id/members',
    validateBody(addTeamMembersSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const teamId = parseUuidId(req.params);
        const result = await addTeamMembers(teamId, req.body, req.auth!.userId);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/admin/teams/:id/members/:employeeId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = memberParamsSchema.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Invalid team or employee identifier',
          );
        }
        const result = await removeTeamMember(
          parsed.data.id,
          parsed.data.employeeId,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/teams/:id/lead',
    validateBody(assignTeamLeadSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const teamId = parseUuidId(req.params);
        const result = await assignTeamLead(
          teamId,
          req.body.leadEmployeeId,
          req.auth!.userId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/teams/:id/history',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const teamId = parseUuidId(req.params);
        const parsed = teamHistoryQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await getTeamMembershipHistory(
          teamId,
          parsed.data,
          req.auth!.userId,
        );
        sendSuccess(
          res,
          { team: result.team, events: result.events },
          200,
          result.meta,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  // Admin Employee Team Integration Endpoints
  router.get(
    '/admin/employees/:id/teams',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const employeeId = parseUuidId(req.params, 'employee ID');
        const result = await getAdminEmployeeTeams(employeeId, req.auth!.userId);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/employees/:id/team-history',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const employeeId = parseUuidId(req.params, 'employee ID');
        const parsed = teamHistoryQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await getEmployeeTeamMembershipHistory(
          employeeId,
          parsed.data,
          req.auth!.userId,
        );
        sendSuccess(
          res,
          {
            employee: result.employee,
            stints: result.stints,
            events: result.events,
          },
          200,
          result.meta,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  const handleSetPrimary = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const employeeId = parseUuidId(req.params, 'employee ID');
      const result = await setEmployeePrimaryTeam(
        employeeId,
        req.body.teamId,
        req.auth!.userId,
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  };

  router.put(
    '/admin/employees/:id/primary-team',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    validateBody(setPrimaryTeamSchema),
    handleSetPrimary,
  );

  router.patch(
    '/admin/employees/:id/primary-team',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('ADMIN'),
    validateBody(setPrimaryTeamSchema),
    handleSetPrimary,
  );

  // Employee Read-Only Own Team Memberships
  router.get(
    '/employee/teams',
    authenticateJwt,
    requirePasswordChanged,
    requireRole('EMPLOYEE'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await getMyEmployeeTeams(
          req.auth!.userId,
          req.auth!.organizationId,
        );
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
