import { prisma } from '../src/config/database.js';

const email = process.argv[2]?.trim().toLowerCase();

try {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Usage: npm run admin:promote -- <existing-user-email>');
  }

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
  if (!user) throw new Error('No user exists with that email. Register the account first.');
  if (user.role === 'ADMIN') {
    process.stdout.write('User is already an ADMIN.\n');
  } else {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { role: 'ADMIN', sessionVersion: { increment: 1 } },
        select: { id: true },
      });
      await tx.refreshToken.deleteMany({ where: { userId: user.id } });
    });
    process.stdout.write('User promoted to ADMIN; prior sessions revoked.\n');
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : 'Admin promotion failed'}\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
