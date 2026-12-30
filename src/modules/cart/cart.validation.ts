import { z } from 'zod';

export const cartSchema = z.strictObject({
  version: z.int().nonnegative(),
  items: z.array(z.strictObject({
    variantId: z.string().min(1).max(191),
    selected: z.boolean(),
    quantity: z.int().positive().max(2_000_000_000),
  })).max(100).refine(rows => new Set(rows.map(row => row.variantId)).size === rows.length),
});
export type Cart = z.infer<typeof cartSchema>;
