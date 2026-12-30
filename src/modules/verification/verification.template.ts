import type { Language, Purpose } from './verification.types.js';

type Copy = {
  greeting: string;
  expiry: string;
  safety: string;
  signature: string;
} & Record<Purpose, { subject: string; instruction: string }>;

const messages: Record<Language, Copy> = {
  en: {
    greeting: 'Hello,',
    register: {
      subject: 'Your Shoppea verification code',
      instruction: 'Welcome to Shoppea! Enter this code on the sign-up page to verify your email and finish creating your account.',
    },
    reset: {
      subject: 'Your Shoppea password reset code',
      instruction: 'We received a request to reset your Shoppea password. Enter this code in Shoppea to choose a new password.',
    },
    change: {
      subject: 'Confirm your new email address for Shoppea',
      instruction: 'Enter this code in your Shoppea profile to confirm this address as your new sign-in email.',
    },
    expiry: 'This code expires in 5 minutes.',
    safety: 'Keep this code private. Shoppea will never ask you to share it. If you didn’t request it, you can ignore this email.',
    signature: 'The Shoppea Team',
  },
  my: {
    greeting: 'မင်္ဂလာပါ၊',
    register: {
      subject: 'Shoppea အကောင့်ဖွင့်ရန် အတည်ပြုကုဒ်',
      instruction: 'Shoppea ကနေ ကြိုဆိုပါတယ်။ အကောင့်ဖွင့်တဲ့ စာမျက်နှာမှာ ဒီကုဒ်ကို ထည့်ပြီး အီးမေးလ်ကို အတည်ပြုပေးပါ။',
    },
    reset: {
      subject: 'Shoppea စကားဝှက် ပြန်သတ်မှတ်ရန် ကုဒ်',
      instruction: 'စကားဝှက် ပြန်သတ်မှတ်ဖို့ တောင်းဆိုထားပါတယ်။ စကားဝှက်အသစ် သတ်မှတ်ဖို့ ဒီကုဒ်ကို Shoppea မှာ ထည့်ပေးပါ။',
    },
    change: {
      subject: 'Shoppea အီးမေးလ်အသစ်အတွက် အတည်ပြုကုဒ်',
      instruction: 'ဒီအီးမေးလ်နဲ့ အကောင့်ဝင်နိုင်ဖို့ Shoppea ရဲ့ ကိုယ်ရေးအချက်အလက် စာမျက်နှာမှာ ဒီကုဒ်ကို ထည့်ပေးပါ။',
    },
    expiry: 'ဒီကုဒ်ကို ၅ မိနစ်အတွင်း သုံးပါ။',
    safety: 'ကုဒ်ကို ဘယ်သူ့ကိုမှ မပြောပြပါနဲ့။ Shoppea ကလည်း ဒီကုဒ်ကို မတောင်းပါဘူး။ ကိုယ်တိုင်တောင်းထားတာ မဟုတ်ရင် ဒီစာကို လျစ်လျူရှုနိုင်ပါတယ်။',
    signature: 'Shoppea အဖွဲ့',
  },
  th: {
    greeting: 'สวัสดีค่ะ',
    register: {
      subject: 'รหัสยืนยันอีเมลสำหรับสมัครสมาชิก Shoppea',
      instruction: 'ยินดีต้อนรับสู่ Shoppea กรุณากรอกรหัสนี้ในหน้าสมัครสมาชิกเพื่อยืนยันอีเมลและสมัครสมาชิกให้เสร็จสิ้น',
    },
    reset: {
      subject: 'รหัสสำหรับตั้งรหัสผ่าน Shoppea ใหม่',
      instruction: 'เราได้รับคำขอตั้งรหัสผ่านใหม่สำหรับบัญชี Shoppea ของคุณ กรุณากรอกรหัสนี้ใน Shoppea เพื่อตั้งรหัสผ่านใหม่',
    },
    change: {
      subject: 'ยืนยันอีเมลใหม่สำหรับบัญชี Shoppea',
      instruction: 'กรุณากรอกรหัสนี้ในหน้าโปรไฟล์ของคุณที่ Shoppea เพื่อยืนยันการใช้อีเมลนี้ในการเข้าสู่ระบบครั้งต่อไป',
    },
    expiry: 'รหัสนี้จะหมดอายุใน 5 นาที',
    safety: 'อย่าแชร์รหัสนี้กับใคร ทีมงาน Shoppea จะไม่ขอรหัสนี้จากคุณ หากคุณไม่ได้ขอรหัสนี้ คุณสามารถข้ามอีเมลฉบับนี้ได้เลย',
    signature: 'ทีมงาน Shoppea',
  },
};

export function verificationTemplate(purpose: Purpose, language: Language, code: string) {
  const { greeting, expiry, safety, signature, [purpose]: { subject, instruction } } = messages[language];
  // Keep the six digits together for copying and mobile one-time-code detection.
  return {
    subject,
    text: [greeting, instruction, code, expiry, safety, signature].join('\n\n'),
    html: `<div lang="${language}" style="max-width:480px;margin:0 auto;padding:24px 16px;font:16px/1.7 Arial,sans-serif;color:#201e1a">
      <div style="padding-bottom:16px;border-bottom:1px solid #e6e1da;font-weight:bold;letter-spacing:3px">SHOPPEA</div>
      <p>${greeting}</p>
      <p>${instruction}</p>
      <div style="padding:18px 8px;background:#f5f2ed;text-align:center">
        <div dir="ltr" style="font:bold 30px/1.4 monospace;letter-spacing:5px;white-space:nowrap">${code}</div>
        <div style="font-size:14px;margin-top:6px">${expiry}</div>
      </div>
      <p style="font-size:14px;color:#59544e">${safety}</p>
      <p style="font-weight:bold">${signature}</p>
    </div>`,
  };
}

