import type { RequestHandler } from 'express';
import type { AuthenticatedLocals } from '../../middleware/auth.middleware.js';
import { apiResponse } from '../../utils/api-response.js';
import { clearAuthCookies } from '../../utils/cookies.js';
import {
  getDelivery, adminDeleteUser,
  adminResetUserPassword,
  adminUpdateUser,
  getUserByIdOrThrow,
  listUsers,
  updateOwnProfile,
} from './user.service.js';
import type {
  AdminResetPasswordInput,
  AdminUpdateUserInput,
  UpdateMeInput,
  UserIdParams,
  UserListQuery,
} from './user.validation.js';

export const getMyDelivery: RequestHandler = async (_req, res) => {
  res.json(apiResponse('Delivery retrieved', await getDelivery(res.locals.user.id)));
};

export const getMe: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  res.status(200).json(apiResponse('User profile retrieved successfully', user));
};

export const updateMe: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const body = res.locals.body as UpdateMeInput;
  const { user: updated, sessionRevoked } = await updateOwnProfile(user.id, body);
  if (sessionRevoked) {
    clearAuthCookies(res);
  }
  res.status(200).json(
    apiResponse(
      sessionRevoked ? 'Profile updated successfully. Please log in again' : 'Profile updated successfully',
      updated,
    ),
  );
};

export const getUsers: RequestHandler = async (_req, res) => {
  const query = res.locals.query as UserListQuery;
  const result = await listUsers(query);
  res.status(200).json(apiResponse('Users retrieved successfully', result.data, result.meta));
};

export const getUserById: RequestHandler = async (_req, res) => {
  const { id } = res.locals.params as UserIdParams;
  const user = await getUserByIdOrThrow(id);
  res.status(200).json(apiResponse('User retrieved successfully', user));
};

export const updateUserById: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as UserIdParams;
  const body = res.locals.body as AdminUpdateUserInput;
  const updated = await adminUpdateUser(user, id, body);
  res.status(200).json(apiResponse('User updated successfully', updated));
};

export const resetUserPasswordById: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as UserIdParams;
  const body = res.locals.body as AdminResetPasswordInput;
  await adminResetUserPassword(user, id, body);
  res.status(200).json(apiResponse('User password reset successfully', null));
};

export const deleteUserById: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as UserIdParams;
  await adminDeleteUser(user, id);
  res.status(200).json(apiResponse('User deleted successfully', null));
};
