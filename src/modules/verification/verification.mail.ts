import { env } from '../../config/env.js';
import { AppError } from '../../utils/app-error.js';
import type { Language, Purpose } from './verification.types.js';

const messages = {
  en: {
    register: 'Verify your email to join Shoppea',
    reset: 'Reset your Shoppea password',
    change: 'Confirm your new Shoppea email',
    notice: 'Enter this code in Shoppea within 5 minutes. Never share it with anyone. If you did not request it, ignore this email.',
  },
  my: {
    register: 'Shoppea အကောင့်ဖွင့်ရန် အီးမေးလ် အတည်ပြုပါ',
    reset: 'Shoppea စကားဝှက် အသစ်သတ်မှတ်ရန်',
    change: 'Shoppea အီးမေးလ်အသစ်ကို အတည်ပြုပါ',
    notice: 'ဒီကုဒ်ကို ၅ မိနစ်အတွင်း Shoppea မှာ ထည့်ပါ။ ဘယ်သူ့ကိုမှ မပြောပြပါနဲ့။ ကိုယ်တိုင်တောင်းထားတာ မဟုတ်ရင် ဒီစာကို လျစ်လျူရှုနိုင်ပါတယ်။',
  },
  th: {
    register: 'ยืนยันอีเมลเพื่อสมัครสมาชิก Shoppea',
    reset: 'ตั้งรหัสผ่าน Shoppea ใหม่',
    change: 'ยืนยันอีเมลใหม่ของคุณใน Shoppea',
    notice: 'กรอกรหัสนี้ใน Shoppea ภายใน 5 นาที อย่าให้รหัสนี้กับผู้อื่น หากคุณไม่ได้ขอรหัส โปรดข้ามอีเมลนี้ไป',
  },
};

const unavailable = () => new AppError(503, 'EMAIL_UNAVAILABLE', 'Email delivery unavailable');
export function requireMailer() {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM || !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(env.RESEND_FROM)) throw unavailable();
}

export async function sendCode(to: string, purpose: Purpose, language: Language, code: string) {
  requireMailer();
  const copy = messages[language];
  const subject = copy[purpose];
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Shoppea <' + env.RESEND_FROM + '>', to: [to], subject,
      text: [subject, code, copy.notice].join('\n\n'),
      html: `<div lang="${language}" style="max-width:460px;margin:auto;padding:24px;font:16px/1.7 Arial,sans-serif;color:#201e1a">
        <strong style="letter-spacing:3px">SHOPPEA</strong><h2>${subject}</h2>
        <p style="background:#f5f2ed;padding:14px;text-align:center;font:bold 30px monospace;letter-spacing:5px">${code}</p>
        <p>${copy.notice}</p></div>`,
    }),
  }).catch(() => { throw unavailable(); });
  if (!response.ok) {
    console.warn('Resend delivery failed', response.status);
    throw unavailable();
  }
}
