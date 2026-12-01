import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { publicUserSelect, type PublicUser } from '../modules/users/user.types.js';
import { AppError } from '../utils/app-error.js';

export type AuthenticatedLocals = {
  user: PublicUser;
};

export const requireAuth: RequestHandler = async (req, res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token');
  }

  if (typeof payload.id !== 'string' || typeof payload.sessionVersion !== 'number') {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token');
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.id },
    select: { ...publicUserSelect, sessionVersion: true },
  });

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token');
  }

  // A newer login increments sessionVersion; older access tokens must stop working.
  if (user.sessionVersion !== payload.sessionVersion) {
    throw new AppError(401, 'SESSION_INVALIDATED', 'Session has been invalidated');
  }

  const { sessionVersion: _sessionVersion, ...publicUser } = user;
  (res.locals as AuthenticatedLocals).user = publicUser;
  next();
};
