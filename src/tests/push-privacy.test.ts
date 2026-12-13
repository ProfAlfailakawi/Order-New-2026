import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { adminPushText, diwaniyaPushText, pushCategory } from '../lib/pushPrivacy';

// Sensitive inputs a call site could carry: member / squad / loser names, typed message, amount, order and invoice ids, phone, email.
const SENSITIVE = ['فهد المطيري', 'ديوانية الشمال', 'Khaled Loser', 'اجتماع الليلة عند العيدان', '12.500', '12,5', 'ORD-1700000000200-AAAA', 'INV-1700000000300-BBBB', '99001133', 'user@example.com', 'د.ك', 'KWD'];
const ADMIN_TYPES = ['payment_paid', 'invoice_paid', 'qatia_completed', 'payment_failed', 'invoice_payment_failed', 'smart_alert', '', undefined, 'غير معروف'];
const DIWANIYA_TYPES = ['join_request', 'presence_in', 'wobble_alert', 'qatya_request', 'roulette_result', 'unknown', '', undefined];

function expectClean(text: { title: string; body: string }) {
  const all = `${text.title} ${text.body}`;
  for (const s of SENSITIVE) expect(all).not.toContain(s);
  expect(all).not.toMatch(/\d/); // words only: no digits at all (no amount, id, phone, score)
  expect(all).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/);
  expect(text.title.length).toBeGreaterThan(0);
  expect(text.body.length).toBeGreaterThan(0);
}

describe('push privacy: owner payment alerts', () => {
  it('every alertType maps to fixed words, whatever the caller knows', () => {
    for (const t of ADMIN_TYPES) expectClean(adminPushText(t));
  });
  it('success and failure stay distinguishable and the text ignores any input', () => {
    expect(adminPushText('payment_paid').title).toContain('دفعة');
    expect(adminPushText('payment_failed').title).toContain('تعذّرت');
    expect(adminPushText('invoice_payment_failed')).toEqual(adminPushText('payment_failed'));
    expect(adminPushText('payment_paid')).not.toEqual(adminPushText('payment_failed'));
  });
});

describe('push privacy: Diwaniya alerts', () => {
  it('every type maps to fixed words in Arabic and English', () => {
    for (const t of DIWANIYA_TYPES) {
      expectClean(diwaniyaPushText(t));
      expectClean(diwaniyaPushText(t, true));
    }
  });
  it('unknown types fall back to the generic update line', () => {
    expect(diwaniyaPushText('whatever').title).toBe('لديك تحديث جديد في الديوانية');
    expect(diwaniyaPushText(undefined, true).title).toBe('You have a new update in the diwaniya');
  });
});

describe('push privacy: server choke points', () => {
  const src = readFileSync(new URL('../../server.ts', import.meta.url), 'utf8');
  const fnBody = (name: string) => {
    const start = src.indexOf(`async function ${name}(`);
    expect(start).toBeGreaterThan(-1);
    const next = src.indexOf('\nasync function ', start + 10);
    return src.slice(start, next === -1 ? undefined : next);
  };

  it('sendAdminPushDirectOnce never copies the caller title/body into the push', () => {
    const body = fnBody('sendAdminPushDirectOnce');
    expect(body).not.toMatch(/input\.title/);
    expect(body).not.toMatch(/input\.body/);
    expect(body).toContain('adminPushText(input.alertType)');
    // ids, tag, dedupe and delivery data are still computed from the original input
    for (const keep of ['eventId: String(input.eventId', 'notificationTag,', 'alertType: String(input.alertType', 'orderId: String(input.orderId', 'invoiceId: String(input.invoiceId', 'click_action', 'payment-final-state-']) {
      expect(body).toContain(keep);
    }
  });

  it('sendDiwaniyaExternalPush sends only the type-based text to APNs, FCM notification and FCM data', () => {
    const body = fnBody('sendDiwaniyaExternalPush');
    expect(body).not.toMatch(/input\.title/);
    expect(body).not.toMatch(/input\.body/);
    expect(body).toContain('diwaniyaPushText(input.type)');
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

  it('no call site builds a title or body from a name, amount or typed message', () => {
    const sendCalls = src.match(/(?:sendAdminPushDirectOnce|sendDiwaniyaExternalPush)\(\{[\s\S]*?\}\);/g) || [];
    expect(sendCalls.length).toBe(7);
    for (const call of sendCalls) {
      expect(call).not.toMatch(/\btitle:/);
      expect(call).not.toMatch(/\bbody:/);
      expect(call).not.toMatch(/loserName|cleanName|squad\??\.name|squadName|\.total|toFixed|message\b/);
    }
    const pushes = src.match(/directPushes\.push\(\{[\s\S]*?\}\);/g) || [];
    expect(pushes.length).toBe(5);
    for (const p of pushes) {
      expect(p).toMatch(/\.\.\.adminPushText\(/);
      expect(p).not.toMatch(/\btitle:|\bbody:|toFixed|\.total/);
    }
  });
});
