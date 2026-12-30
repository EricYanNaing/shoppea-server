import type { RequestHandler } from 'express';
import bcrypt from 'bcrypt';
import { apiResponse } from '../../utils/api-response.js';
import { AppError } from '../../utils/app-error.js';
import { prisma } from '../../config/database.js';
import { issueCode, requestReset, resetPassword } from './verification.service.js';
import { requireMailer } from './verification.mail.js';

export const sendRegistration: RequestHandler = async (_, res) => {
  const { email, language } = res.locals.body;
  requireMailer();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw new AppError(409, 'EMAIL_ALREADY_IN_USE', 'Email already in use');
  }
  await issueCode('register', email, language);
  res.json(apiResponse('Code sent', null));
};

export const sendChange: RequestHandler = async (_, res) => {
  const { email, currentPassword, language } = res.locals.body;
  const actor = await prisma.user.findUnique({
    where: { id: res.locals.user.id }, select: { id: true, passwordHash: true, sessionVersion: true },
  });
  if (!actor || !await bcrypt.compare(currentPassword, actor.passwordHash)) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect password');
  }
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw new AppError(409, 'EMAIL_ALREADY_IN_USE', 'Email already in use');
  }
  await issueCode('change', email, language, actor);
  res.json(apiResponse('Code sent', null));
};

export const forgot: RequestHandler = (_, res) => {
  const { email, language } = res.locals.body;
  requireMailer();
  // Do not reveal account membership through provider latency, cooldowns or errors.
  void requestReset(email, language).catch(error => {
    if (!(error instanceof AppError && error.code === 'CODE_COOLDOWN')) console.warn('Reset email request failed');
  });
  res.status(202).json(apiResponse('If registered, a code will be sent', null));
};

export const reset: RequestHandler = async (_, res) => {
  const { email, code, password } = res.locals.body;
  await resetPassword(email, code, password);
  res.json(apiResponse('Password updated', null));
};
