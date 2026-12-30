import { verifyCode } from '../verification/verification.service.js';
import { acceptance } from '../policies/policy.service.js';
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../../config/database.js';
import type { Prisma } from '../../generated/prisma/client.js';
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

const issueRefreshToken = async (userId: string, db: Prisma.TransactionClient = prisma) => {
  const refreshToken = createRefreshTokenValue();
  await db.refreshToken.create({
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

  const consume = await verifyCode('register', email, params.code);
  const hashedPassword = await bcrypt.hash(password, 10);

  return prisma.$transaction(async tx => {
    await consume(tx);
    return tx.user.create({
      data: {
        name,
        email,
        passwordHash: hashedPassword,
        emailVerifiedAt: new Date(),
        policyAcceptances: { create: acceptance('REGISTRATION', params.policy) },
      },
      select: publicUserSelect,
    });
  });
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

  const { sessionVersion, refreshToken } = await prisma.$transaction(async (tx) => {
    const updateUser = await tx.user.update({
      where: { id: user.id, passwordHash, email },
      data: {
        sessionVersion: { increment: 1 },
      },
      select: {
        sessionVersion: true,
      },
    });

    // A new login replaces prior refresh tokens so older sessions cannot renew.
    await tx.refreshToken.deleteMany({ where: { userId: user.id } });
    const nextRefreshToken = await issueRefreshToken(user.id, tx);

    return { sessionVersion: updateUser.sessionVersion, refreshToken: nextRefreshToken };
  });

  const jwtToken = signAccessToken(user.id, sessionVersion);

  return { user: publicUser, jwtToken, refreshToken };
};

const isPrismaRecordNotFound = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025';

export const refreshService = async (params: z.infer<typeof RefreshParamsSchema>) => {
  const tokenHash = hashRefreshToken(params.refreshToken);

  const outcome = await prisma.$transaction(async (tx) => {
    const stored = await tx.refreshToken.findUnique({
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
      return { status: 'expired' as const, expiredId: stored.id };
    }

    // Rotate: one-time use. Replayed or concurrent tokens fail after this delete.
    try {
      await tx.refreshToken.delete({ where: { id: stored.id } });
    } catch (error) {
      if (isPrismaRecordNotFound(error)) {
        throw new AppError(401, 'INVALID_TOKEN', 'Invalid refresh token');
      }
      throw error;
    }

    const refreshToken = await issueRefreshToken(stored.user.id, tx);
    return { status: 'rotated' as const, user: stored.user, refreshToken };
  });

  if (outcome.status === 'expired') {
    await prisma.refreshToken.delete({ where: { id: outcome.expiredId } });
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid refresh token');
  }

  const { sessionVersion, ...publicUser } = outcome.user;
  const jwtToken = signAccessToken(publicUser.id, sessionVersion);

  return { user: publicUser, jwtToken, refreshToken: outcome.refreshToken };
};

export const logoutService = async (userId: string) => {
  await prisma.$transaction(async (tx) => {
    // Advance sessionVersion so active access tokens are immediately rejected by requireAuth.
    await tx.user.update({
      where: { id: userId },
      data: {
        sessionVersion: { increment: 1 },
      },
      select: {
        sessionVersion: true,
      },
    });

    await tx.refreshToken.deleteMany({ where: { userId } });
  });
};
