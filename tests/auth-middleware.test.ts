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

beforeEach(() => {
  userLookup.mockResolvedValue({ ...user, sessionVersion: 2 } as never);
});

describe('requireAuth sessionVersion enforcement', () => {
  it('returns the public user when the JWT sessionVersion matches', async () => {
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${signAccessToken(2)}`);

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

  it('rejects a JWT from an older login after sessionVersion advances', async () => {
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${signAccessToken(1)}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('SESSION_INVALIDATED');
  });

  it('rejects missing Authorization headers', async () => {
    const response = await request(app).get('/api/v1/auth/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(userLookup).not.toHaveBeenCalled();
  });

  it('rejects expired or malformed tokens', async () => {
    const expired = jwt.sign(
      { id: user.id, sessionVersion: 2, exp: Math.floor(Date.now() / 1000) - 10 },
      env.JWT_SECRET,
      { algorithm: 'HS256' },
    );
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expired}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(userLookup).not.toHaveBeenCalled();
  });
});
