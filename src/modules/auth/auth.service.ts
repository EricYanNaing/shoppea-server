import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../../config/database.js';
import { AppError } from '../../utils/app-error.js';
import bcrypt from 'bcrypt';
import { RegisterParamsSchema, LoginParamsSchema, RefreshParamsSchema } from './auth.types.js';
import { z } from 'zod';
import { publicUserSelect } from '../users/user.types.js';
import { env } from '../../config/env.js';
import jwt from 'jsonwebtoken';

const ACCESS_TOKEN_EXPIRES_IN = '1h';
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashRefreshToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

const createRefreshTokenValue = () => randomBytes(32).toString('base64url');

const signAccessToken = (userId: string, sessionVersion: number) =>
  jwt.sign({ id: userId, sessionVersion }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_EXPIRES_IN,
  });

const issueRefreshToken = async (userId: string) => {
  const refreshToken = createRefreshTokenValue();
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });
  return refreshToken;
};

export const registerService = async (params: z.infer<typeof RegisterParamsSchema>) => {
  const { name, email, password, confirmPassword } = params;

  if (password !== confirmPassword) {
    throw new AppError(400, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw new AppError(400, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: hashedPassword,
    },
    select: publicUserSelect,
  });

  return user;
};

export const loginService = async (params: z.infer<typeof LoginParamsSchema>) => {
  const { email, password } = params;

  const user = await prisma.user.findUnique({
    where: { email },
    select: { ...publicUserSelect, passwordHash: true },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const { passwordHash, ...publicUser } = user;
  const isPasswordValid = await bcrypt.compare(password, passwordHash);

  if (!isPasswordValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  }

  const updateUser = await prisma.user.update({
    where: { id: user.id },
    where: { id: user.id },
    data: {
      sessionVersion: { increment: 1 },
    },
    select: {
      sessionVersion: true,
    },
  });

  // A new login replaces prior refresh tokens so older sessions cannot renew.
  await prisma.refreshToken.deleteMany({ where: { userId: user.id } });
  const refreshToken = await issueRefreshToken(user.id);
  const jwtToken = signAccessToken(user.id, updateUser.sessionVersion);

  return { user: publicUser, jwtToken, refreshToken };
};

export const refreshService = async (params: z.infer<typeof RefreshParamsSchema>) => {
  const tokenHash = hashRefreshToken(params.refreshToken);

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      expiresAt: true,
      user: {
        select: {
          ...publicUserSelect,
          sessionVersion: true,
        },
      },
    },
  });

  if (!stored) {
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid refresh token');
  }

  if (stored.expiresAt.getTime() <= Date.now()) {
    await prisma.refreshToken.delete({ where: { id: stored.id } });
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid refresh token');
  }

  // Rotate: one-time use. Replayed tokens fail after this delete.
  await prisma.refreshToken.delete({ where: { id: stored.id } });
  const refreshToken = await issueRefreshToken(stored.user.id);
  const { sessionVersion, ...publicUser } = stored.user;
  const jwtToken = signAccessToken(publicUser.id, sessionVersion);

  return { user: publicUser, jwtToken, refreshToken };
};
