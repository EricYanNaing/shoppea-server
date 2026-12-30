import { z } from 'zod';
import { ContactPlatform } from '../../generated/prisma/client.js';

// Accept profile/chat links only. Never persist arbitrary destinations or tracking parameters.
const profiles: Record<ContactPlatform, RegExp> = {
  FACEBOOK: /^https:\/\/facebook\.com\/(?:[a-zA-Z0-9.]+|profile\.php\?id=\d+)$/,
  MESSENGER: /^https:\/\/m\.me\/[a-zA-Z0-9.]+$/,
  TELEGRAM: /^https:\/\/t\.me\/[a-zA-Z][a-zA-Z0-9_]{3,31}$/,
  LINE: /^https:\/\/(?:line\.me\/(?:ti\/p\/[~@]?|R\/ti\/p\/@?)|lin\.ee\/)[\w.-]+$/,
  WHATSAPP: /^https:\/\/wa\.me\/[1-9]\d{6,14}$/,
  INSTAGRAM: /^https:\/\/instagram\.com\/[\w.]{1,30}$/,
};

const displayName = z.string().trim().min(1).max(80)
  .regex(/^[^\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]+$/, 'Use a single line of text')
  .nullable().optional();

export const contactSchema = z.object({
  displayName,
  platform: z.enum(ContactPlatform),
  url: z.string().trim().max(320).transform(url => url.replace(/\/$/, '')
    .replace(/^https:\/\/(?:www\.|m\.)(facebook\.com\/)/, 'https://$1')
    .replace(/^https:\/\/www\.instagram\.com\//, 'https://instagram.com/')),
  isPrimary: z.boolean().optional(),
}).strict().refine(({ platform, url }) => profiles[platform].test(url)
  && !/\/(?:\.{1,2}|profile\.php|l\.php|login|share|sharer\.php)$/i.test(url), {
  path: ['url'], message: 'Use a direct HTTPS profile or chat link for this platform',
});

export const contactsSchema = z.array(contactSchema).min(1)
  .refine(rows => new Set(rows.map(row => row.url.toLowerCase())).size === rows.length,
    'Contact links must be unique')
  .refine(rows => rows.filter(row => row.isPrimary).length === 1 ||
    (rows.length === 1 && rows[0]?.isPrimary === undefined), 'Choose exactly one primary contact')
  .transform(rows => rows.map(row => ({ ...row, isPrimary: row.isPrimary ?? rows.length === 1 })));

const id = z.string().trim().min(1).max(191);
export const contactParams = z.object({ id, contactId: id }).strict();
export const editContactSchema = z.object({
  displayName,
  platform: z.enum(ContactPlatform).optional(),
  url: z.string().trim().max(320).optional(),
  isPrimary: z.literal(true).optional(),
}).strict().refine(data => Object.keys(data).length > 0, 'Provide a display name, link, platform or primary selection');

export type ContactInput = z.infer<typeof contactSchema>;
export type ContactEdit = z.infer<typeof editContactSchema>;
