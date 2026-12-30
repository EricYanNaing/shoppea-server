import { acceptance } from '../policies/policy.service.js';
import { createHash, randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { contactSelection } from '../store-contacts/store-contact.service.js';
import { prisma } from '../../config/database.js';
import { Prisma, type OrderStatus } from '../../generated/prisma/client.js';
import { AppError } from '../../utils/app-error.js';
import { productPricing } from '../products/product-pricing.js';
import type { PublicUser } from '../users/user.types.js';
import type { CheckoutInput, OrderQuery, StatusChange, PaymentChange } from './order.validation.js';

const summary = {
  store: { select: { contacts: { ...contactSelection, where: { store: { status: 'ACTIVE' } } } } },
  id: true, storeId: true, storeName: true, status: true, paymentStatus: true, currency: true,
  subtotalMinor: true, shippingMinor: true, shippingMethod: true, totalMinor: true,
  createdAt: true, updatedAt: true, expiresAt: true,
} satisfies Prisma.OrderSelect;
const detail = {
  ...summary, address: true, items: { orderBy: { variantId: 'asc' } },
  history: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { status: true, paymentStatus: true, createdAt: true },
  },
} satisfies Prisma.OrderSelect;
const checkoutSelect = {
  id: true, currency: true, totalMinor: true, createdAt: true,
  orders: { select: detail, orderBy: { storeId: 'asc' } },
} satisfies Prisma.CheckoutSelect;

function withQr<T extends { id: string }>(row: T) {
  return { ...row, qrUrl: '/api/v1/orders/' + row.id + '/qr' };
}

function scope(actor: PublicUser): Prisma.OrderWhereInput {
  switch (actor.role) {
    case 'CUSTOMER': return { checkout: { customerId: actor.id } };
    case 'MERCHANT': return { store: { ownerId: actor.id } };
    case 'ADMIN': return {};
    default: throw new AppError(403, 'FORBIDDEN', 'Order access denied');
  }
}

const missing = () => new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
const stockError = () => new AppError(409, 'INSUFFICIENT_STOCK', 'Not enough available stock');
const conflict = () => new AppError(409, 'ORDER_CHANGED', 'Order changed, reload and try again');

export async function getCheckout(actor: PublicUser, id: string) {
  const checkout = await prisma.checkout.findFirst({
    where: { id, customerId: actor.id }, select: checkoutSelect,
  });
  if (!checkout) throw new AppError(404, 'CHECKOUT_NOT_FOUND', 'Checkout not found');
  return { ...checkout, orders: checkout.orders.map(withQr) };
}

export async function listOrders(actor: PublicUser, query: OrderQuery) {
  const { page, limit, storeId, status } = query;
  const where = { ...scope(actor), storeId, status };
  const [orders, total] = await prisma.$transaction([
    prisma.order.findMany({
      where, select: summary, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit, take: limit,
    }),
    prisma.order.count({ where }),
  ], { isolationLevel: 'RepeatableRead' });
  return { data: orders.map(withQr), meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function getOrder(actor: PublicUser, id: string) {
  const order = await prisma.order.findFirst({ where: { id, ...scope(actor) }, select: detail });
  if (!order) throw missing();
  return withQr(order);
}

export async function getOrderQr(actor: PublicUser, id: string) {
  const order = await prisma.order.findFirst({ where: { id, ...scope(actor) }, select: { id: true } });
  if (!order) throw missing();
  // Render the stable reference on demand. Scanning grants no access by itself.
  return QRCode.toBuffer(order.id, { type: 'png', width: 384, margin: 4, errorCorrectionLevel: 'M' });
}

const catalogSelect = {
  id: true, label: true, sku: true, options: true, priceMinor: true, imageUrl: true,
  inventory: { select: { quantityOnHand: true, reservedQuantity: true } },
  product: { select: {
    storeId: true, name: true, mainImageUrl: true, priceMinor: true, currency: true,
    discountPercent: true, saleStartsAt: true, saleEndsAt: true, store: { select: { name: true } },
  } },
} satisfies Prisma.ProductVariantSelect;
type Variant = Prisma.ProductVariantGetPayload<{ select: typeof catalogSelect }>;

export function splitOrders(customerId: string, input: CheckoutInput, variants: Variant[], now: number) {
  const catalog = new Map(variants.map(variant => [variant.id, variant]));
  const groups = new Map<string, { name: string; items: Prisma.OrderItemCreateManyOrderInput[] }>();
  for (const line of input.items) {
    const variant = catalog.get(line.variantId);
    if (!variant) throw new AppError(409, 'VARIANT_UNAVAILABLE', 'An item is no longer available');
    const { product, inventory } = variant;
    if (!inventory || inventory.quantityOnHand - inventory.reservedQuantity < line.quantity) throw stockError();
    const price = productPricing(product, now).forVariant(variant.priceMinor);
    const unitPriceMinor = price.salePriceMinor ?? price.regularPriceMinor;
    if (input.currency !== product.currency || unitPriceMinor !== line.unitPriceMinor) {
      throw new AppError(409, 'PRICE_CHANGED', 'Review current prices and currency before ordering');
    }
    const group = groups.get(product.storeId) ?? { name: product.store.name, items: [] };
    group.items.push({
      variantId: variant.id, productName: product.name, variantLabel: variant.label,
      options: variant.options as Prisma.InputJsonValue, sku: variant.sku,
      imageUrl: variant.imageUrl ?? product.mainImageUrl, quantity: line.quantity, unitPriceMinor,
    });
    groups.set(product.storeId, group);
  }

  if (Object.keys(input.shipping).some(id => !groups.has(id))) {
    throw new AppError(400, 'INVALID_SHIPPING', 'Shipping specified for an unrelated store');
  }
  let totalMinor = 0;
  const orders: Prisma.OrderUncheckedCreateWithoutCheckoutInput[] = [];
  for (const [storeId, group] of groups) {
    const express = input.shipping[storeId] === 'express';
    if (express && input.currency !== 'THB') {
      throw new AppError(400, 'INVALID_SHIPPING', 'Express delivery is available only for THB orders');
    }
    const shippingMinor = express ? 8000 : 0;
    const subtotalMinor = group.items.reduce((sum, item) => sum + item.unitPriceMinor * item.quantity, 0);
    totalMinor += subtotalMinor + shippingMinor;
    if (totalMinor > 2_147_483_647) throw new AppError(400, 'TOTAL_TOO_LARGE', 'Checkout total too large');
    orders.push({
      id: 'SP-' + randomBytes(8).toString('hex').toUpperCase(), storeId, storeName: group.name,
      shippingMethod: express ? 'EXPRESS' : 'STANDARD', currency: input.currency,
      shippingMinor, subtotalMinor, totalMinor: subtotalMinor + shippingMinor,
      expiresAt: new Date(now + 86_400_000),
      items: { createMany: { data: group.items } }, address: { create: input.delivery },
      history: { create: { status: 'PENDING', paymentStatus: 'UNPAID', actorId: customerId } },
    });
  }
  return { totalMinor, orders };
}

export async function submitCheckout(actor: PublicUser, input: CheckoutInput) {
  if (actor.role !== 'CUSTOMER') throw new AppError(403, 'FORBIDDEN', 'Only customers can check out');
  const { idempotencyKey, currency } = input;
  const customerId = actor.id;
  const requestHash = createHash('sha256').update(JSON.stringify({
    // Retries can change UI language without changing the purchase or its original record.
    ...input, policy: undefined, items: [...input.items].sort((a, b) => a.variantId.localeCompare(b.variantId)),
    shipping: Object.entries(input.shipping).sort(),
  })).digest('hex');
  const previous = () => prisma.checkout.findUnique({
    where: { customerId_idempotencyKey: { customerId, idempotencyKey } },
    select: { id: true, requestHash: true },
  });
  const replay = async (saved: { id: string; requestHash: string }) => {
    if (saved.requestHash !== requestHash) {
      throw new AppError(409, 'KEY_REUSED', 'Checkout key already used with different details');
    }
    return { created: false, data: await getCheckout(actor, saved.id) };
  };
  const existing = await previous();
  if (existing) return replay(existing);
  try {
    const checkout = await prisma.$transaction(async tx => {
      const variants = await tx.productVariant.findMany({
        where: {
          id: { in: input.items.map(item => item.variantId) }, isActive: true,
          product: { status: 'ACTIVE', store: { status: 'ACTIVE' } },
        },
        select: catalogSelect,
      });
      const { totalMinor, orders } = splitOrders(customerId, input, variants, Date.now());
      const removed = await tx.cartItem.deleteMany({
        where: { customerId, OR: input.items.map(({ variantId, quantity }) => ({ variantId, quantity })) },
      });
      if (removed.count) await tx.user.update({ where: { id: customerId }, data: { cartVersion: { increment: 1 } } });
      return tx.checkout.create({
        data: { customerId, idempotencyKey, requestHash, totalMinor, currency, policyAcceptances: { create: { userId: customerId, ...acceptance('CHECKOUT', input.policy) } }, orders: { create: orders } },
        select: checkoutSelect,
      });
    }, { isolationLevel: 'RepeatableRead' });
    return { created: true, data: { ...checkout, orders: checkout.orders.map(withQr) } };
  } catch (error) {
    // Concurrent duplicate submissions compete on the customer/key unique constraint.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const saved = await previous();
      if (saved) return replay(saved);
    }
    throw error;
  }
}

const transitions: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: ['COMPLETED'],
  COMPLETED: [], REJECTED: [], CANCELLED: [], EXPIRED: [],
};

async function updateInventory(
  tx: Prisma.TransactionClient, actorId: string, orderId: string,
  action: 'reserve' | 'release' | 'ship',
) {
  // Use the same lock order for shared variants across different orders.
  const items = await tx.orderItem.findMany({
    where: { orderId }, orderBy: { variantId: 'asc' },
    select: {
      quantity: true, variant: { select: {
        inventory: true, isActive: true,
        product: { select: { status: true, store: { select: { status: true } } } },
      } },
    },
  });
  for (const { variant, quantity } of items) {
    const stock = variant.inventory;
    if (!stock) throw stockError();
    const { id, quantityOnHand, reservedQuantity } = stock;
    if (action === 'reserve') {
      if (!variant.isActive || variant.product.status !== 'ACTIVE' || variant.product.store.status !== 'ACTIVE') {
        throw new AppError(409, 'VARIANT_UNAVAILABLE', 'Cannot confirm an unavailable item');
      }
      if (quantityOnHand - reservedQuantity < quantity) throw stockError();
    } else if (reservedQuantity < quantity || quantityOnHand < quantity) {
      throw stockError();
    }
    const changed = await tx.inventory.updateMany({
      where: { id, quantityOnHand, reservedQuantity },
      data: {
        reservedQuantity: { increment: action === 'reserve' ? quantity : -quantity },
        ...(action === 'ship' ? { quantityOnHand: { decrement: quantity } } : {}),
      },
    });
    if (!changed.count) throw new AppError(409, 'STOCK_CHANGED', 'Stock changed, try again');
    if (action === 'ship') {
      await tx.stockMovement.create({ data: {
        actorId, inventoryId: id, type: 'SALE', quantityDelta: -quantity, reason: 'Shipped ' + orderId,
      } });
    }
  }
}

export async function updateOrder(actor: PublicUser, id: string, change: StatusChange | PaymentChange) {
  return prisma.$transaction(async tx => {
    const order = await tx.order.findFirst({
      where: { id, ...scope(actor) }, select: { status: true, paymentStatus: true, expiresAt: true },
    });
    if (!order) throw missing();
    const { status: before, paymentStatus: previousPayment } = order;
    const status = 'status' in change ? change.status : before;
    const paymentStatus = 'paymentStatus' in change ? change.paymentStatus : previousPayment;
    if (actor.role === 'CUSTOMER' && !(
      ('status' in change) && ((before === 'PENDING' && status === 'CANCELLED')
        || (before === 'DELIVERED' && status === 'COMPLETED'))
    )) throw new AppError(403, 'FORBIDDEN', 'Customers can only cancel pending orders or confirm receipt');
    if ('status' in change) {
      if (!transitions[before].includes(status)) {
        throw new AppError(409, 'INVALID_TRANSITION', 'This order status change is not allowed');
      }
    } else {
      const canPay = previousPayment === 'UNPAID' && ['CONFIRMED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'COMPLETED'].includes(before);
      const canRefund = previousPayment === 'PAID' && ['CANCELLED', 'DELIVERED', 'COMPLETED'].includes(before);
      if (!(paymentStatus === 'PAID' ? canPay : canRefund)) {
        throw new AppError(409, 'INVALID_PAYMENT_STATUS', 'This payment change is not allowed');
      }
    }
    const now = new Date();
    if (before === 'PENDING' && order.expiresAt <= now) throw new AppError(409, 'ORDER_EXPIRED', 'Order expired');
    const changed = await tx.order.updateMany({
      where: { id, status: before, paymentStatus: previousPayment, ...(before === 'PENDING' ? { expiresAt: { gt: now } } : {}) },
      data: change,
    });
    if (!changed.count) throw conflict();
    if ('status' in change) {
      if (status === 'CONFIRMED') await updateInventory(tx, actor.id, id, 'reserve');
      if (status === 'CANCELLED' && before !== 'PENDING') await updateInventory(tx, actor.id, id, 'release');
      if (status === 'SHIPPED') await updateInventory(tx, actor.id, id, 'ship');
    }
    await tx.orderStatusHistory.create({ data: { orderId: id, actorId: actor.id, status, paymentStatus } });
    return withQr(await tx.order.findUniqueOrThrow({ where: { id }, select: detail }));
  });
}

// Pending orders never reserve stock. Compare-and-set protects races with confirmation and other workers.
export async function expirePendingOrders(now = new Date()) {
  const where = { status: 'PENDING' as const, expiresAt: { lte: now } };
  const rows = await prisma.order.findMany({ where, select: { id: true }, take: 100, orderBy: { expiresAt: 'asc' } });
  for (const { id } of rows) {
    await prisma.$transaction(async tx => {
      const changed = await tx.order.updateMany({ where: { id, ...where }, data: { status: 'EXPIRED' } });
      if (changed.count) {
        await tx.orderStatusHistory.create({ data: { orderId: id, status: 'EXPIRED', paymentStatus: 'UNPAID' } });
      }
    });
  }
}
