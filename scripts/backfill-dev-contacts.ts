import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { sampleContacts } from './sample-contacts.js';

if (env.NODE_ENV !== 'development' || !/_(dev|test)$/.test(new URL(env.DATABASE_URL).pathname))
  throw new Error('Sample contacts require a development database ending in _dev or _test');

try {
  const stores = await prisma.store.findMany({ where: { contacts: { none: {} } }, select: { id: true } });
  if (stores.length) {
    await prisma.storeContact.createMany({
      data: stores.flatMap(({ id }) => sampleContacts.map(contact => ({ ...contact, storeId: id }))),
    });
  }
  const rows = await prisma.store.findMany({ select: { contacts: { select: { isPrimary: true, url: true } } } });
  if (rows.some(row => row.contacts.filter(contact => contact.isPrimary).length !== 1))
    throw new Error('A store is missing a unique primary contact');
  console.log('Backfilled', stores.length, 'Verified', rows.length, 'With both example links',
    rows.filter(row => sampleContacts.every(item => row.contacts.some(c =>
      c.url === item.url && c.isPrimary === item.isPrimary))).length);
} finally {
  await prisma.$disconnect();
}
