import type { RequestHandler } from 'express';
import type { Role } from '../generated/prisma/enums.js';
import type { AuthenticatedLocals } from './auth.middleware.js';
import { AppError } from '../utils/app-error.js';

/**
 * Enforces role-based access control on authenticated routes.
 * Must be registered after `requireAuth`.
 */
export function requireRole(...allowedRoles: Role[]): RequestHandler {
  return (_req, res, next) => {
    const user = (res.locals as Partial<AuthenticatedLocals>).user;
    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    if (allowedRoles.length === 0 || !allowedRoles.includes(user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }

    next();
  };
}
