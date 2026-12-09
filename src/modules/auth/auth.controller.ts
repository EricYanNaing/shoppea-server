import type { RequestHandler } from 'express';
import { registerService, loginService, refreshService, logoutService } from './auth.service.js';
import { RegisterParamsSchema, LoginParamsSchema, RefreshParamsSchema } from './auth.types.js';
import { z } from 'zod';
import { apiResponse } from '../../utils/api-response.js';
import type { AuthenticatedLocals } from '../../middleware/auth.middleware.js';

export const register: RequestHandler = async (req, res) => {
  const result = await registerService(req.body as z.infer<typeof RegisterParamsSchema>);
  res.status(201).json(apiResponse('Register successfully', result));
};

export const login: RequestHandler = async (req, res) => {
  const result = await loginService(req.body as z.infer<typeof LoginParamsSchema>);
  res.status(200).json(apiResponse('Login successfully', result));
};

export const refresh: RequestHandler = async (req, res) => {
  const result = await refreshService(req.body as z.infer<typeof RefreshParamsSchema>);
  res.status(200).json(apiResponse('Token refreshed successfully', result));
};

export const logout: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  await logoutService(user.id);
  res.status(200).json(apiResponse('Logout successfully', null));
};

export const me: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  res.status(200).json(apiResponse('Authenticated user retrieved successfully', user));
};