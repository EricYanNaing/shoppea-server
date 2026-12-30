import { prisma } from '../../config/database.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../utils/app-error.js';
import { productSelect, serializeProduct } from '../products/product.service.js';
import { publicStoreSelect } from '../stores/store.service.js';
import type { Cart } from './cart.validation.js';

async function snapshot(tx: Prisma.TransactionClient, id: string) {
  const { cartVersion, cartItems } = await tx.user.findUniqueOrThrow({
    where: { id }, select: { cartVersion: true, cartItems: {
      orderBy: { position: 'asc' },
      where: { variant: { isActive: true, product: { status: 'ACTIVE', store: { status: 'ACTIVE' } } } },
      include: { variant: { select: { product: { select: { ...productSelect, store: { select: publicStoreSelect } } } } } },
    } },
  });
  const lines = cartItems.map(row => {
    const { store, ...data } = row.variant.product;
    const product = serializeProduct(data);
    const variant = product.variants.find(v => v.id === row.variantId)!;
    return { shop: store, product, variant, quantity: row.quantity, selected: row.selected };
  });
  return { version: cartVersion, lines };
}

export const readCart = (id: string) => prisma.$transaction(tx => snapshot(tx, id));

export function replaceCart(id: string, { version, items }: Cart) {
  return prisma.$transaction(async tx => {
    const changed = await tx.user.updateMany({
      where: { id, cartVersion: version }, data: { cartVersion: { increment: 1 } },
    });
    if (!changed.count) throw new AppError(409, 'CART_CHANGED', 'Reload the cart');
    await tx.cartItem.deleteMany({ where: { customerId: id } });
    if (items.length) {
      const active = await tx.productVariant.count({ where: {
        id: { in: items.map(i => i.variantId) }, isActive: true,
        product: { status: 'ACTIVE', store: { status: 'ACTIVE' } },
      } });
      if (active !== items.length) throw new AppError(409, 'CART_CHANGED', 'Item unavailable');
      await tx.cartItem.createMany({ data: items.map((item, position) => ({ ...item, position, customerId: id })) });
    }
    return snapshot(tx, id);
  }, { timeout: 15000 });
}
