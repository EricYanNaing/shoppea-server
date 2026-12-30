import bcrypt from 'bcrypt';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/app-error.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Identity, Language, Purpose } from './verification.types.js';
import { sendCode } from './verification.mail.js';

const mac = (...parts: unknown[]) => createHmac('sha256', env.JWT_SECRET)
  .update(JSON.stringify(['shoppea/email/v1', ...parts])).digest('hex');
const keyFor = (purpose: Purpose, email: string) => mac(purpose, email);
const digestFor = (key: string, time: Date, code: string, actor?: Identity) =>
  mac(key, time.getTime(), code, actor?.id, actor?.sessionVersion);
const cooldown = () => new AppError(429, 'CODE_COOLDOWN', 'Wait one minute before requesting another code');
const invalid = () => new AppError(400, 'INVALID_CODE', 'Code invalid or expired');

export async function issueCode(purpose: Purpose, email: string, language: Language, actor?: Identity) {
  const key = keyFor(purpose, email);
  const sentAt = new Date();
  const code = randomInt(1_000_000).toString().padStart(6, '0');
  const digest = digestFor(key, sentAt, code, actor);
  const data = { digest, sentAt, attempts: 0, expiresAt: new Date(sentAt.getTime() + 300_000) };
  await prisma.emailVerification.deleteMany({ where: { expiresAt: { lte: sentAt } } });
  const updated = await prisma.emailVerification.updateMany({
    where: { key, sentAt: { lte: new Date(sentAt.getTime() - 60_000) } }, data,
  });
  if (!updated.count) {
    try {
      await prisma.emailVerification.create({ data: { key, ...data } });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'P2002') throw cooldown();
      throw error;
    }
  }
  try {
    await sendCode(email, purpose, language, code);
  } catch (error) {
    await prisma.emailVerification.deleteMany({ where: { key, digest } });
    throw error;
  }
}

// Count failures outside the account transaction so rollback cannot restore attempts.
// Consume the exact checked generation inside the write to prevent concurrent reuse.
export async function verifyCode(purpose: Purpose, email: string, code: string, actor?: Identity) {
  const key = keyFor(purpose, email);
  const row = await prisma.emailVerification.findUnique({ where: { key } });
  if (!row || row.attempts >= 5 || row.expiresAt.getTime() <= Date.now()) throw invalid();
  const expected = digestFor(key, row.sentAt, code, actor);
  const selector = { key, digest: row.digest, attempts: { lt: 5 } };
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(row.digest))) {
    await prisma.emailVerification.updateMany({ where: selector, data: { attempts: { increment: 1 } } });
    throw invalid();
  }
  return async (tx: Prisma.TransactionClient) => {
    const result = await tx.emailVerification.deleteMany({ where: { ...selector, expiresAt: { gt: new Date() } } });
    if (result.count !== 1) throw invalid();
  };
}

const identity = { id: true, sessionVersion: true } as const;
export async function requestReset(email: string, language: Language) {
  const user = await prisma.user.findUnique({ where: { email }, select: identity });
  if (user) await issueCode('reset', email, language, user);
}

export async function resetPassword(email: string, code: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: identity });
  if (!user) throw invalid();
  const consume = await verifyCode('reset', email, code, user);
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.$transaction(async tx => {
    await consume(tx);
    const result = await tx.user.updateMany({
      where: { id: user.id, email, sessionVersion: user.sessionVersion },
      data: { passwordHash, emailVerifiedAt: new Date(), sessionVersion: { increment: 1 } },
    });
    if (result.count !== 1) throw invalid();
    await tx.refreshToken.deleteMany({ where: { userId: user.id } });
  });
}
