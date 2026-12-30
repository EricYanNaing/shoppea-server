import { createHash } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { sendRegistration, sendChange, forgot, reset } from './verification.controller.js';
import { destination, changeDestination, resetInput } from './verification.validation.js';

// Additional per-instance burst protection alongside the shared database cooldown.
const requests = new Map<string, number>();
setInterval(() => requests.clear(), 600_000).unref();
function countRequest(key: string, maximum: number) {
  const count = (requests.get(key) ?? 0) + 1;
  if (count > maximum) throw new AppError(429, 'RATE_LIMITED', 'Too many requests');
  requests.set(key, count);
}
const limit: RequestHandler = (req, res, next) => {
  // A reverse proxy can share one socket address across many customers.
  countRequest('ip:' + req.ip, 200);
  const target = createHash('sha256').update(res.locals.body.email).digest('hex');
  countRequest('target:' + target, 20);
  if (res.locals.user) countRequest('user:' + res.locals.user.id, 20);
  next();
};

export const verificationRouter = Router();
verificationRouter.post('/registration-code', validate(destination, 'body'), limit, sendRegistration);
verificationRouter.post('/email-change-code', requireAuth, validate(changeDestination, 'body'), limit, sendChange);
verificationRouter.post('/forgot-password', validate(destination, 'body'), limit, forgot);
verificationRouter.post('/reset-password', validate(resetInput, 'body'), limit, reset);
