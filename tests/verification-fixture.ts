import { vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';

export function mockCode(purpose: string, email: string, actor?: { id: string; sessionVersion?: number }) {
  const mac = (...args: unknown[]) => createHmac('sha256', env.JWT_SECRET)
    .update(JSON.stringify(['shoppea/email/v1', ...args])).digest('hex');
  const key = mac(purpose, email);
  const sentAt = new Date();
  const digest = mac(key, sentAt.getTime(), '123456', actor?.id, actor?.sessionVersion);
  vi.mocked(prisma.emailVerification.findUnique).mockResolvedValue({
    key, digest, sentAt, attempts: 0, expiresAt: new Date(Date.now() + 300000),
  });
  vi.mocked(prisma.emailVerification.deleteMany).mockResolvedValue({ count: 1 });
}
