import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../utils/app-error.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const getAllowedOrigins = () =>
  new Set(
    env.CORS_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );

export const corsMiddleware: RequestHandler = (req, res, next) => {
  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins();
  const isAllowedOrigin = origin ? allowedOrigins.has(origin) : false;

  if (origin) {
    res.setHeader('Vary', 'Origin');
    if (isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
  }

  if (req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin) {
      throw new AppError(403, 'FORBIDDEN', 'Origin not allowed');
    }
    res.sendStatus(204);
    return;
  }

  // Reject cross-origin browser state mutations when cookies are used for auth.
  if (origin && !isAllowedOrigin && STATE_CHANGING_METHODS.has(req.method)) {
    throw new AppError(403, 'FORBIDDEN', 'Origin not allowed');
  }

  next();
};
