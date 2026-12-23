import { z } from 'zod';

const httpsUrl = z.string().url().max(2000).refine((value) => new URL(value).protocol === 'https:', 'Use an HTTPS image URL');
const categoryIdsSchema = z.array(z.string().trim().min(1).max(191)).min(1).max(20)
  .refine((ids) => new Set(ids).size === ids.length, 'Category IDs must be unique');
const optionValuesSchema = z.record(
  z.string().trim().min(1).max(64),
  z.string().trim().min(1).max(100),
).refine((options) => Object.keys(options).length <= 8, 'A variant can have at most 8 options');

export const variantInputSchema = z.object({
  label: z.string().trim().min(1).max(191),
  options: optionValuesSchema,
  sku: z.string().trim().min(1).max(191).optional(),
  priceMinor: z.number().int().positive().optional(),
  imageUrl: httpsUrl.nullable().optional(),
  quantityOnHand: z.number().int().min(0).max(2_000_000_000).default(0),
}).strict();

const scheduleRefinement = (value: { saleStartsAt?: string | null; saleEndsAt?: string | null }, ctx: z.RefinementCtx) => {
  if (value.saleStartsAt && value.saleEndsAt && Date.parse(value.saleStartsAt) >= Date.parse(value.saleEndsAt)) {
    ctx.addIssue({ code: 'custom', path: ['saleEndsAt'], message: 'saleEndsAt must be after saleStartsAt' });
  }
};

export const productListSchema = z.object({
  page: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(Number.MAX_SAFE_INTEGER)).default(1),
  limit: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(100)).default(10),
  keyword: z.string().trim().max(191).optional(),
  category: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  storeId: z.string().trim().min(1).max(191).optional(),
}).strict().refine(({ page, limit }) => Number.isSafeInteger((page - 1) * limit), {
  path: ['page'], message: 'Pagination offset is too large',
});

export const productSlugParamsSchema = z.object({ storeSlug: z.string().trim().min(1).max(191), productSlug: z.string().trim().min(1).max(191) }).strict();
export const productIdParamsSchema = z.object({ id: z.string().trim().min(1).max(191) }).strict();
export const productVariantParamsSchema = z.object({ id: z.string().trim().min(1).max(191), variantId: z.string().trim().min(1).max(191) }).strict();
export const categoryIdParamsSchema = z.object({ categoryId: z.string().trim().min(1).max(191) }).strict();

export const createProductSchema = z.object({
  storeId: z.string().trim().min(1).max(191),
  name: z.string().trim().min(2).max(191),
  description: z.string().trim().max(20000).nullable().optional(),
  categoryIds: categoryIdsSchema,
  priceMinor: z.number().int().positive().max(2_000_000_000),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  mainImageUrl: httpsUrl,
  galleryImageUrls: z.array(httpsUrl).max(20).default([]),
  discountPercent: z.number().int().min(1).max(99).nullable().optional(),
  saleStartsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  saleEndsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  variants: z.array(variantInputSchema).min(1).max(100),
}).strict().superRefine((value, ctx) => {
  scheduleRefinement(value, ctx);
  const keys = value.variants.map((variant) => JSON.stringify(Object.entries(variant.options).sort(([a], [b]) => a.localeCompare(b))));
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: 'custom', path: ['variants'], message: 'Variant option combinations must be unique' });
  const skus = value.variants.map((variant) => variant.sku?.toLowerCase()).filter((sku): sku is string => Boolean(sku));
  if (new Set(skus).size !== skus.length) ctx.addIssue({ code: 'custom', path: ['variants'], message: 'Variant SKUs must be unique within the product' });
});

export const updateProductContentSchema = z.object({
  name: z.string().trim().min(2).max(191).optional(),
  description: z.string().trim().max(20000).nullable().optional(),
  categoryIds: categoryIdsSchema.optional(),
  mainImageUrl: httpsUrl.optional(),
  galleryImageUrls: z.array(httpsUrl).max(20).optional(),
}).strict().refine((value) => Object.values(value).some((item) => item !== undefined), { message: 'At least one field is required' });

export const saleUpdateSchema = z.object({
  discountPercent: z.number().int().min(1).max(99).nullable().optional(),
  saleStartsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  saleEndsAt: z.iso.datetime({ offset: true }).nullable().optional(),
}).strict().refine((value) => Object.values(value).some((item) => item !== undefined), { message: 'At least one sale field is required' })
  .superRefine(scheduleRefinement);

export const variantUpdateSchema = z.object({
  label: z.string().trim().min(1).max(191).optional(),
  options: optionValuesSchema.optional(),
  sku: z.string().trim().min(1).max(191).nullable().optional(),
  priceMinor: z.number().int().positive().max(2_000_000_000).nullable().optional(),
  imageUrl: httpsUrl.nullable().optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.values(value).some((item) => item !== undefined), { message: 'At least one variant field is required' });

export const productPriceSchema = z.object({ priceMinor: z.number().int().positive().max(2_000_000_000) }).strict();

export const stockAdjustmentSchema = z.object({
  type: z.enum(['RECEIPT', 'ADJUSTMENT', 'RETURN']),
  quantityDelta: z.number().int().min(-2_000_000_000).max(2_000_000_000).refine((value) => value !== 0),
  reason: z.string().trim().min(3).max(500),
}).strict().refine((value) => (value.type === 'ADJUSTMENT' || value.quantityDelta > 0), {
  path: ['quantityDelta'], message: 'Receipts and returns must add a positive quantity',
});

export const productReviewSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }).strict();
export const createProductCategorySchema = z.object({ name: z.string().trim().min(2).max(191), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) }).strict();
export const updateProductCategorySchema = createProductCategorySchema.partial().strict().refine((value) => value.name !== undefined || value.slug !== undefined);

export type ProductListQuery = z.infer<typeof productListSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductContentInput = z.infer<typeof updateProductContentSchema>;
export type SaleUpdateInput = z.infer<typeof saleUpdateSchema>;
export type ProductPriceInput = z.infer<typeof productPriceSchema>;
export type VariantUpdateInput = z.infer<typeof variantUpdateSchema>;
export type VariantCreateInput = z.infer<typeof variantInputSchema>;
export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
export type ProductReviewInput = z.infer<typeof productReviewSchema>;
export type ProductCategoryInput = z.infer<typeof createProductCategorySchema>;
export type ProductCategoryUpdateInput = z.infer<typeof updateProductCategorySchema>;
