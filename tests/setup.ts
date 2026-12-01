import { vi } from 'vitest';

// Test-only signing key and database URL. Never use these values outside isolated tests.
process.env.JWT_SECRET = 'test-only-jwt-secret-not-for-production-123456789';
process.env.DATABASE_URL = 'mysql://test:test@127.0.0.1:3306/shoppia_test';

// No live client is created: every test imports this replacement instead.
vi.mock('../src/config/database.js', () => ({
  prisma: {
    store: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    refreshToken: {
      create: vi.fn(),
      deleteMany: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn((queries: unknown[]) => Promise.all(queries)),
  },
}));
