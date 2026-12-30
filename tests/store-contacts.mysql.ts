// Opt-in integration check. Use a disposable, migrated local database. This creates test records.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';

const url = new URL(process.env.CONTACT_TEST_DATABASE_URL ?? 'about:blank');
assert.ok(url.protocol === 'mysql:' && url.hostname === '127.0.0.1' && url.pathname.endsWith('_test'),
  'Set CONTACT_TEST_DATABASE_URL to a disposable local MySQL database ending in _test');
process.env.DATABASE_URL = url.href;
process.env.JWT_SECRET = randomUUID();
process.env.NODE_ENV = 'test';
const { app } = await import('../src/app.js');
const { prisma } = await import('../src/config/database.js');
const key = randomUUID();
const api = '/api/v1/stores';
function cookie(id: string) {
  return 'accessToken=' + jwt.sign({ id: key + id, sessionVersion: 0 }, process.env.JWT_SECRET!, { expiresIn: '5m' });
}
try {
  for (const role of ['MERCHANT', 'ADMIN', 'CUSTOMER', 'OTHER'] as const) {
    await prisma.user.create({ data: { id: key + role, email: key + role + '@example.invalid',
      name: role, passwordHash: 'disabled', role: role === 'OTHER' ? 'MERCHANT' : role } });
  }
  const category = await prisma.storeCategory.create({ data: { name: key, slug: key } });
  const owner = cookie('MERCHANT');
  const shop = { policy: { version: '1.0', accepted: true, language: 'en', adult: true, privacyAcknowledged: true } as const, name: key, categoryIds: [category.id] };
  const link = { platform: 'TELEGRAM', url: 'https://t.me/example1' };
  const submit = (data: object) => request(app).post(api).set('Cookie', owner).send(data);
  await submit(shop).expect(400);
  const { body: { data } } = await submit({ ...shop, contacts: [link] }).expect(201);
  const record = await prisma.policyAcceptance.findFirstOrThrow({ where: { storeId: data.id } });
  assert.equal(record.userId, key + 'MERCHANT');
  assert.deepEqual(record.documents, ['terms', 'privacy', 'merchant', 'prohibited']);
  const path = api + '/' + data.id + '/contacts';
  const review = (status: string) => request(app).patch(api + '/' + data.id + '/review')
    .set('Cookie', cookie('ADMIN')).send({ status }).expect(200);
  await review('ACTIVE');
  const first = data.contacts[0].id;
  assert.equal(data.contacts[0].isPrimary, true);
  await request(app).delete(path + '/' + first).set('Cookie', owner).expect(409);
  await request(app).post(path).send(link).expect(401);
  for (const actor of ['CUSTOMER','OTHER'])
    await request(app).post(path).set('Cookie', cookie(actor)).send(link).expect(403);
  const add = (id: number) => request(app).post(path).set('Cookie', owner)
    .send({ ...link, url: 'https://t.me/example' + id, isPrimary: true });
  await add(1).expect(409);
  await Promise.all([add(2).expect(201), add(3).expect(201)]);
  await request(app).get(api + '/' + key).expect(404);
  const rows = (await request(app).get(api + '/' + data.id + '/manage').set('Cookie', owner).expect(200)).body.data.contacts;
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((row: { isPrimary: boolean }) => row.isPrimary), [true, false, false]);
  await request(app).patch(path + '/' + first).set('Cookie', owner).send({ isPrimary: true }).expect(200);
  await request(app).delete(path + '/' + rows[0].id).set('Cookie', owner).expect(200);
  await request(app).patch(path + '/' + first).set('Cookie', owner).send({ url: 'https://evil.test/' }).expect(400);
  await request(app).patch(path + '/' + first).set('Cookie', owner).send({ url: 'https://t.me/updated' }).expect(200);
  await review('ACTIVE');
  const visible = (await request(app).get(api + '/' + key).expect(200)).body.data.contacts;
  assert.equal(visible.length, 2);
  assert.equal(visible[0].url, 'https://t.me/updated');
  assert.equal(visible[0].isPrimary, true);
  await review('SUSPENDED');
  await add(4).expect(409);
  console.log('Store contact integration passed');
} finally {
  await prisma.$disconnect();
}
