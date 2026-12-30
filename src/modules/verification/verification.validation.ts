import { z } from 'zod';
import { passwordSchema } from '../auth/auth.types.js';

export const destination = z.strictObject({
  email: z.string().trim().toLowerCase().email().max(191),
  language: z.enum(['en', 'my', 'th']),
});
export const changeDestination = destination.extend({ currentPassword: passwordSchema });
export const resetInput = destination.omit({ language: true }).extend({
  code: z.string().regex(/^\d{6}$/),
  password: passwordSchema,
  confirmPassword: passwordSchema,
}).refine(v => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords must match' });
