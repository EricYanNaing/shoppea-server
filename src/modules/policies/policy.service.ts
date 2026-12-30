import { prisma } from '../../config/database.js';
import { languages, policyVersion, type PolicyInput } from './policy.validation.js';

// A version identifies the complete immutable set of localized documents.
const required = {
  REGISTRATION: ['terms', 'privacy'],
  CHECKOUT: ['terms', 'returns'],
  MERCHANT: ['terms', 'privacy', 'merchant', 'prohibited'],
};
export const manifest = {
  version: policyVersion, languages, required,
  documents: ['terms','privacy','cookies','returns','merchant','prohibited','safety'],
};

export function acceptance(context: keyof typeof required, policy: PolicyInput) {
  return {
    context, version: policy.version, language: policy.language, documents: required[context],
    ...(context !== 'CHECKOUT' ? { adultConfirmed: true, privacyAcknowledged: true } : {}),
  };
}

export async function history(userId: string, page: number) {
  const limit = 20;
  const where = { userId };
  const [data, total] = await prisma.$transaction([
    prisma.policyAcceptance.findMany({
      where, orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }], take: limit, skip: (page - 1) * limit,
      select: { id: true, context: true, version: true, language: true, documents: true,
        acceptedAt: true, adultConfirmed: true, privacyAcknowledged: true, checkoutId: true, storeId: true },
    }),
    prisma.policyAcceptance.count({ where }),
  ]);
  return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}
