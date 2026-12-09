import { Router } from 'express';
import { RegisterParamsSchema, LoginParamsSchema, RefreshParamsSchema } from './auth.types.js';
import { register, login, refresh, logout, me } from './auth.controller.js';
import { validate } from '../../middleware/validate.middleware.js';
import { requireAuth } from '../../middleware/auth.middleware.js';

export const authRouter = Router();

authRouter.post('/register', validate(RegisterParamsSchema, 'body'), register);
authRouter.post('/login', validate(LoginParamsSchema, 'body'), login);
authRouter.post('/refresh', validate(RefreshParamsSchema, 'body'), refresh);
authRouter.post('/logout', requireAuth, logout);
authRouter.get('/me', requireAuth, me);