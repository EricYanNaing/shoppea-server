import { mockCode } from './verification-fixture.js';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { requireRole } from '../src/middleware/role.middleware.js';
import { publicUserSelect, type PublicUser } from '../src/modules/users/user.types.js';
import { AppError } from '../src/utils/app-error.js';
import { assertOwnerOrAdmin } from '../src/utils/authorization.js';

const now = new Date();

const customerUser: PublicUser = {
  id: 'customer-1',
  name: 'Customer One',
  email: 'customer@example.com',
  role: 'CUSTOMER',
  createdAt: now,
  updatedAt: now,
};

const merchantUser: PublicUser = {
  id: 'merchant-1',
  name: 'Merchant One',
  email: 'merchant@example.com',
  role: 'MERCHANT',
  createdAt: now,
  updatedAt: now,
};

const adminUser: PublicUser = {
  id: 'admin-1',
  name: 'Admin One',
  email: 'admin@example.com',
  role: 'ADMIN',
  createdAt: now,
  updatedAt: now,
};

const signAccessToken = (userId: string, sessionVersion = 1) =>
  jwt.sign({ id: userId, sessionVersion }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

const mockAuthenticatedUser = (user: PublicUser, sessionVersion = 1) => {
  vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ ...user, sessionVersion } as never);
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('requireRole middleware', () => {
  it('throws 401 UNAUTHORIZED when res.locals.user is missing', () => {
    const middleware = requireRole('ADMIN');
    expect(() => middleware({} as never, { locals: {} } as never, vi.fn())).toThrowError(
      new AppError(401, 'UNAUTHORIZED', 'Authentication required'),
    );
  });

  it('throws 403 FORBIDDEN when the user role is not allowed or list is empty', () => {
    const next = vi.fn();
    expect(() =>
      requireRole('ADMIN')({} as never, { locals: { user: customerUser } } as never, next),
    ).toThrowError(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));

    expect(() =>
      requireRole()({} as never, { locals: { user: adminUser } } as never, next),
    ).toThrowError(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
    expect(next).not.toHaveBeenCalled();
  });

  it('calls next when the user role is allowed', () => {
    const next = vi.fn();
    requireRole('MERCHANT', 'ADMIN')({} as never, { locals: { user: merchantUser } } as never, next);
    expect(next).toHaveBeenCalledOnce();
  });
});

describe('assertOwnerOrAdmin helper', () => {
  it('allows the resource owner', () => {
    expect(() => assertOwnerOrAdmin(merchantUser, merchantUser.id, 'store')).not.toThrow();
  });

  it('allows an ADMIN even when not the resource owner', () => {
    expect(() => assertOwnerOrAdmin(adminUser, merchantUser.id, 'store')).not.toThrow();
  });

  it('rejects non-admin non-owners with 403 FORBIDDEN', () => {
    expect(() => assertOwnerOrAdmin(customerUser, merchantUser.id, 'store')).toThrowError(
      new AppError(403, 'FORBIDDEN', 'You do not have permission to access this store'),
    );
  });
});

describe('self-service user routes (/api/v1/users/me)', () => {
  it('rejects unauthenticated access to /me routes', async () => {
    expect((await request(app).get('/api/v1/users/me')).status).toBe(401);
    expect((await request(app).patch('/api/v1/users/me').send({ name: 'New Name' })).status).toBe(401);
  });

  it('updates name without requiring currentPassword or revoking cookies, and rejects mass-assignment', async () => {
    mockAuthenticatedUser(customerUser);
    const emptyBody = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({});
    expect(emptyBody.status).toBe(400);
    expect(emptyBody.body.error.code).toBe('VALIDATION_ERROR');

    mockAuthenticatedUser(customerUser);
    const rejected = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({ name: 'Hacker', role: 'ADMIN' });

    expect(rejected.status).toBe(400);
    expect(rejected.body.error.code).toBe('VALIDATION_ERROR');
    expect(prisma.user.update).not.toHaveBeenCalled();

    mockAuthenticatedUser(customerUser);
    const rejectedSession = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({ name: 'Valid Name', sessionVersion: 99 });

    expect(rejectedSession.status).toBe(400);
    expect(prisma.user.update).not.toHaveBeenCalled();

    const updated = { ...customerUser, name: 'Updated Name' };
    mockAuthenticatedUser(customerUser);
    vi.mocked(prisma.user.update).mockResolvedValueOnce(updated as never);

    const response = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({ name: '  Updated Name  ' });

    expect(response.status).toBe(200);
    expect(response.body.data.name).toBe('Updated Name');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: customerUser.id },
      data: { name: 'Updated Name' },
      select: publicUserSelect,
    });
  });

  it('requires currentPassword and revokes sessions when changing password via PATCH /me', async () => {
    const oldHash = await bcrypt.hash('old-password', 4);

    mockAuthenticatedUser(customerUser);
    const missingCurrent = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({
        newPassword: 'new-password',
        confirmPassword: 'new-password',
      });
    expect(missingCurrent.status).toBe(400);
    expect(missingCurrent.body.error.code).toBe('VALIDATION_ERROR');

    mockAuthenticatedUser(customerUser);
    const orphanConfirm = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({
        name: 'Valid Name',
        confirmPassword: 'new-password',
      });
    expect(orphanConfirm.status).toBe(400);

    mockAuthenticatedUser(customerUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: customerUser.id,
      email: customerUser.email,
      passwordHash: oldHash,
    } as never);

    const wrongCurrent = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({
        currentPassword: 'wrong-password',
        newPassword: 'new-password',
        confirmPassword: 'new-password',
      });

    expect(wrongCurrent.status).toBe(401);
    expect(wrongCurrent.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(prisma.user.update).not.toHaveBeenCalled();

    mockAuthenticatedUser(customerUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: customerUser.id,
      email: customerUser.email,
      passwordHash: oldHash,
    } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce(customerUser as never);
    vi.mocked(prisma.refreshToken.deleteMany).mockResolvedValueOnce({ count: 2 });

    const response = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({
        currentPassword: 'old-password',
        newPassword: 'new-password',
        confirmPassword: 'new-password',
      });

    expect(response.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: customerUser.id },
      data: {
        passwordHash: expect.any(String),
        sessionVersion: { increment: 1 },
      },
      select: publicUserSelect,
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: customerUser.id } });

    const setCookies = response.headers['set-cookie'];
    const cookies = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
    expect(cookies.find((c) => c.startsWith('accessToken='))).toContain('accessToken=;');
    expect(cookies.find((c) => c.startsWith('refreshToken='))).toContain('refreshToken=;');
  });

  it('requires currentPassword, normalizes email, checks uniqueness, and supports combined updates via PATCH /me', async () => {
    const currentHash = await bcrypt.hash('my-password', 4);
    await mockCode('change', merchantUser.email, customerUser);

    mockAuthenticatedUser(customerUser);
    const missingCurrent = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({ email: 'new@example.com' });
    expect(missingCurrent.status).toBe(400);
    expect(missingCurrent.body.error.code).toBe('VALIDATION_ERROR');

    mockAuthenticatedUser(customerUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: customerUser.id,
      email: customerUser.email,
      passwordHash: currentHash,
    } as never);
    const wrongPassword = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({ email: 'new@example.com', code: '123456', currentPassword: 'wrong-password' });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(prisma.user.update).not.toHaveBeenCalled();

    mockAuthenticatedUser(customerUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: customerUser.id,
      email: customerUser.email,
      passwordHash: currentHash,
    } as never);
    const unchanged = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({ email: '  CUSTOMER@EXAMPLE.COM  ', code: '123456', currentPassword: 'my-password' });
    expect(unchanged.status).toBe(400);
    expect(unchanged.body.error.code).toBe('EMAIL_UNCHANGED');

    mockAuthenticatedUser(customerUser);
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce({ id: customerUser.id, email: customerUser.email, passwordHash: currentHash } as never)
      .mockResolvedValueOnce({ id: merchantUser.id } as never);
    const taken = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({ email: merchantUser.email, code: '123456', currentPassword: 'my-password' });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('EMAIL_ALREADY_IN_USE');

    mockAuthenticatedUser(merchantUser);
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce({ id: merchantUser.id, email: merchantUser.email, passwordHash: currentHash } as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.user.update).mockRejectedValueOnce(Object.assign(new Error('Unique violation'), { code: 'P2002' }));
    await mockCode('change', 'race@example.com', merchantUser);
    const raceConflict = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(merchantUser.id)}`)
      .send({ email: 'race@example.com', code: '123456', currentPassword: 'my-password' });
    expect(raceConflict.status).toBe(409);
    expect(raceConflict.body.error.code).toBe('EMAIL_ALREADY_IN_USE');

    await mockCode('change', 'new@example.com', customerUser);
    const updated = { ...customerUser, name: 'Brand New Name', email: 'new@example.com' };
    mockAuthenticatedUser(customerUser);
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce({ id: customerUser.id, email: customerUser.email, passwordHash: currentHash } as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.user.update).mockResolvedValueOnce(updated as never);
    vi.mocked(prisma.refreshToken.deleteMany).mockResolvedValueOnce({ count: 1 });

    const success = await request(app)
      .patch('/api/v1/users/me')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
      .send({
        name: '  Brand New Name  ',
        email: '  New@Example.COM  ',
        code: '123456', currentPassword: 'my-password',
        newPassword: 'updated-password',
        confirmPassword: 'updated-password',
      });

    expect(success.status).toBe(200);
    expect(success.body.data.name).toBe('Brand New Name');
    expect(success.body.data.email).toBe('new@example.com');
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: customerUser.id },
      data: {
        name: 'Brand New Name',
        email: 'new@example.com',
        emailVerifiedAt: expect.any(Date),
        passwordHash: expect.any(String),
        sessionVersion: { increment: 1 },
      },
      select: publicUserSelect,
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: customerUser.id } });

    const setCookies = success.headers['set-cookie'];
    const cookies = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
    expect(cookies.find((c) => c.startsWith('accessToken='))).toContain('accessToken=;');
    expect(cookies.find((c) => c.startsWith('refreshToken='))).toContain('refreshToken=;');
  });

  it('does not expose removed /me/email or self-service /me/password routes', async () => {
    mockAuthenticatedUser(customerUser);
    expect(
      (
        await request(app)
          .patch('/api/v1/users/me/email')
          .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
          .send({ email: 'new@example.com', currentPassword: 'my-password' })
      ).status,
    ).toBe(404);

    // Express matches /:id/password with id="me", which is blocked by requireRole('ADMIN').
    mockAuthenticatedUser(customerUser);
    expect(
      (
        await request(app)
          .patch('/api/v1/users/me/password')
          .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`)
          .send({ currentPassword: 'old', newPassword: 'new-password', confirmPassword: 'new-password' })
      ).status,
    ).toBe(403);
  });
});

describe('admin user management routes (/api/v1/users)', () => {
  it('blocks unauthenticated, CUSTOMER, and MERCHANT requests', async () => {
    expect((await request(app).get('/api/v1/users')).status).toBe(401);

    mockAuthenticatedUser(customerUser);
    const customerRes = await request(app)
      .get('/api/v1/users')
      .set('Cookie', `accessToken=${signAccessToken(customerUser.id)}`);
    expect(customerRes.status).toBe(403);
    expect(customerRes.body.error.code).toBe('FORBIDDEN');

    mockAuthenticatedUser(merchantUser);
    const merchantRes = await request(app)
      .patch(`/api/v1/users/${customerUser.id}`)
      .set('Cookie', `accessToken=${signAccessToken(merchantUser.id)}`)
      .send({ role: 'ADMIN' });
    expect(merchantRes.status).toBe(403);
    expect(merchantRes.body.error.code).toBe('FORBIDDEN');
  });

  it('allows ADMIN to list users with escaped keyword search and role filter', async () => {
    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([merchantUser] as never);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);

    const response = await request(app)
      .get('/api/v1/users?role=MERCHANT&keyword=100%_store&page=1&limit=10')
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`);

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.meta).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          role: 'MERCHANT',
          OR: [
            { name: { contains: '100\\%\\_store' } },
            { email: { contains: '100\\%\\_store' } },
          ],
        },
        select: publicUserSelect,
      }),
    );
  });

  it('allows ADMIN to change another user role and invalidates their active sessions', async () => {
    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: customerUser.id, role: 'CUSTOMER' } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...customerUser, role: 'MERCHANT' } as never);
    vi.mocked(prisma.refreshToken.deleteMany).mockResolvedValueOnce({ count: 1 });

    const response = await request(app)
      .patch(`/api/v1/users/${customerUser.id}`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({ role: 'MERCHANT' });

    expect(response.status).toBe(200);
    expect(response.body.data.role).toBe('MERCHANT');
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: customerUser.id },
      data: {
        role: 'MERCHANT',
        sessionVersion: { increment: 1 },
      },
      select: publicUserSelect,
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: customerUser.id } });
  });

  it('prevents ADMIN from demoting or deleting themselves', async () => {
    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: adminUser.id, role: 'ADMIN' } as never);

    const demoteSelf = await request(app)
      .patch(`/api/v1/users/${adminUser.id}`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({ role: 'CUSTOMER' });

    expect(demoteSelf.status).toBe(400);
    expect(demoteSelf.body.error.code).toBe('CANNOT_DEMOTE_SELF');

    mockAuthenticatedUser(adminUser);
    const deleteSelf = await request(app)
      .delete(`/api/v1/users/${adminUser.id}`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`);

    expect(deleteSelf.status).toBe(400);
    expect(deleteSelf.body.error.code).toBe('CANNOT_DELETE_SELF');
  });

  it('prevents demoting or deleting the last remaining ADMIN', async () => {
    const otherAdmin = { ...adminUser, id: 'admin-2' };

    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: otherAdmin.id, role: 'ADMIN' } as never);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);

    const demoteLast = await request(app)
      .patch(`/api/v1/users/${otherAdmin.id}`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({ role: 'CUSTOMER' });

    expect(demoteLast.status).toBe(400);
    expect(demoteLast.body.error.code).toBe('LAST_ADMIN');

    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: otherAdmin.id, role: 'ADMIN' } as never);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);

    const deleteLast = await request(app)
      .delete(`/api/v1/users/${otherAdmin.id}`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`);

    expect(deleteLast.status).toBe(400);
    expect(deleteLast.body.error.code).toBe('LAST_ADMIN');
  });

  it('returns 409 when deleting a user who still owns stores or related resources', async () => {
    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: merchantUser.id, role: 'MERCHANT' } as never);
    vi.mocked(prisma.user.delete).mockRejectedValueOnce(Object.assign(new Error('FK violation'), { code: 'P2003' }));

    const response = await request(app)
      .delete(`/api/v1/users/${merchantUser.id}`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('USER_HAS_OWNED_RESOURCES');
  });

  it('allows ADMIN to reset another user password and revokes their sessions', async () => {
    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: customerUser.id } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: customerUser.id } as never);
    vi.mocked(prisma.refreshToken.deleteMany).mockResolvedValueOnce({ count: 2 });

    const response = await request(app)
      .patch(`/api/v1/users/${customerUser.id}/password`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({
        newPassword: 'reset-password-123',
        confirmPassword: 'reset-password-123',
      });

    expect(response.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: customerUser.id },
      data: {
        passwordHash: expect.any(String),
        sessionVersion: { increment: 1 },
      },
      select: { id: true },
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: customerUser.id } });
  });

  it('blocks non-admin password reset, self-reset bypass, mismatched passwords, and missing users', async () => {
    const unauth = await request(app)
      .patch(`/api/v1/users/${customerUser.id}/password`)
      .send({ newPassword: 'reset-password-123', confirmPassword: 'reset-password-123' });
    expect(unauth.status).toBe(401);

    mockAuthenticatedUser(merchantUser);
    const merchantRes = await request(app)
      .patch(`/api/v1/users/${customerUser.id}/password`)
      .set('Cookie', `accessToken=${signAccessToken(merchantUser.id)}`)
      .send({ newPassword: 'reset-password-123', confirmPassword: 'reset-password-123' });
    expect(merchantRes.status).toBe(403);
    expect(merchantRes.body.error.code).toBe('FORBIDDEN');

    mockAuthenticatedUser(adminUser);
    const mismatch = await request(app)
      .patch(`/api/v1/users/${customerUser.id}/password`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({ newPassword: 'reset-password-123', confirmPassword: 'different-password' });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error.code).toBe('VALIDATION_ERROR');

    mockAuthenticatedUser(adminUser);
    const extraField = await request(app)
      .patch(`/api/v1/users/${customerUser.id}/password`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({ newPassword: 'reset-password-123', confirmPassword: 'reset-password-123', role: 'ADMIN' });
    expect(extraField.status).toBe(400);

    mockAuthenticatedUser(adminUser);
    const selfReset = await request(app)
      .patch(`/api/v1/users/${adminUser.id}/password`)
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({ newPassword: 'reset-password-123', confirmPassword: 'reset-password-123' });
    expect(selfReset.status).toBe(400);
    expect(selfReset.body.error.code).toBe('USE_SELF_PROFILE_ENDPOINT');

    mockAuthenticatedUser(adminUser);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    const missingUser = await request(app)
      .patch('/api/v1/users/does-not-exist/password')
      .set('Cookie', `accessToken=${signAccessToken(adminUser.id)}`)
      .send({ newPassword: 'reset-password-123', confirmPassword: 'reset-password-123' });
    expect(missingUser.status).toBe(404);
    expect(missingUser.body.error.code).toBe('USER_NOT_FOUND');
  });
});
