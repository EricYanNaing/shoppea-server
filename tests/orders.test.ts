import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { PNG } from 'pngjs';
import { createRequire } from 'node:module';
import { app } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { checkoutSchema } from '../src/modules/orders/order.validation.js';
import { splitOrders, getOrderQr } from '../src/modules/orders/order.service.js';

const jsQR: typeof import('jsqr').default = createRequire(import.meta.url)('jsqr');
const now = Date.now();
const delivery = { name: 'Alex', phone: '+6612345678', street: '1 Main', city: 'Bangkok', country: 'Thailand' };
const variants = ['one', 'two', 'one'].map((storeId, i) => ({
  id: 'v' + i, label: 'Black', sku: null, options: { color: 'Black' }, imageUrl: null,
  inventory: { quantityOnHand: 4, reservedQuantity: 1 }, priceMinor: i ? null : 2000,
  product: {
    storeId, name: 'Headphones', mainImageUrl: 'https://example.com/product', currency: 'THB',
    priceMinor: 1000, discountPercent: 25, saleStartsAt: new Date(now), saleEndsAt: new Date(now + 1000),
    store: { name: storeId },
  },
}));
const input = checkoutSchema.parse({
  idempotencyKey: randomUUID(), delivery, policy: { version: '1.0', accepted: true, language: 'en' } as const, currency: 'THB', shipping: { two: 'express' },
  items: variants.map((v, i) => ({ variantId: v.id, quantity: 2, unitPriceMinor: i ? 750 : 1500 })),
});

describe('shop orders', () => {
  it('groups nonadjacent variants, prices the sale and charges shipping once per shop', () => {
    const result = splitOrders('customer', input, variants, now);
    expect(result.totalMinor).toBe(14000);
    expect(result.orders).toMatchObject([
      { storeId: 'one', subtotalMinor: 4500, shippingMinor: 0, address: { create: delivery } },
      { storeId: 'two', subtotalMinor: 1500, shippingMinor: 8000, address: { create: delivery } },
    ]);
  });

  it('rejects repeated lines and client-supplied totals', () => {
    expect(checkoutSchema.safeParse({ ...input, items: [...input.items, input.items[0]] }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...input, totalMinor: 1 }).success).toBe(false);
  });

  it('rejects unavailable lines, reserved stock, mixed currencies, expired discounts and unrelated shipping', () => {
    const split = (rows: typeof variants) => splitOrders('buyer', input, rows, now);
    expect(() => split(variants.slice(1))).toThrow(/unavailable|no longer available/);
    const rows = structuredClone(variants);
    rows[1]!.inventory.reservedQuantity = 3;
    expect(() => split(rows)).toThrow(/stock/);
    rows[1]!.inventory.reservedQuantity = 0;
    rows[1]!.product.currency = 'USD';
    expect(() => split(rows)).toThrow(/currency/);
    expect(() => splitOrders('buyer', input, variants, now + 1000)).toThrow(/prices/);
    expect(() => splitOrders('buyer', { ...input, shipping: { other: 'express' } }, variants, now)).toThrow(/unrelated/);
  });

  it('decodes each PNG to just the shop reference, scoped to its merchant', async () => {
    const { orders } = splitOrders('buyer', input, variants, now);
    expect(new Set(orders.map(o => o.id)).size).toBe(2);
    const actor = { id: 'owner', role: 'MERCHANT' as const, name: 'Test', email: 'm@example.com', createdAt: new Date(), updatedAt: new Date() };
    for (const { id } of orders) {
      const lookup = vi.mocked(prisma.order.findFirst<{ select: { id: true } }>);
      lookup.mockResolvedValueOnce({ id });
      const png = PNG.sync.read(await getOrderQr(actor, id));
      expect(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data).toBe(id);
      expect(lookup).toHaveBeenCalledWith({ where: { id, store: { ownerId: 'owner' } }, select: { id: true } });
    }
  });

  it('requires a session even when the reference is known', async () => {
    await request(app).get('/api/v1/orders/SP-0123456789ABCDEF/qr').expect(401);
    await request(app).post('/api/v1/orders/checkout').send(input).expect(401);
  });
});
