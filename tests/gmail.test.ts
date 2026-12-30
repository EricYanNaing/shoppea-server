import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../src/config/env.js';
import { sendCode } from '../src/modules/verification/verification.mail.js';

const to = 'recipient@example.org';
const send = vi.fn<typeof fetch>();
beforeEach(() => {
  Object.assign(env, {
    EMAIL_PROVIDER: 'gmail', GMAIL_USER: 'shoppeahub97@gmail.com',
    GMAIL_CLIENT_ID: 'test-client', GMAIL_CLIENT_SECRET: 'test-secret',
    GMAIL_REFRESH_TOKEN: 'test-refresh', RESEND_API_KEY: 're_test', RESEND_FROM: 'test@example.org',
  });
  vi.stubGlobal('fetch', send);
  vi.spyOn(OAuth2Client.prototype, 'getAccessToken').mockImplementation(async () => ({ token: 'test-access' }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  send.mockReset();
});

it.each([
  ['register', 'en', 'Your Shoppea verification code'],
  ['reset', 'my', 'စကားဝှက်'],
  ['change', 'th', 'ยืนยันอีเมล'],
] as const)('builds Gmail MIME for %s in %s', async (purpose, language, subject) => {
  send.mockResolvedValueOnce(new Response('{}'));
  await sendCode(to, purpose, language, '012345');
  const [url, options] = send.mock.calls[0]!;
  expect(url).toBe('https://gmail.googleapis.com/gmail/v1/users/shoppeahub97%40gmail.com/messages/send');
  expect(options?.headers).toMatchObject({ Authorization: 'Bearer test-access' });
  const { raw } = JSON.parse(String(options?.body));
  expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
  const mime = Buffer.from(raw, 'base64url').toString();
  expect(mime).toContain('From: Shoppea <shoppeahub97@gmail.com>');
  expect(mime).toContain('To: ' + to);
  expect(mime).toContain('multipart/alternative');
  // Folded adjacent MIME encoded words decode without the intervening whitespace.
  const decoded = mime.replace(/\?=\s+(?==\?UTF-8\?B\?)/gi, '?=').replace(/\r\n[ \t]+/g, ' ')
    .replace(/=\?UTF-8\?B\?([^?]+)\?=/gi, (_, b) => Buffer.from(b, 'base64').toString());
  expect(decoded).toContain(subject);
  const parts = mime.split(/\r\n--[^\r\n]+\r\n/).slice(1, 3);
  expect(parts).toHaveLength(2);
  for (const part of parts) {
    const body = part.slice(part.indexOf('\r\n\r\n')+4);
    const content = part.includes('Encoding: base64') ? Buffer.from(body,'base64').toString() : body.replace(/=\r\n/g,'');
    expect(content).toContain('012345');
  }
});
it('rejects missing Gmail configuration without falling back to Resend', async () => {
  env.GMAIL_REFRESH_TOKEN = '';
  await expect(sendCode(to,'register','en','123456')).rejects.toMatchObject({ code:'EMAIL_UNAVAILABLE' });
  expect(send).not.toHaveBeenCalled();
});
it('never leaks authorization failures', async () => {
  vi.mocked(OAuth2Client.prototype.getAccessToken).mockImplementationOnce(async () => { throw new Error('private-token'); });
  await expect(sendCode(to,'register','en','123456')).rejects.toMatchObject({message:'Email delivery unavailable'});
  expect(send).not.toHaveBeenCalled();
});
it('retries rejected access once', async () => {
  send.mockResolvedValueOnce(new Response('',{status:401})).mockResolvedValueOnce(new Response('{}'));
  await sendCode(to,'reset','th','012345');
  expect(send).toHaveBeenCalledTimes(2);
});
it('does not retry uncertain delivery or switch providers', async () => {
  send.mockRejectedValueOnce(new Error('timeout'));
  await expect(sendCode(to,'register','en','123456')).rejects.toMatchObject({ code:'EMAIL_UNAVAILABLE' });
  expect(send).toHaveBeenCalledTimes(1);
});
