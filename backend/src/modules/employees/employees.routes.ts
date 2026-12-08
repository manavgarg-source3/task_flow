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
  createEmployeeSchema,
  listEmployeesQuerySchema,
  performanceQuerySchema,
  updateEmployeeSchema,
  updateEmployeeStatusSchema,
  uuidParamSchema,
} from './employees.schema';
import {
  createEmployee,
  getEmployeeDetails,
  getEmployeePerformance,
  listEmployees,
  setEmployeeActiveStatus,
  updateEmployeeProfile,
} from './employees.service';

function parseUuidId(params: Record<string, unknown>): string {
  const parsed = uuidParamSchema.safeParse(params);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid employee ID');
  }
  return parsed.data.id;
}

export function createEmployeesRouter(env: AppEnv): Router {
  const router = Router();
  const authenticateJwt = createAuthenticateJwt(env);

  router.use('/admin/employees', authenticateJwt, requirePasswordChanged, requireRole('ADMIN'));

  router.get(
    '/admin/employees',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = listEmployeesQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters');
        }
        const result = await listEmployees(parsed.data);
        sendSuccess(res, { employees: result.items }, 200, result.meta);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/employees',
    validateBody(createEmployeeSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await createEmployee(req.body, req.auth!.userId);
        sendSuccess(res, result, 201);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/employees/:id',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseUuidId(req.params);
        const result = await getEmployeeDetails(id);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/employees/:id',
    validateBody(updateEmployeeSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseUuidId(req.params);
        const employee = await updateEmployeeProfile(
          id,
          req.body,
          req.auth!.userId,
        );
        sendSuccess(res, { employee });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/employees/:id/status',
    validateBody(updateEmployeeStatusSchema),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseUuidId(req.params);
        const employee = await setEmployeeActiveStatus(
          id,
          req.body.isActive,
          req.auth!.userId,
        );
        sendSuccess(res, { employee });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/employees/:id/performance',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = parseUuidId(req.params);
        const parsed = performanceQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invalid range parameter');
        }
        const result = await getEmployeePerformance(id, parsed.data.range);
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
