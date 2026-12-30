import type { RequestHandler } from 'express';
import { registerService, loginService, refreshService, logoutService } from './auth.service.js';
import { RegisterParamsSchema, LoginParamsSchema } from './auth.types.js';
import { z } from 'zod';
import { apiResponse } from '../../utils/api-response.js';
import type { AuthenticatedLocals } from '../../middleware/auth.middleware.js';
import { AppError } from '../../utils/app-error.js';
import {
  clearAuthCookies,
  clearRefreshCookie,
  getCookie,
  REFRESH_TOKEN_COOKIE,
  setAuthCookies,
} from '../../utils/cookies.js';

export const register: RequestHandler = async (req, res) => {
  const result = await registerService(res.locals.body as z.infer<typeof RegisterParamsSchema>);
  res.status(201).json(apiResponse('Register successfully', result));
};

export const login: RequestHandler = async (req, res) => {
  const result = await loginService(req.body as z.infer<typeof LoginParamsSchema>);
  setAuthCookies(res, { accessToken: result.jwtToken, refreshToken: result.refreshToken });
  res.status(200).json(apiResponse('Login successfully', { user: result.user }));
};

export const refresh: RequestHandler = async (req, res) => {
  const refreshToken = getCookie(req, REFRESH_TOKEN_COOKIE)?.trim();
  if (!refreshToken) {
    clearRefreshCookie(res);
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid refresh token');
  }

  let result;
  try {
    result = await refreshService({ refreshToken });
  } catch (error) {
    if (error instanceof AppError && error.code === 'INVALID_TOKEN') {
      clearRefreshCookie(res);
    }
    throw error;
  }

  setAuthCookies(res, { accessToken: result.jwtToken, refreshToken: result.refreshToken });
  res.status(200).json(apiResponse('Token refreshed successfully', { user: result.user }));
};

export const logout: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  await logoutService(user.id);
  clearAuthCookies(res);
  res.status(200).json(apiResponse('Logout successfully', null));
};

export const me: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  res.status(200).json(apiResponse('Authenticated user retrieved successfully', user));
};