import { vi } from 'vitest';

// Test-only signing key and database URL. Never use these values outside isolated tests.
process.env.EMAIL_PROVIDER = 'resend';
process.env.GMAIL_CLIENT_ID = '';
process.env.GMAIL_CLIENT_SECRET = '';
process.env.GMAIL_REFRESH_TOKEN = '';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.JWT_SECRET = 'test-only-jwt-secret-not-for-production-123456789';
process.env.DATABASE_URL = 'mysql://test:test@127.0.0.1:3306/shoppia_test';

// No live client is created: every test imports this replacement instead.
vi.mock('../src/config/database.js', () => {
  const mockPrisma = {
    emailVerification: { findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
    order: { findFirst: vi.fn() },
    store: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(), updateMany: vi.fn(),
      delete: vi.fn(),
    },
    refreshToken: {
      create: vi.fn(),
      deleteMany: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn((arg: unknown): Promise<unknown> =>
      typeof arg === 'function' ? Promise.resolve(arg(mockPrisma)) : Promise.all(arg as Promise<unknown>[]),
    ),
  };
  return { prisma: mockPrisma };
});
