import { UserRole } from '@prisma/client';
import 'express';

export interface AuthContext {
  userId: string;
  role: UserRole;
  mustChangePassword: boolean;
  organizationId: string;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthContext;
    }
  }
}

export {};
