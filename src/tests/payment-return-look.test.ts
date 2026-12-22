/*
 * شكل صفحة العودة من بوابة الدفع: شكلٌ فقط، وسكربت العودة في server.ts يبقى كما هو.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAYMENT_RETURN_HEAD, PAYMENT_RETURN_SHELL, PAYMENT_RETURN_WAITING } from '../lib/paymentReturnLook';

const server = readFileSync(join(__dirname, '..', '..', 'server.ts'), 'utf8');

describe('payment return page look', () => {
  it('declares light as «only light» and follows the shop theme choice', () => {
    expect(PAYMENT_RETURN_HEAD).toContain('color-scheme:only light');
    expect(PAYMENT_RETURN_HEAD).toContain('alturath.theme');
    expect(PAYMENT_RETURN_HEAD).toContain(':root[data-theme="dark"]');
    expect(PAYMENT_RETURN_HEAD).toContain('prefers-reduced-motion:reduce');
    // الليل مكتوب مرتين (اختيار الزبون، ومظهر الجهاز): يجب أن يبقيا متطابقين.
    const night = [...PAYMENT_RETURN_HEAD.matchAll(/--bg:#0c1a13[\s\S]*?color-scheme:dark;/g)].map((m) => m[0].replace(/\s+/g, ''));
    expect(night).toHaveLength(2);
    expect(night[0]).toBe(night[1]);
  });

  it('waits on nothing external before sending the customer back', () => {
    expect(PAYMENT_RETURN_SHELL).not.toMatch(/https?:\/\/|<script[^>]+src=|<link/);
  });

  it('never claims a payment result while waiting', () => {
    expect(PAYMENT_RETURN_WAITING).not.toMatch(/نجاح|فشل/);
  });

  it('keeps the return script that tells the shop and leaves the page', () => {
    expect(server).toContain("type: 'payment_return'");
    expect(server).toContain("type: 'PAYMENT_COMPLETE'");
    expect(server).toMatch(/closePopupAndRedirect\(\);\s*<\/script>/);
    expect(server.match(/\$\{PAYMENT_RETURN_SHELL\}<script>/g)).toHaveLength(2);
  });
});
