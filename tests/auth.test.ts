import { mockCode } from './verification-fixture.js';
import { createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/config/database.js';
import { env, envSchema } from '../src/config/env.js';
import { loginService, logoutService, refreshService, registerService } from '../src/modules/auth/auth.service.js';
import { publicUserSelect } from '../src/modules/users/user.types.js';

const password = 'test-password';
const passwordHash = bcrypt.hashSync(password, 4);
const user = {
  id: 'auth-test-user', name: 'Test User', email: 'auth@example.com',
  role: 'CUSTOMER' as const, createdAt: new Date(), updatedAt: new Date(),
};
const loginSelect = { ...publicUserSelect, passwordHash: true } as const;
const userLookup = vi.mocked(prisma.user.findUnique<{
  where: { email: string }; select: typeof loginSelect;
}>);
const userUpdate = vi.mocked(prisma.user.update);
const refreshCreate = vi.mocked(prisma.refreshToken.create);
const refreshDeleteMany = vi.mocked(prisma.refreshToken.deleteMany);
const refreshFindUnique = vi.mocked(prisma.refreshToken.findUnique);
const refreshDelete = vi.mocked(prisma.refreshToken.delete);

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

beforeEach(() => {
  userLookup.mockResolvedValue({ ...user, passwordHash });
  userUpdate.mockResolvedValue({ sessionVersion: 1 } as never);
  refreshDeleteMany.mockResolvedValue({ count: 0 });
  refreshCreate.mockResolvedValue({
    id: 'refresh-1',
    userId: user.id,
    tokenHash: 'stored-hash',
    expiresAt: new Date(Date.now() + 86_400_000),
    createdAt: new Date(),
  } as never);
});

describe('login service', () => {
  it('omits passwordHash, bumps sessionVersion, and issues access plus refresh tokens', async () => {
    const result = await loginService({ email: user.email, password });
    expect(result.user).toEqual(user);
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(result)).not.toContain(passwordHash);
    expect(JSON.stringify(result)).not.toContain('passwordHash');

    const payload = jwt.verify(result.jwtToken, env.JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
    expect(payload.id).toBe(user.id);
    expect(payload.sessionVersion).toBe(1);
    expect(payload.exp! - payload.iat!).toBe(3600);
    expect(payload).not.toHaveProperty('passwordHash');
    expect(payload).not.toHaveProperty('password');

    expect(typeof result.refreshToken).toBe('string');
    expect(result.refreshToken.length).toBeGreaterThan(20);
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: user.id, email: user.email, passwordHash },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    expect(refreshDeleteMany).toHaveBeenCalledWith({ where: { userId: user.id } });
    expect(refreshCreate).toHaveBeenCalledWith({
      data: {
        userId: user.id,
        tokenHash: hashToken(result.refreshToken),
        expiresAt: expect.any(Date),
      },
    });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: user.email }, select: loginSelect });
  });

  it('rejects an incorrect password', async () => {
    await expect(loginService({ email: user.email, password: 'incorrect-password' }))
      .rejects.toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS' });
    expect(refreshCreate).not.toHaveBeenCalled();
  });

  it('preserves the existing missing-user behavior', async () => {
    userLookup.mockResolvedValueOnce(null);
    await expect(loginService({ email: user.email, password }))
      .rejects.toMatchObject({ statusCode: 404, code: 'USER_NOT_FOUND' });
  });
});

describe('refresh service', () => {
  const rawRefresh = 'test-refresh-token-value';
  const storedId = 'refresh-row-1';

  beforeEach(() => {
    refreshFindUnique.mockResolvedValue({
      id: storedId,
      expiresAt: new Date(Date.now() + 86_400_000),
      user: { ...user, sessionVersion: 3 },
    } as never);
    refreshDelete.mockResolvedValue({ id: storedId } as never);
  });

  it('rotates the refresh token and issues a JWT with the current sessionVersion', async () => {
    const result = await refreshService({ refreshToken: rawRefresh });

    expect(result.user).toEqual(user);
    expect(refreshFindUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashToken(rawRefresh) },
      select: {
        id: true,
        expiresAt: true,
        user: { select: { ...publicUserSelect, sessionVersion: true } },
      },
    });
    expect(refreshDelete).toHaveBeenCalledWith({ where: { id: storedId } });
    expect(refreshCreate).toHaveBeenCalledWith({
      data: {
        userId: user.id,
        tokenHash: hashToken(result.refreshToken),
        expiresAt: expect.any(Date),
      },
    });
    expect(result.refreshToken).not.toBe(rawRefresh);

    const payload = jwt.verify(result.jwtToken, env.JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
    expect(payload.id).toBe(user.id);
    expect(payload.sessionVersion).toBe(3);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it('rejects an unknown refresh token', async () => {
    refreshFindUnique.mockResolvedValueOnce(null);
    await expect(refreshService({ refreshToken: rawRefresh }))
      .rejects.toMatchObject({ statusCode: 401, code: 'INVALID_TOKEN' });
    expect(refreshCreate).not.toHaveBeenCalled();
  });

  it('rejects and deletes an expired refresh token', async () => {
    refreshFindUnique.mockResolvedValueOnce({
      id: storedId,
      expiresAt: new Date(Date.now() - 1_000),
      user: { ...user, sessionVersion: 3 },
    } as never);

    await expect(refreshService({ refreshToken: rawRefresh }))
      .rejects.toMatchObject({ statusCode: 401, code: 'INVALID_TOKEN' });
    expect(refreshDelete).toHaveBeenCalledWith({ where: { id: storedId } });
    expect(refreshCreate).not.toHaveBeenCalled();
  });

  it('rejects a concurrently rotated refresh token when delete reports P2025', async () => {
    refreshDelete.mockRejectedValueOnce({ code: 'P2025' });

    await expect(refreshService({ refreshToken: rawRefresh }))
      .rejects.toMatchObject({ statusCode: 401, code: 'INVALID_TOKEN' });
    expect(refreshCreate).not.toHaveBeenCalled();
  });
});

describe('logout service', () => {
  it('increments sessionVersion and deletes all refresh tokens for the user inside a transaction', async () => {
    await logoutService(user.id);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: user.id },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    expect(refreshDeleteMany).toHaveBeenCalledWith({ where: { userId: user.id } });
  });
});

describe('registration safe result', () => {
  it('selects only public fields when creating a user', async () => {
    userLookup.mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create<{
      data: { name: string; email: string; passwordHash: string }; select: typeof publicUserSelect;
    }>).mockResolvedValueOnce(user);
    await mockCode('register', user.email);
    const result = await registerService({ code: '123456', policy: { version: '1.0', accepted: true, language: 'en', adult: true, privacyAcknowledged: true } as const, name: user.name, email: user.email, password, confirmPassword: password });
    expect(result).toEqual(user);
    expect(result).not.toHaveProperty('passwordHash');
    expect(prisma.user.create).toHaveBeenCalledWith({
      data: { name: user.name, email: user.email, passwordHash: expect.any(String), emailVerifiedAt: expect.any(Date),
        policyAcceptances: { create: { context: 'REGISTRATION', adultConfirmed: true, privacyAcknowledged: true, version: '1.0', language: 'en', documents: ['terms','privacy'] } } },
      select: publicUserSelect,
    });
    const args = vi.mocked(prisma.user.create).mock.calls[0]?.[0];
    const hash = args?.data.passwordHash;
    expect(typeof hash).toBe('string');
    expect(await bcrypt.compare(password, hash as string)).toBe(true);
  });
});

describe('JWT configuration', () => {
  it('rejects an absent signing secret', () => {
    expect(envSchema.safeParse({ ...env, JWT_SECRET: undefined }).success).toBe(false);
  });
  it('rejects a short signing secret', () => {
    expect(envSchema.safeParse({ ...env, JWT_SECRET: 'short' }).success).toBe(false);
  });
});
