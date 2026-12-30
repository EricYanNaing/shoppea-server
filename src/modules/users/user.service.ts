import { verifyCode } from '../verification/verification.service.js';
import bcrypt from 'bcrypt';
import { prisma } from '../../config/database.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../utils/app-error.js';
import { isAdmin } from '../../utils/authorization.js';
import { publicUserSelect, type PublicUser } from './user.types.js';
import type {
  AdminResetPasswordInput,
  AdminUpdateUserInput,
  UpdateMeInput,
  UserListQuery,
} from './user.validation.js';

const hasPrismaCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === code;

export async function getDelivery(id: string) {
  const { delivery } = await prisma.user.findUniqueOrThrow({ where: { id }, select: { delivery: true } });
  return delivery ?? { phone: '', address: null };
}

export async function findUserById(id: string): Promise<PublicUser | null> {
  return prisma.user.findUnique({ where: { id }, select: publicUserSelect });
}

export async function findUserByEmail(email: string): Promise<PublicUser | null> {
  return prisma.user.findUnique({ where: { email }, select: publicUserSelect });
}

export async function getUserByIdOrThrow(id: string): Promise<PublicUser> {
  const user = await findUserById(id);
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }
  return user;
}

export type UpdateOwnProfileResult = {
  user: PublicUser;
  sessionRevoked: boolean;
};

// Unified self-service update for name, email, and/or password.
export async function updateOwnProfile(
  userId: string,
  data: UpdateMeInput,
): Promise<UpdateOwnProfileResult> {
  const isChangingEmail = data.email !== undefined;
  const isChangingPassword = data.newPassword !== undefined;
  const isSensitiveChange = isChangingEmail || isChangingPassword;

  if (!isSensitiveChange) {
    try {
      const user = await prisma.user.update({
        where: { id: userId },
        data: { name: data.name, delivery: data.delivery },
        select: publicUserSelect,
      });
      return { user, sessionRevoked: false };
    } catch (error) {
      if (hasPrismaCode(error, 'P2025')) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }
      throw error;
    }
  }

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, passwordHash: true, sessionVersion: true },
  });

  if (!existing) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  if (!data.currentPassword) {
    throw new AppError(400, 'VALIDATION_ERROR', 'currentPassword is required when changing email or password');
  }

  const isCurrentValid = await bcrypt.compare(data.currentPassword, existing.passwordHash);
  if (!isCurrentValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
  }

  if (isChangingEmail && data.email === existing.email.trim().toLowerCase()) {
    throw new AppError(400, 'EMAIL_UNCHANGED', 'New email must be different from current email');
  }

  // Hash before entering the transaction so bcrypt work does not hold a DB lock.
  const consume = data.email ? await verifyCode('change', data.email, data.code!, existing) : undefined;
  const nextPasswordHash = isChangingPassword ? await bcrypt.hash(data.newPassword!, 10) : undefined;

  try {
    const user = await prisma.$transaction(async (tx) => {
      if (isChangingEmail) {
        await consume!(tx);
        const taken = await tx.user.findUnique({
          where: { email: data.email! },
          select: { id: true },
        });
        if (taken) {
          throw new AppError(409, 'EMAIL_ALREADY_IN_USE', 'Email is already in use');
        }
      }

      const updateData: Prisma.UserUpdateInput = {
        delivery: data.delivery,
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(isChangingEmail ? { email: data.email!, emailVerifiedAt: new Date() } : {}),
        ...(nextPasswordHash !== undefined ? { passwordHash: nextPasswordHash } : {}),
        // Rotate sessionVersion so active access tokens stop working after credential changes.
        sessionVersion: { increment: 1 },
      };

      const updated = await tx.user.update({
        where: { id: userId, sessionVersion: existing.sessionVersion },
        data: updateData,
        select: publicUserSelect,
      });

      await tx.refreshToken.deleteMany({ where: { userId } });
      return updated;
    });

    return { user, sessionRevoked: true };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (hasPrismaCode(error, 'P2002')) {
      throw new AppError(409, 'EMAIL_ALREADY_IN_USE', 'Email is already in use');
    }
    if (hasPrismaCode(error, 'P2025')) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }
    throw error;
  }
}

export async function listUsers({ page, limit, keyword, role }: UserListQuery) {
  const escapedKeyword = keyword?.replace(/[\\%_]/g, '\\$&');
  const where: Prisma.UserWhereInput = {
    ...(role ? { role } : {}),
    ...(escapedKeyword
      ? {
          OR: [
            { name: { contains: escapedKeyword } },
            { email: { contains: escapedKeyword } },
          ],
        }
      : {}),
  };

  const [data, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      select: publicUserSelect,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
    prisma.user.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

  return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function adminUpdateUser(
  actor: PublicUser,
  targetUserId: string,
  data: AdminUpdateUserInput,
): Promise<PublicUser> {
  if (!isAdmin(actor)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }

  return prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, role: true },
    });

    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }

    const isRoleChanging = data.role !== undefined && data.role !== target.role;

    if (actor.id === targetUserId && data.role !== undefined && data.role !== 'ADMIN') {
      throw new AppError(400, 'CANNOT_DEMOTE_SELF', 'Admins cannot remove their own ADMIN role');
    }

    if (isRoleChanging && target.role === 'ADMIN') {
      const adminCount = await tx.user.count({ where: { role: 'ADMIN' } });
      if (adminCount <= 1) {
        throw new AppError(400, 'LAST_ADMIN', 'Cannot demote the last remaining ADMIN user');
      }
    }

    const updateData: Prisma.UserUpdateInput = {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.role !== undefined ? { role: data.role } : {}),
      ...(isRoleChanging ? { sessionVersion: { increment: 1 } } : {}),
    };

    const updated = await tx.user.update({
      where: { id: targetUserId },
      data: updateData,
      select: publicUserSelect,
    });

    if (isRoleChanging) {
      // Force the target user to re-authenticate so stale sessions cannot linger after a role change.
      await tx.refreshToken.deleteMany({ where: { userId: targetUserId } });
    }

    return updated;
  });
}

export async function adminResetUserPassword(
  actor: PublicUser,
  targetUserId: string,
  data: AdminResetPasswordInput,
): Promise<void> {
  if (!isAdmin(actor)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }

  // Require currentPassword verification for changing an admin's own password.
  if (actor.id === targetUserId) {
    throw new AppError(
      400,
      'USE_SELF_PROFILE_ENDPOINT',
      'Use PATCH /api/v1/users/me to change your own password',
    );
  }

  // Hash before entering the transaction so bcrypt work does not hold a DB lock.
  const passwordHash = await bcrypt.hash(data.newPassword, 10);

  await prisma.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });

    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }

    // Revoke active access and refresh tokens so the target user must log in with the new password.
    await tx.user.update({
      where: { id: targetUserId },
      data: {
        passwordHash,
        sessionVersion: { increment: 1 },
      },
      select: { id: true },
    });

    await tx.refreshToken.deleteMany({ where: { userId: targetUserId } });
  });
}

export async function adminDeleteUser(actor: PublicUser, targetUserId: string): Promise<void> {
  if (!isAdmin(actor)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }

  if (actor.id === targetUserId) {
    throw new AppError(400, 'CANNOT_DELETE_SELF', 'Admins cannot delete their own account');
  }

  try {
    await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true },
      });

      if (!target) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
      }

      if (target.role === 'ADMIN') {
        const adminCount = await tx.user.count({ where: { role: 'ADMIN' } });
        if (adminCount <= 1) {
          throw new AppError(400, 'LAST_ADMIN', 'Cannot delete the last remaining ADMIN user');
        }
      }

      await tx.user.delete({ where: { id: targetUserId } });
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (hasPrismaCode(error, 'P2003')) {
      throw new AppError(
        409,
        'USER_HAS_OWNED_RESOURCES',
        'Cannot delete user while they still own stores or related resources',
      );
    }
    if (hasPrismaCode(error, 'P2025')) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }
    throw error;
  }
}
