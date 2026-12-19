import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { adminPushText, diwaniyaPushText, pushCategory, firstName, cleanPushText } from '../lib/pushPrivacy';

// Things that must never reach a lock screen: phones, addresses, emails, links, typed free text.
const FORBIDDEN = ['99001133', '66554433', 'user@example.com', 'https://evil.example', 'شارع الخليج قطعة ٥', 'اجتماع الليلة عند العيدان'];
const ADMIN_TYPES = ['payment_paid', 'invoice_paid', 'qatia_completed', 'payment_failed', 'invoice_payment_failed', 'smart_alert', '', undefined, 'غير معروف'];
const DIWANIYA_TYPES = ['join_request', 'presence_in', 'wobble_alert', 'qatya_request', 'roulette_result', 'unknown', '', undefined];

function expectShort(text: { title: string; body: string }) {
  expect(text.title.length).toBeGreaterThan(0);
  expect(text.body.length).toBeGreaterThan(0);
  expect(Array.from(text.title).length).toBeLessThanOrEqual(60);
  expect(Array.from(text.body).length).toBeLessThanOrEqual(140);
}

describe('push text: owner payment alerts', () => {
  it('without detail every alertType keeps the old generic words', () => {
    for (const t of ADMIN_TYPES) expectShort(adminPushText(t));
    expect(adminPushText('payment_paid')).toEqual({ title: '✅ وصلت دفعة جديدة', body: 'افتح اللوحة.' });
    expect(adminPushText('payment_failed').title).toContain('تعذّرت');
    expect(adminPushText('smart_alert')).toEqual({ title: 'تحديث جديد', body: 'افتح اللوحة.' });
  });
  it('payment_paid / invoice_paid match the Admin app wording exactly', () => {
    expect(adminPushText('payment_paid', { id: 'ORD-1700000000200-AAAA', amount: 12.5 })).toEqual({
      title: '✅ تم دفع طلب',
      body: 'تم دفع الطلب ORD-1700000000200-AAAA — القيمة 12.500 د.ك',
    });
    expect(adminPushText('invoice_paid', { id: 'INV-1700000000300-BBBB', amount: '7' })).toEqual({
      title: '✅ تم دفع فاتورة',
      body: 'تم دفع الفاتورة INV-1700000000300-BBBB — القيمة 7.000 د.ك',
    });
    // no amount: Admin sends the line without the amount too
    expect(adminPushText('payment_paid', { id: 'ORD-1' }).body).toBe('تم دفع الطلب ORD-1');
  });
  it('qatia and failures show id, amount and people', () => {
    expect(adminPushText('qatia_completed', { id: 'ORD-5', amount: 20, people: 4 })).toEqual({ title: '✅ اكتملت القطية', body: 'طلب ORD-5 · 20.000 د.ك · 4 أشخاص' });
    expect(adminPushText('payment_failed', { id: 'ORD-5', amount: 3.25 })).toEqual({ title: '❌ فشل الدفع', body: 'طلب ORD-5 · 3.250 د.ك' });
    expect(adminPushText('invoice_payment_failed', { id: 'INV-9', amount: 3 })).toEqual({ title: '❌ فشل الدفع', body: 'فاتورة INV-9 · 3.000 د.ك' });
  });
  it('a bad id or amount falls back to the generic words', () => {
    expect(adminPushText('payment_paid', { id: 'x y <script>', amount: 5 })).toEqual(adminPushText('payment_paid'));
    expect(adminPushText('payment_paid', { id: 'ORD-1', amount: 'abc' }).body).toBe('تم دفع الطلب ORD-1');
    expect(adminPushText('unknown_type', { id: 'ORD-1', amount: 5 })).toEqual({ title: 'تحديث جديد', body: 'افتح اللوحة.' });
  });
});

describe('push text: Diwaniya alerts', () => {
  it('without detail every type keeps the generic words', () => {
    for (const t of DIWANIYA_TYPES) {
      expectShort(diwaniyaPushText(t));
      expectShort(diwaniyaPushText(t, true));
    }
    expect(diwaniyaPushText('whatever').title).toBe('لديك تحديث جديد في الديوانية');
    expect(diwaniyaPushText(undefined, true).title).toBe('You have a new update in the diwaniya');
  });
  it('shows first names and the diwaniya name', () => {
    expect(diwaniyaPushText('join_request', false, { name: 'فهد المطيري', squad: 'ديوانية الشمال' })).toEqual({ title: '🚪 طلب انضمام', body: 'فهد · ديوانية الشمال' });
    expect(diwaniyaPushText('presence_in', false, { name: 'خالد العنزي', squad: 'ديوانية الشمال' })).toEqual({ title: '☕ خالد وصل', body: 'ديوانية الشمال' });
    expect(diwaniyaPushText('qatya_request', false, { squad: 'ديوانية الشمال', people: 5 })).toEqual({ title: '💸 قطية جاهزة', body: 'ديوانية الشمال · 5 أشخاص' });
    expect(diwaniyaPushText('roulette_result', false, { name: 'سالم الراشد', squad: 'ديوانية الشمال' })).toEqual({ title: '🎰 طاحت على سالم', body: 'ديوانية الشمال' });
  });
  it('never shows a phone, an email, a link or a full name, and stays within the limits', () => {
    const t = diwaniyaPushText('join_request', false, { name: '99001133 https://evil.example user@example.com', squad: 'ديوانية 66554433 الشمال' });
    expectShort(t);
    const all = `${t.title} ${t.body}`;
    for (const s of FORBIDDEN) expect(all).not.toContain(s);
    expect(firstName('  فهد   المطيري ')).toBe('فهد');
    expect(cleanPushText('اتصل 99001133 الآن https://evil.example')).not.toMatch(/9900|evil/);
    const long = diwaniyaPushText('presence_in', false, { name: 'ا'.repeat(200), squad: 'د'.repeat(200) });
    expectShort(long);
  });
  it('falls back to the generic words when the name is missing', () => {
    expect(diwaniyaPushText('join_request', false, { squad: 'ديوانية' })).toEqual(diwaniyaPushText('join_request'));
    expect(diwaniyaPushText('presence_in', false, { name: ' ' })).toEqual(diwaniyaPushText('presence_in'));
  });
  it('wobble_alert stays generic (the external call never goes out)', () => {
    expect(diwaniyaPushText('wobble_alert', false, { name: 'فهد', squad: 'x' })).toEqual(diwaniyaPushText('wobble_alert'));
  });
});

describe('push text: server choke points', () => {
  const src = readFileSync(new URL('../../server.ts', import.meta.url), 'utf8');
  const fnBody = (name: string) => {
    const start = src.indexOf(`async function ${name}(`);
    expect(start).toBeGreaterThan(-1);
    const next = src.indexOf('\nasync function ', start + 10);
    return src.slice(start, next === -1 ? undefined : next);
  };

  it('sendAdminPushDirectOnce never copies the caller title/body into the push, only the detail fields', () => {
    const body = fnBody('sendAdminPushDirectOnce');
    expect(body).not.toMatch(/input\.title/);
    expect(body).not.toMatch(/input\.body/);
    expect(body).toContain('adminPushText(input.alertType, input.detail)');
    // ids, tag, dedupe and delivery data are still computed from the original input
    for (const keep of ['eventId: String(input.eventId', 'notificationTag,', 'alertType: String(input.alertType', 'orderId: String(input.orderId', 'invoiceId: String(input.invoiceId', 'click_action', 'payment-final-state-']) {
      expect(body).toContain(keep);
    }
  });

  it('sendDiwaniyaExternalPush sends only the type-based text to APNs, FCM notification and FCM data', () => {
    const body = fnBody('sendDiwaniyaExternalPush');
    expect(body).not.toMatch(/input\.title/);
    expect(body).not.toMatch(/input\.body/);
    expect(body).toContain('diwaniyaPushText(input.type, false, input.detail)');
    expect(body).toContain('sendApnsToToken(deviceToken, safeText.title, safeText.body, nativeData)');
    expect(body).toContain('title: safeText.title');
    expect(body).toContain('body: safeText.body');
    // routes, ids and thread-id inputs unchanged
    expect(body).toContain('const pushEventId = `diwaniya-${input.type}-${input.orderId || input.squadId || Date.now()}`');
    for (const keep of ['url: normalizePushUrl(input.url)', 'orderId: String(input.orderId', 'squadId: String(input.squadId', 'notificationTag: pushEventId']) {
      expect(body).toContain(keep);
    }
  });

  it('APNs payload keeps category, thread-id and the data keys old apps read', () => {
    const body = fnBody('sendApnsToToken');
    expect(body).toContain('aps: { alert: { title, body }, sound: "default", category: pushCategory(data.type), "thread-id": String(data.type || "diwaniya") }');
    expect(body).toContain('...data');
  });

  it('the category (the buttons on the iPhone and the watch) follows the type only, ORDER_ALERT by default', () => {
    expect(pushCategory('join_request')).toBe('ORDER_JOIN');
    expect(pushCategory('qatya_request')).toBe('ORDER_TRACK');
    expect(pushCategory('roulette_result')).toBe('ORDER_TRACK');
    for (const t of ['presence_in', 'wobble_alert', 'unknown', '', undefined, null, 42]) expect(pushCategory(t)).toBe('ORDER_ALERT');
    // The app registers exactly these ids (apple/watch/Shared/OrderAlerts.swift).
    const table = readFileSync(new URL('../../apple/watch/Shared/OrderAlerts.swift', import.meta.url), 'utf8');
    for (const id of ['ORDER_ALERT', 'ORDER_TRACK', 'ORDER_DONE', 'ORDER_JOIN']) expect(table).toContain(`"${id}"`);
  });

  it('no call site builds a title or body itself: the text comes from pushPrivacy via detail', () => {
    const sendCalls = src.match(/(?:sendAdminPushDirectOnce|sendDiwaniyaExternalPush)\(\{[\s\S]*?\}\);/g) || [];
    expect(sendCalls.length).toBe(7);
    for (const call of sendCalls) {
      expect(call).not.toMatch(/\btitle:/);
      expect(call).not.toMatch(/\bbody:/);
      expect(call).toMatch(/detail:|type: "wobble_alert"/);
      expect(call).not.toMatch(/toFixed|\bmessage\b|address|phone:/);
    }
    const pushes = src.match(/directPushes\.push\(\{[\s\S]*?\}\);/g) || [];
    expect(pushes.length).toBe(5);
    for (const p of pushes) {
      expect(p).toMatch(/\.\.\.adminPushText\(/);
      expect(p).toMatch(/detail: \{/);
      expect(p).not.toMatch(/\btitle:|\bbody:|toFixed/);
    }
  });
});
