import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { prisma } from '../src/config/database.js';
import { issueCode, verifyCode } from '../src/modules/verification/verification.service.js';
import { mockCode } from './verification-fixture.js';

const email = 'reader@example.com';
const user = { id: 'reader', sessionVersion: 3 };
const send = vi.fn<typeof fetch>();
const codes = prisma.emailVerification;
beforeEach(() => {
  env.RESEND_API_KEY = 're_test';
  env.RESEND_FROM = 'hello@example.org';
  vi.stubGlobal('fetch', send);
  send.mockResolvedValue(new Response('{}'));
  vi.mocked(codes.updateMany).mockResolvedValue({ count: 0 });
  vi.mocked(codes.deleteMany).mockResolvedValue({ count: 1 });
  vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(['en','th','my'])('sends a localized registration code via Resend in %s', async language => {
  const result = await request(app).post('/api/v1/auth/registration-code').send({email,language}).expect(200);
  const [url, options] = send.mock.calls[0]!;
  expect(url).toBe('https://api.resend.com/emails');
  const message = JSON.parse(String(options?.body));
  expect(message.to).toEqual([email]);
  expect(message.html).toContain('lang="' + language + '"');
  const code = message.text.match(/^\d{6}$/m)?.[0];
  expect(code).toMatch(/^\d{6}$/);
  expect(result.body.data).toBeNull();
  const row = vi.mocked(codes.create).mock.calls[0]![0].data;
  expect(row.digest).toMatch(/^[0-9a-f]{64}$/);
  expect(+row.expiresAt - +row.sentAt).toBe(300000);
  vi.mocked(codes.findUnique).mockResolvedValue(row as never);
  const consume = await verifyCode('register', email, code);
  await expect(verifyCode('reset', email, code, user)).rejects.toMatchObject({ code: 'INVALID_CODE' });
  await consume(prisma);
  vi.mocked(codes.deleteMany).mockResolvedValueOnce({ count: 0 });
  await expect(consume(prisma)).rejects.toMatchObject({ code: 'INVALID_CODE' });
});
it('rejects missing configuration and never returns a fallback code', async () => {
  env.RESEND_API_KEY = '';
  await request(app).post('/api/v1/auth/registration-code').send({ email, language:'my' }).expect(503);
  expect(send).not.toHaveBeenCalled();
});
it('cleans up only the failed generation when Resend rejects a message', async () => {
  send.mockResolvedValueOnce(new Response('{}',{status:403}));
  await expect(issueCode('register',email,'th')).rejects.toMatchObject({code:'EMAIL_UNAVAILABLE'});
  expect(codes.deleteMany).toHaveBeenLastCalledWith({where:{key:expect.any(String),digest:expect.any(String)}});
});
it('prevents delivery during cooldown', async () => {
  vi.mocked(codes.create).mockRejectedValueOnce(Object.assign(new Error(),{code:'P2002'}));
  await expect(issueCode('register',email,'en')).rejects.toMatchObject({code:'CODE_COOLDOWN'});
  expect(send).not.toHaveBeenCalled();
});
it('requires authentication to send a change code', async () => {
  await request(app).post('/api/v1/auth/email-change-code').send({email,language:'en',currentPassword:'abcdef'}).expect(401);
  expect(send).not.toHaveBeenCalled();
});
it('rejects expired, exhausted and wrong-session codes and counts incorrect guesses',async()=>{
  mockCode('change',email,user);
  const row = (await codes.findUnique({where:{key:'unused'}}))!;
  for(const change of [{attempts:5},{expiresAt:new Date(0)}]){
    vi.mocked(codes.findUnique).mockResolvedValueOnce({...row,...change});
    await expect(verifyCode('change',email,'123456',user)).rejects.toMatchObject({code:'INVALID_CODE'});
  }
  await expect(verifyCode('change',email,'123456',{...user,sessionVersion:4})).rejects.toMatchObject({code:'INVALID_CODE'});
  expect(codes.updateMany).toHaveBeenCalledWith({where:{key:row.key,digest:row.digest,attempts:{lt:5}},data:{attempts:{increment:1}}});
});
it('returns identical forgot responses for registered and unknown addresses',async()=>{
  const forgot=()=>request(app).post('/api/v1/auth/forgot-password').send({email,language:'en'}).expect(202);
  const unknown=await forgot();
  expect(send).not.toHaveBeenCalled();
  vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(user as never);
  expect((await forgot()).body).toEqual(unknown.body);
  expect(send).toHaveBeenCalledTimes(1);
});
it('checks the reset code before changing the password and revokes sessions',async()=>{
  vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);
  mockCode('reset',email,user);
  vi.mocked(prisma.user.updateMany).mockResolvedValueOnce({count:1});
  const password='new-password';
  const reset=(code:string)=>request(app).post('/api/v1/auth/reset-password').send({email,code,password,confirmPassword:password});
  await reset('000000').expect(400);
  expect(prisma.user.updateMany).not.toHaveBeenCalled();
  await reset('123456').expect(200);
  const data=vi.mocked(prisma.user.updateMany).mock.calls[0]![0].data;
  expect(await bcrypt.compare(password,String(data.passwordHash))).toBe(true);
  expect(data.sessionVersion).toEqual({increment:1});
  expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({where:{userId:user.id}});
});
