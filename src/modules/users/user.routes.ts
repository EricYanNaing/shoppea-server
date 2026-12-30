import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import {
  deleteUserById,
  getMe, getMyDelivery,
  getUserById,
  getUsers,
  resetUserPasswordById,
  updateMe,
  updateUserById,
} from './user.controller.js';
import {
  adminResetPasswordSchema,
  adminUpdateUserSchema,
  updateMeSchema,
  userIdParamsSchema,
  userListQuerySchema,
} from './user.validation.js';

export const userRouter = Router();

// Fail closed: every users endpoint requires an authenticated session.
userRouter.use(requireAuth);

// Self-service routes (must be registered before /:id).
userRouter.get('/me/delivery', getMyDelivery);
userRouter.get('/me', getMe);
userRouter.patch('/me', validate(updateMeSchema, 'body'), updateMe);

// Admin-only user management routes.
userRouter.get('/', requireRole('ADMIN'), validate(userListQuerySchema, 'query'), getUsers);
userRouter.get('/:id', requireRole('ADMIN'), validate(userIdParamsSchema, 'params'), getUserById);
userRouter.patch(
  '/:id',
  requireRole('ADMIN'),
  validate(userIdParamsSchema, 'params'),
  validate(adminUpdateUserSchema, 'body'),
  updateUserById,
);
userRouter.patch(
  '/:id/password',
  requireRole('ADMIN'),
  validate(userIdParamsSchema, 'params'),
  validate(adminResetPasswordSchema, 'body'),
  resetUserPasswordById,
);
userRouter.delete('/:id', requireRole('ADMIN'), validate(userIdParamsSchema, 'params'), deleteUserById);
