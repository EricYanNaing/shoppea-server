import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { policySchema, accountPolicySchema } from '../src/modules/policies/policy.validation.js';

const policy = { version: '1.0', language: 'my', accepted: true, adult: true, privacyAcknowledged: true };
describe('policy decisions', () => {
  it('publishes the current requirements but protects personal history', async () => {
    const result = await request(app).get('/api/v1/policies').expect(200);
    expect(result.body.data).toMatchObject({ version: '1.0', languages: ['en','my','th'],
      required: { REGISTRATION: ['terms','privacy'], CHECKOUT: ['terms','returns'] } });
    await request(app).get('/api/v1/policies/me').expect(401);
  });
  it('rejects missing, false, stale or forged acknowledgments before writing', async () => {
    for (const value of [undefined,{...policy, accepted:false},{...policy,adult:false},
      {...policy,privacyAcknowledged:false},{...policy,version:'0.9'},{...policy,language:'xx'},
      {...policy,acceptedAt:'2026-01-01'}, {...policy,userId:'other'}]) {
      await request(app).post('/api/v1/auth/register').send({
        code:'123456', name:'Customer', email:'customer@example.com', password:'password', confirmPassword:'password', policy:value,
      }).expect(400);
    }
    expect(prisma.user.create).not.toHaveBeenCalled();
  });
  it.each(['en','my','th'])('accepts only the explicit current decision in %s', language => {
    expect(accountPolicySchema.safeParse({...policy,language}).success).toBe(true);
    expect(policySchema.safeParse({language,version:'1.0',accepted:true}).success).toBe(true);
    expect(policySchema.safeParse({language,version:'1.0',accepted:false}).success).toBe(false);
  });
});
