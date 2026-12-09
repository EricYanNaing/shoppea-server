import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { publicUserSelect } from '../src/modules/users/user.types.js';

const user = {
  id: 'auth-middleware-user',
  name: 'Middleware User',
  email: 'middleware@example.com',
  role: 'CUSTOMER' as const,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const authSelect = { ...publicUserSelect, sessionVersion: true } as const;
const userLookup = vi.mocked(prisma.user.findUnique);

const signAccessToken = (sessionVersion: number, overrides: Record<string, unknown> = {}) =>
  jwt.sign({ id: user.id, sessionVersion, ...overrides }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });

const getSetCookies = (res: request.Response): string[] => {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
};

beforeEach(() => {
  userLookup.mockResolvedValue({ ...user, sessionVersion: 2 } as never);
});

describe('requireAuth sessionVersion enforcement', () => {
  it('returns the public user when the accessToken cookie sessionVersion matches', async () => {
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `accessToken=${signAccessToken(2)}`);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      ...user,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    });
    expect(response.body.data).not.toHaveProperty('sessionVersion');
    expect(response.body.data).not.toHaveProperty('passwordHash');
    expect(userLookup).toHaveBeenCalledWith({
      where: { id: user.id },
      select: authSelect,
    });
  });

  it('rejects a JWT cookie from an older login after sessionVersion advances', async () => {
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `accessToken=${signAccessToken(1)}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('SESSION_INVALIDATED');
  });

  it('rejects requests without an accessToken cookie', async () => {
    const response = await request(app).get('/api/v1/auth/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(userLookup).not.toHaveBeenCalled();
  });

  it('rejects expired or malformed cookie tokens', async () => {
    const expired = jwt.sign(
      { id: user.id, sessionVersion: 2, exp: Math.floor(Date.now() / 1000) - 10 },
      env.JWT_SECRET,
      { algorithm: 'HS256' },
    );
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `accessToken=${expired}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(userLookup).not.toHaveBeenCalled();
  });
});

describe('HttpOnly cookie auth endpoints', () => {
  it('sets HttpOnly accessToken and refreshToken cookies on login without exposing tokens in JSON', async () => {
    const password = 'secret-password';
    const passwordHash = await bcrypt.hash(password, 4);
    userLookup.mockResolvedValueOnce({ ...user, passwordHash } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ sessionVersion: 3 } as never);
    vi.mocked(prisma.refreshToken.deleteMany).mockResolvedValueOnce({ count: 0 });
    vi.mocked(prisma.refreshToken.create).mockResolvedValueOnce({ id: 'rt-1' } as never);

    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      user: {
        ...user,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      },
    });
    expect(response.body.data).not.toHaveProperty('jwtToken');
    expect(response.body.data).not.toHaveProperty('refreshToken');

    const cookies = getSetCookies(response);
    const accessCookie = cookies.find((c) => c.startsWith('accessToken='));
    const refreshCookie = cookies.find((c) => c.startsWith('refreshToken='));
    expect(accessCookie).toContain('HttpOnly');
    expect(accessCookie).toContain('Path=/');
    expect(accessCookie).toContain('SameSite=Lax');
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('Path=/api/v1/auth');
    expect(refreshCookie).toContain('SameSite=Lax');
  });

  it('rotates HttpOnly cookies on refresh without exposing tokens in JSON', async () => {
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValueOnce({
      id: 'rt-1',
      expiresAt: new Date(Date.now() + 86_400_000),
      user: { ...user, sessionVersion: 2 },
    } as never);
    vi.mocked(prisma.refreshToken.delete).mockResolvedValueOnce({ id: 'rt-1' } as never);
    vi.mocked(prisma.refreshToken.create).mockResolvedValueOnce({ id: 'rt-2' } as never);

    const response = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'refreshToken=valid-refresh-token');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      user: {
        ...user,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      },
    });
    expect(response.body.data).not.toHaveProperty('jwtToken');
    expect(response.body.data).not.toHaveProperty('refreshToken');

    const cookies = getSetCookies(response);
    expect(cookies.some((c) => c.startsWith('accessToken='))).toBe(true);
    expect(cookies.some((c) => c.startsWith('refreshToken='))).toBe(true);
  });

  it('clears the refreshToken cookie when refresh fails with INVALID_TOKEN', async () => {
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValueOnce(null);

    const response = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'refreshToken=unknown-token');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_TOKEN');
    const cookies = getSetCookies(response);
    const clearedRefresh = cookies.find((c) => c.startsWith('refreshToken='));
    expect(clearedRefresh).toContain('refreshToken=;');
  });

  it('rejects unauthenticated logout requests', async () => {
    const response = await request(app).post('/api/v1/auth/logout');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('invalidates the user session, revokes refresh tokens, and clears cookies on logout', async () => {
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ sessionVersion: 3 } as never);
    vi.mocked(prisma.refreshToken.deleteMany).mockResolvedValueOnce({ count: 1 });

    const response = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', `accessToken=${signAccessToken(2)}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: user.id },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: user.id } });

    const cookies = getSetCookies(response);
    expect(cookies.find((c) => c.startsWith('accessToken='))).toContain('accessToken=;');
    expect(cookies.find((c) => c.startsWith('refreshToken='))).toContain('refreshToken=;');
  });

  it('allows configured CORS origin with credentials and blocks disallowed cross-origin POSTs', async () => {
    const allowed = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', env.CORS_ORIGIN);
    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe(env.CORS_ORIGIN);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const blocked = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil.example.com');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
  });
});
