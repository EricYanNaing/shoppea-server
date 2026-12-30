import { describe, expect, it } from 'vitest';
import { createStoreSchema } from '../src/modules/stores/store.validation.js';
import { contactSchema, editContactSchema } from '../src/modules/store-contacts/store-contact.validation.js';
import { sampleContacts } from '../scripts/sample-contacts.js';

const page = { platform: 'FACEBOOK', url: 'https://www.facebook.com/shoppea/' };
const chat = { platform: 'MESSENGER', url: 'https://m.me/shoppea' };
const shop = { policy: { version: '1.0', accepted: true, language: 'en', adult: true, privacyAcknowledged: true } as const, name: 'Test shop', categoryIds: ['one'] };

describe('store contact validation', () => {
  it('makes a single link primary and normalizes the domain', () => {
    expect(createStoreSchema.parse({ ...shop, contacts: [page] }).contacts)
      .toEqual([{ ...page, isPrimary: true, url: 'https://facebook.com/shoppea' }]);
  });
  it('supports custom names, including resetting a name to the default', () => {
    expect(contactSchema.parse({ ...page, displayName: '  Sales  ' }).displayName).toBe('Sales');
    expect(editContactSchema.parse({ displayName: null })).toEqual({ displayName: null });
    for (const displayName of ['  ', 'a'.repeat(81), 'a\nb']) {
      expect(editContactSchema.safeParse({ displayName }).success).toBe(false);
    }
  });
  it('permits two different pages on the same platform', () => {
    expect(createStoreSchema.parse({ ...shop, contacts: sampleContacts }).contacts).toEqual(sampleContacts);
  });
  it('requires one primary and unique links', () => {
    for (const contacts of [undefined, [], [{ ...page, isPrimary: false }], [page, chat],
      [page, chat].map(row => ({ ...row, isPrimary: true })),
      [{ ...page, isPrimary: true }, { ...page, url: 'https://facebook.com/shoppea' }]]) {
      expect(createStoreSchema.safeParse({ ...shop, contacts }).success).toBe(false);
    }
    expect(editContactSchema.safeParse({ isPrimary: false }).success).toBe(false);
  });
  it.each(['http://facebook.com/shop', 'https://facebook.com.evil.test/shop', 'https://facebook.com@evil.test/shop',
    'https://facebook.com/', 'https://facebook.com/l.php?u=https://evil.test', 'https://facebook.com/..',
    'https://t.me/shoppea', 'javascript:alert(1)'])('rejects %s for Facebook', url => {
    expect(contactSchema.safeParse({ ...page, url }).success).toBe(false);
  });
  it.each([['MESSENGER','https://m.me/shoppea'], ['TELEGRAM','https://t.me/shoppea'],
    ['LINE','https://line.me/ti/p/@shoppea'], ['WHATSAPP','https://wa.me/66123456789'],
    ['INSTAGRAM','https://www.instagram.com/shoppea/']])('accepts %s', (platform, url) => {
    expect(contactSchema.safeParse({ platform, url }).success).toBe(true);
  });
});
