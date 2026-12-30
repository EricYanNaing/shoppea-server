import { expect, it } from 'vitest';
import { verificationTemplate } from '../src/modules/verification/verification.template.js';

for (const [language, signature, expiry] of [
  ['en', 'The Shoppea Team', '5 minutes'],
  ['my', 'Shoppea အဖွဲ့', '၅ မိနစ်'],
  ['th', 'ทีมงาน Shoppea', '5 นาที'],
] as const) {
  it('renders distinct, copyable verification messages in ' + language, () => {
    const subjects = new Set<string>();
    const instructions = new Set<string>();
    for (const purpose of ['register', 'reset', 'change'] as const) {
      const { subject, text, html } = verificationTemplate(purpose, language, '012345');
      subjects.add(subject);
      instructions.add(text.split('\n\n')[1]!);
      expect(html).toContain('lang="' + language + '"');
      for (const body of [text, html]) {
        expect(body.match(/012345/g)).toHaveLength(1);
        expect(body).toContain(expiry);
        expect(body).toContain(signature);
        expect(body).not.toMatch(/https?:|<img|<a /);
      }
    }
    expect(subjects.size).toBe(3);
    expect(instructions.size).toBe(3);
  });
}
