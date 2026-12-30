import { policySchema } from '../policies/policy.validation.js';
import { z } from 'zod';
import { OrderStatus } from '../../generated/prisma/enums.js';

const text = z.string().trim().min(1).max(191);
const id = text.regex(/^[a-zA-Z0-9_-]+$/);
const line = z.strictObject({
  variantId: id,
  quantity: z.int().positive().max(2_000_000_000),
  unitPriceMinor: z.int().nonnegative().max(2_147_483_647),
});

export const checkoutSchema = z.strictObject({
  policy: policySchema,
  idempotencyKey: z.uuid().toLowerCase(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  items: z.array(line).min(1).max(100).refine(
    items => new Set(items.map(item => item.variantId)).size === items.length,
    'Each variant must appear only once',
  ),
  delivery: z.strictObject({
    name: text,
    phone: text.regex(/^\+?[0-9 ()-]+$/).refine(phone => /^\d{7,15}$/.test(phone.replace(/\D/g, ''))),
    street: z.string().trim().min(1).max(500),
    city: text,
    region: z.string().trim().max(191).optional(),
    postalCode: z.string().trim().max(191).optional(),
    country: text,
    notes: z.string().trim().max(500).optional(),
  }),
  shipping: z.record(id, z.enum(['standard', 'express'])).default({}),
});

export const orderParams = z.strictObject({ id: z.string().toUpperCase().regex(/^SP-[0-9A-F]{16}$/) });
export const checkoutParams = z.strictObject({ id });
export const orderQuery = z.strictObject({
  page: z.coerce.number().int().positive().max(1_000_000).default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  status: z.enum(OrderStatus).optional(),
  storeId: id.optional(),
});
export const statusSchema = z.strictObject({
  status: z.enum(['CONFIRMED', 'REJECTED', 'CANCELLED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'COMPLETED']),
});
export const paymentSchema = z.strictObject({ paymentStatus: z.enum(['PAID', 'REFUNDED']) });

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type OrderQuery = z.infer<typeof orderQuery>;
export type StatusChange = z.infer<typeof statusSchema>;
export type PaymentChange = z.infer<typeof paymentSchema>;
