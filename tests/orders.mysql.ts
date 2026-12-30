// Opt-in integration check. Use a disposable, migrated local database. This creates test records.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';

const url = new URL(process.env.ORDER_TEST_DATABASE_URL ?? 'about:blank');
assert.ok(url.protocol === 'mysql:' && url.hostname === '127.0.0.1' && url.pathname.endsWith('_test'),
  'Set ORDER_TEST_DATABASE_URL to a disposable local MySQL database ending in _test');
process.env.DATABASE_URL = url.href;
process.env.JWT_SECRET = randomUUID();
process.env.NODE_ENV = 'test';
const { app } = await import('../src/app.js');
const { prisma } = await import('../src/config/database.js');
const { expirePendingOrders } = await import('../src/modules/orders/order.service.js');
const api = '/api/v1/orders';
const key = randomUUID();
const customer = key + '-customer';
const merchant = key + '-merchant';
const other = key + '-other';
function cookie(id: string) {
  return 'accessToken=' + jwt.sign({ id, sessionVersion: 0 }, process.env.JWT_SECRET!, { expiresIn: '5m' });
}
const status = (actor: string, id: string, next: string) =>
  request(app).patch(api + '/' + id + '/status').set('Cookie', cookie(actor)).send({ status: next });
const stock = (variantId: string) => prisma.inventory.findUniqueOrThrow({ where: { variantId } });

try {
  await prisma.user.createMany({ data: [customer, merchant, other].map(id => ({
    id, name: 'Example', email: id + '@example.com', passwordHash: 'disabled',
    role: id === customer ? 'CUSTOMER' as const : 'MERCHANT' as const,
  })) });
  for (const ownerId of [merchant, other]) {
    await prisma.store.create({ data: {
      id: ownerId, ownerId, name: 'Shop ' + ownerId, slug: ownerId, status: 'ACTIVE',
      contacts: { create: { platform: 'FACEBOOK', url: 'https://facebook.com/testshop', isPrimary: true } },
      products: { create: {
        name: 'Bag', slug: 'bag', priceMinor: 12000, currency: 'THB', discountPercent: 10,
        status: 'ACTIVE', mainImageUrl: 'https://example.com/bag.jpg', galleryImageUrls: [],
        variants: { create: ['a', 'b'].map(label => ({
          id: ownerId + label, label, options: { color: label }, priceMinor: label === 'a' ? 10000 : null,
          inventory: { create: { quantityOnHand: 1 } },
        })) },
      } },
    } });
  }
  const input = {
    policy: { version: '1.0', accepted: true, language: 'en' } as const, idempotencyKey: key, currency: 'THB',
    delivery: { name: 'Alex', phone: '+6612345678', street: 'Main', city: 'Bangkok', country: 'Thailand' },
    shipping: { [merchant]: 'express' },
    items: [merchant + 'a', merchant + 'b', other + 'a'].map(variantId => ({
      variantId, quantity: 1, unitPriceMinor: variantId.endsWith('a') ? 9000 : 10800,
    })),
  };
  const submit = (body: object = input) => request(app).post(api + '/checkout').set('Cookie', cookie(customer)).send(body);
  const [first, second] = await Promise.all([submit(), submit()]);
  assert.deepEqual([first.status, second.status].sort(), [200, 201]);
  assert.deepEqual(first.body.data, second.body.data);
  const checkout = first.body.data;
  assert.equal(checkout.orders.length, 2);
  await submit({ ...input, policy: { ...input.policy, language: 'th' } }).expect(200);
  const records = await prisma.policyAcceptance.findMany({ where: { checkoutId: checkout.id } });
  assert.equal(records.length, 1);
  assert.equal(records[0]?.userId, customer);
  assert.equal(records[0]?.language, 'en');
  assert.deepEqual(records[0]?.documents, ['terms', 'returns']);
  await request(app).get('/api/v1/policies/me').set('Cookie', cookie(customer)).expect(200)
    .expect(res => assert.equal(res.body.data[0].id, records[0]?.id));
  await request(app).get('/api/v1/policies/me').set('Cookie', cookie(merchant)).expect(200)
    .expect(res => assert.deepEqual(res.body.data, []));
  for (const order of checkout.orders) assert.equal(order.store.contacts[0].isPrimary, true);
  assert.equal(checkout.totalMinor, 36800);
  const [a, b] = checkout.orders;
  assert.equal(a.items.length, 2);
  assert.equal(a.totalMinor, 27800);
  assert.equal(b.totalMinor, 9000);
  assert.notEqual(a.id, b.id);
  assert.equal((await stock(merchant + 'a')).reservedQuantity, 0);
  await submit({ ...input, items: input.items.slice(0, 1) }).expect(409);
  await submit({ ...input, idempotencyKey: randomUUID(), items: input.items.map(i => ({ ...i, unitPriceMinor: 1 })) }).expect(409);
  assert.equal(await prisma.checkout.count({ where: { customerId: customer } }), 1);
  await request(app).get(api + '/checkout/' + checkout.id).set('Cookie', cookie(customer)).expect(200);
  await request(app).get(api + '/checkout/' + checkout.id).set('Cookie', cookie(merchant)).expect(403);
  const list = await request(app).get(api).set('Cookie', cookie(merchant)).expect(200);
  assert.deepEqual(list.body.data.map((o: { id: string }) => o.id), [a.id]);
  await request(app).get(api + '/' + b.id).set('Cookie', cookie(merchant)).expect(404);
  await request(app).get(b.qrUrl).set('Cookie', cookie(merchant)).expect(404);
  for (const order of [a, b]) {
    const qr = await request(app).get(order.qrUrl).set('Cookie', cookie(customer)).expect(200).expect('Content-Type', /png/);
    assert.equal(qr.body.subarray(1, 4).toString(), 'PNG');
  }
  await status(customer, a.id, 'CONFIRMED').expect(403);
  await status(merchant, b.id, 'REJECTED').expect(404);
  await status(other, b.id, 'REJECTED').expect(200);
  await status(merchant, a.id, 'SHIPPED').expect(409);
  const rival = (await submit({ ...input, idempotencyKey: randomUUID() }).expect(201)).body.data.orders[0];
  const races = await Promise.all([a, rival].map(o => status(merchant, o.id, 'CONFIRMED')));
  assert.deepEqual(races.map(r => r.status).sort(), [200, 409]);
  const [winner, loser] = races[0]!.status === 200 ? [a, rival] : [rival, a];
  assert.equal((await stock(merchant + 'a')).reservedQuantity, 1);
  await status(merchant, winner.id, 'CANCELLED').expect(200);
  assert.equal((await stock(merchant + 'a')).reservedQuantity, 0);
  await status(merchant, loser.id, 'CONFIRMED').expect(200);
  await status(merchant, loser.id, 'PREPARING').expect(200);
  await status(merchant, loser.id, 'SHIPPED').expect(200);
  await status(merchant, loser.id, 'SHIPPED').expect(409);
  assert.equal((await stock(merchant + 'a')).quantityOnHand, 0);
  assert.equal((await stock(merchant + 'b')).reservedQuantity, 0);
  await status(merchant, loser.id, 'DELIVERED').expect(200);
  await request(app).patch(api + '/' + loser.id + '/payment').set('Cookie', cookie(merchant)).send({paymentStatus:'PAID'}).expect(200);
  const completed = await status(customer, loser.id, 'COMPLETED').expect(200);
  assert.equal(completed.body.data.history.length, 7);
  const pending = await prisma.order.findFirstOrThrow({ where: { storeId: other, status: 'PENDING' } });
  await prisma.order.update({ where: { id: pending.id }, data: { expiresAt: new Date(0) } });
  await status(other, pending.id, 'CONFIRMED').expect(409);
  await expirePendingOrders();
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: pending.id } })).status, 'EXPIRED');
  console.log('Split checkout integration passed');
} finally {
  await prisma.$disconnect();
}
