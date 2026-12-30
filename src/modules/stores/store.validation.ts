import { accountPolicySchema } from '../policies/policy.validation.js';
import { contactsSchema } from '../store-contacts/store-contact.validation.js';
import { z } from 'zod';

const positiveInteger = (fallback: number, max: number) => z.string()
  .regex(/^[1-9]\d*$/, 'Must be a positive integer')
  .transform(Number)
  .pipe(z.number().int().min(1).max(max))
  .default(fallback);

export const storeListSchema = z.object({
  page: positiveInteger(1, Number.MAX_SAFE_INTEGER),
  limit: positiveInteger(10, 100),
  keyword: z.string().trim().max(191).optional(),
  category: z.string().trim().toLowerCase().min(1).max(191)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a valid category slug').optional(),
}).strict().refine(({ page, limit }) => Number.isSafeInteger((page - 1) * limit), {
  path: ['page'], message: 'Pagination offset is too large',
});

export const storeSlugSchema = z.object({
  slug: z.string().min(1).max(191).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens'),
});

export const storeIdParamsSchema = z.object({ id: z.string().trim().min(1).max(191) }).strict();
export const categoryIdParamsSchema = z.object({ id: z.string().trim().min(1).max(191) }).strict();

const storeFields = {
  name: z.string().trim().min(2).max(191).optional(),
  categoryIds: z.array(z.string().trim().min(1).max(191)).min(1).max(10).optional(),
  description: z.string().trim().max(10000).nullable().optional(),
  logoUrl: z.string().url().max(2000).nullable().optional(),
  bannerUrl: z.string().url().max(2000).nullable().optional(),
};

export const createStoreSchema = z.object({
  policy: accountPolicySchema,
  contacts: contactsSchema,
  name: z.string().trim().min(2).max(191),
  categoryIds: z.array(z.string().trim().min(1).max(191)).min(1).max(10).refine((ids) => new Set(ids).size === ids.length, 'Category IDs must be unique'),
  description: z.string().trim().max(10000).nullable().optional(),
  logoUrl: z.string().url().max(2000).nullable().optional(),
  bannerUrl: z.string().url().max(2000).nullable().optional(),
}).strict();

export const createStoreCategorySchema = z.object({
  name: z.string().trim().min(2).max(191),
  slug: z.string().trim().toLowerCase().min(1).max(191)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens'),
}).strict();

export const updateStoreCategorySchema = createStoreCategorySchema.partial().strict().refine(
  (data) => data.name !== undefined || data.slug !== undefined,
  { message: 'At least one field must be provided' },
);

export const updateStoreSchema = z.object(storeFields).strict().refine(
  (data) => Object.values(data).some((value) => value !== undefined),
  { message: 'At least one store field must be provided' },
);

export const reviewStoreSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }).strict();

export type StoreListQuery = z.infer<typeof storeListSchema>;
export type StoreSlugParams = z.infer<typeof storeSlugSchema>;
export type StoreIdParams = z.infer<typeof storeIdParamsSchema>;
export type CreateStoreInput = z.infer<typeof createStoreSchema>;
export type UpdateStoreInput = z.infer<typeof updateStoreSchema>;
export type ReviewStoreInput = z.infer<typeof reviewStoreSchema>;
export type CreateStoreCategoryInput = z.infer<typeof createStoreCategorySchema>;
export type UpdateStoreCategoryInput = z.infer<typeof updateStoreCategorySchema>;
