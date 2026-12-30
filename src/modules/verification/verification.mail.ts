import { verificationTemplate } from './verification.template.js';
import { gmailConfig, sendGmail } from './verification.gmail.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/app-error.js';
import type { Language, Purpose } from './verification.types.js';

const unavailable = () => new AppError(503, 'EMAIL_UNAVAILABLE', 'Email delivery unavailable');
export function requireMailer() {
  if (env.EMAIL_PROVIDER === 'gmail') {
    if (!gmailConfig()) throw unavailable();
    return;
  }
  if (!env.RESEND_API_KEY || !env.RESEND_FROM || !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(env.RESEND_FROM)) throw unavailable();
}

export async function sendCode(to: string, purpose: Purpose, language: Language, code: string) {
  requireMailer();
  const content = verificationTemplate(purpose, language, code);
  if (env.EMAIL_PROVIDER === 'gmail') {
    const config = gmailConfig();
    if (!config) throw unavailable();
    // Never retry through another provider. A timeout can occur after Google accepted the code.
    try {
      await sendGmail(config, to, content);
    } catch {
      throw unavailable();
    }
    return;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Shoppea <' + env.RESEND_FROM + '>', to: [to], ...content,
    }),
  }).catch(() => { throw unavailable(); });
  if (!response.ok) {
    console.warn('Resend delivery failed', response.status);
    throw unavailable();
  }
}
