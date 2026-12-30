import { z } from 'zod';

export const policyVersion = '1.0';
export const languages = ['en', 'my', 'th'] as const;
export const policySchema = z.strictObject({
  version: z.literal(policyVersion),
  language: z.enum(languages),
  accepted: z.literal(true),
});
export const accountPolicySchema = policySchema.extend({
  adult: z.literal(true),
  privacyAcknowledged: z.literal(true),
});
export const historyQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
export type PolicyInput = z.infer<typeof policySchema>;
