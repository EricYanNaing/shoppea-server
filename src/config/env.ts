import 'dotenv/config';
import { z } from 'zod';

export const envSchema = z.object({
  EMAIL_PROVIDER: z.enum(['resend', 'gmail']).default('resend'),
  GMAIL_USER: z.string().trim().toLowerCase().default('shoppeahub97@gmail.com'),
  GMAIL_CLIENT_ID: z.string().trim().optional(),
  GMAIL_CLIENT_SECRET: z.string().trim().optional(),
  GMAIL_REFRESH_TOKEN: z.string().trim().optional(),
  RESEND_API_KEY: z.string().trim().optional(),
  RESEND_FROM: z.string().trim().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must contain at least 32 characters'),
  DATABASE_URL: z.string().url().refine((value) => {
    try {
      const url = new URL(value);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      const options = [...url.searchParams.entries()];
      const strictTls = options.length === 1
        && options[0]?.[0] === 'sslaccept' && options[0]?.[1] === 'strict';
      return url.protocol === 'mysql:' && Boolean(url.hostname && url.username && url.pathname.length > 1)
        && !url.hash && (strictTls || (local && options.length === 0));
    } catch { return false; }
  }, 'Use a MySQL URL; remote databases require ?sslaccept=strict (no other URL options are supported)'),
});

const result = envSchema.safeParse(process.env);
if (!result.success) {
  // Never print environment values, which may contain credentials.
  throw new Error(`Invalid environment configuration: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`);
}
export const env = result.data;
