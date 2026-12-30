import { z } from 'zod';
import { passwordSchema } from '../auth/auth.types.js';

const positiveInteger = (fallback: number, max: number) => z.string()
  .regex(/^[1-9]\d*$/, 'Must be a positive integer')
  .transform(Number)
  .pipe(z.number().int().min(1).max(max))
  .default(fallback);

export const roleSchema = z.enum(['CUSTOMER', 'MERCHANT', 'ADMIN']);

const field = z.string().trim().min(1).max(191);
export const updateMeSchema = z.object({
  delivery: z.strictObject({
    phone: z.string().trim().max(28).refine(v => !v || (/^\+?[0-9 ()-]+$/.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, '')))),
    address: z.strictObject({ street: field, city: field, country: field,
      region: z.string().trim().max(191), postalCode: z.string().trim().max(191) }).nullable(),
  }).optional(),
  name: z.string().trim().min(3).max(191).optional(),
  email: z.string().trim().toLowerCase().email().max(191).optional(),
  code: z.string().regex(/^\d{6}$/).optional(),
  currentPassword: passwordSchema.optional(),
  newPassword: passwordSchema.optional(),
  confirmPassword: passwordSchema.optional(),
}).strict().superRefine((data, ctx) => {
  const hasName = data.name !== undefined;
  const hasEmail = data.email !== undefined;
  const hasNewPassword = data.newPassword !== undefined;
  const hasConfirmPassword = data.confirmPassword !== undefined;

  if (hasEmail !== (data.code !== undefined)) {
    ctx.addIssue({ code: 'custom', path: ['code'], message: 'A code is required only for email changes' });
  }

  if (!data.delivery && !hasName && !hasEmail && !hasNewPassword) {
    ctx.addIssue({
      code: 'custom',
      message: 'At least one field (name, email, or newPassword) must be provided',
    });
  }

  if (hasConfirmPassword && !hasNewPassword) {
    ctx.addIssue({
      code: 'custom',
      path: ['confirmPassword'],
      message: 'confirmPassword cannot be provided without newPassword',
    });
  }

  if (hasNewPassword) {
    if (!hasConfirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'confirmPassword is required when changing password',
      });
    } else if (data.newPassword !== data.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Passwords do not match',
      });
    }
  }

  if ((hasEmail || hasNewPassword) && !data.currentPassword) {
    ctx.addIssue({
      code: 'custom',
      path: ['currentPassword'],
      message: 'currentPassword is required when changing email or password',
    });
  }

  if (hasNewPassword && data.currentPassword && data.newPassword === data.currentPassword) {
    ctx.addIssue({
      code: 'custom',
      path: ['newPassword'],
      message: 'New password must be different from current password',
    });
  }
});

export const userIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(191),
}).strict();

export const userListQuerySchema = z.object({
  page: positiveInteger(1, Number.MAX_SAFE_INTEGER),
  limit: positiveInteger(10, 100),
  keyword: z.string().trim().max(191).optional(),
  role: roleSchema.optional(),
}).strict().refine(({ page, limit }) => Number.isSafeInteger((page - 1) * limit), {
  path: ['page'],
  message: 'Pagination offset is too large',
});

export const adminUpdateUserSchema = z.object({
  name: z.string().trim().min(3).max(191).optional(),
  role: roleSchema.optional(),
}).strict().refine((data) => data.name !== undefined || data.role !== undefined, {
  message: 'At least one field must be provided',
});

export const adminResetPasswordSchema = z.object({
  newPassword: passwordSchema,
  confirmPassword: passwordSchema,
}).strict().refine((data) => data.newPassword === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type UserIdParams = z.infer<typeof userIdParamsSchema>;
export type UserListQuery = z.infer<typeof userListQuerySchema>;
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;
export type AdminResetPasswordInput = z.infer<typeof adminResetPasswordSchema>;
