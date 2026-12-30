import { accountPolicySchema } from '../policies/policy.validation.js';
import z from "zod";

// bcrypt uses only the first 72 UTF-8 bytes, not the first 72 characters.
export const passwordSchema = z.string().min(6).refine(
    (value) => Buffer.byteLength(value, 'utf8') <= 72,
    { message: 'Password must be at most 72 UTF-8 bytes' },
);

export const RegisterParamsSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
  policy: accountPolicySchema,
    name: z.string().min(3),
    email: z.string().trim().toLowerCase().email().max(191),
    password: passwordSchema,
    confirmPassword: passwordSchema,
});

export const LoginParamsSchema = z.object({
    email: z.string().email(),
    password: passwordSchema,
});

export const RefreshParamsSchema = z.object({
    refreshToken: z.string().min(1),
});
