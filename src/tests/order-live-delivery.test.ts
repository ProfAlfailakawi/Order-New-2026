import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { orderLiveState, orderReference } from '../native/orderStatus';
import { slimOrder } from '../native/orderNativeRoutes';
import { orderStatusText } from '../native/orderStatus';
import {
  LIVE_ACTIVITY_MAX_MS,
  LIVE_HEARTBEAT_AFTER_MS,
  LIVE_STALE_AFTER_MS,
  REMOTE_START_WINDOW_MS,
  decideLivePush,
  liveActivityAps,
  liveRelevance,
  orderLiveReading,
  planOrderLivePush,
  remoteStartCandidates,
} from '../lib/orderLivePush';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const clean = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-8);
const plan = (status: string, language = 'ar') => planOrderLivePush({ id: 'o1', status }, language, 0)!;

describe('order Live Activity: when and how a push is sent', () => {
  const sent = (status: string, ago: number, born = ago) => ({
    lastPushHash: 'h', lastPushAt: iso(ago), createdAt: iso(born), lastStage: plan(status).state.stage, lastKind: plan(status).state.kind,
  });

  it('an unchanged card is repeated at priority 5 before it goes stale', () => {
    const p = plan('قيد التجهيز');
    expect(decideLivePush(sent('قيد التجهيز', 60_000), p, 'h', NOW)).toBeNull();
    expect(decideLivePush(sent('قيد التجهيز', LIVE_HEARTBEAT_AFTER_MS), p, 'h', NOW)).toEqual({ priority: 5, heartbeat: true });
    // Booked 10–15 minutes apart, so the worst gap stays inside the stale date.
    expect(LIVE_HEARTBEAT_AFTER_MS + 15 * 60_000).toBeLessThan(LIVE_STALE_AFTER_MS);
  });

  it('two hours without a change never reaches the stale date', () => {
    let lastPush = NOW;
    const born = new Date(NOW).toISOString();
    // The heartbeat task books itself 10–15 minutes ahead (server.ts scheduleOrderLiveHeartbeat).
    for (let t = NOW; t <= NOW + 2 * 60 * 60_000; t += 15 * 60_000) {
      const record = { lastPushHash: 'h', lastPushAt: new Date(lastPush).toISOString(), createdAt: born };
      if (decideLivePush(record, plan('قيد التجهيز'), 'h', t)) lastPush = t;
      expect(t - lastPush).toBeLessThan(LIVE_STALE_AFTER_MS);
    }
  });

  it('stops repeating once ActivityKit has ended the card', () => {
    expect(decideLivePush(sent('قيد التجهيز', LIVE_HEARTBEAT_AFTER_MS, LIVE_ACTIVITY_MAX_MS + 1), plan('قيد التجهيز'), 'h', NOW)).toBeNull();
  });

  it('priority 10 and an alert only when the order leaves and when it arrives', () => {
    const onWay = decideLivePush(sent('قيد التجهيز', 0), plan('جاري التوصيل'), 'new', NOW)!;
    expect(onWay).toMatchObject({ priority: 10, alert: { title: 'طلبك خرج للتوصيل' } });
    expect(decideLivePush(sent('جاري التوصيل', 0), plan('تم التوصيل', 'en'), 'new', NOW)).toMatchObject({ priority: 10, alert: { title: 'Your order arrived' } });
    expect(decideLivePush(sent('قيد الانتظار', 0), plan('قيد التجهيز'), 'new', NOW)!.alert).toBeUndefined();
    // Only «others» changed: quiet.
    expect(decideLivePush(sent('قيد التجهيز', 0), planOrderLivePush({ id: 'o1', status: 'قيد التجهيز' }, 'ar', 1)!, 'new', NOW)).toEqual({ priority: 5, heartbeat: false });
    // A record from before this change has no stage: no alert for what the person already saw.
    expect(decideLivePush({}, plan('جاري التوصيل'), 'new', NOW)!.alert).toBeUndefined();
  });

  it('builds the aps dictionary Apple documents for start, update and end', () => {
    const state = plan('جاري التوصيل').state;
    const update = liveActivityAps('update', state, { now: NOW });
    expect(update).toMatchObject({ event: 'update', 'stale-date': NOW / 1000 + 45 * 60, 'relevance-score': 100 });
    expect(update).not.toHaveProperty('alert');
    const start = liveActivityAps('start', state, { now: NOW, identity: { ref: 'ORD-1', orderId: 'o1' }, pushToken: true, alert: { title: 't', body: 'b' } });
    expect(start).toMatchObject({ 'attributes-type': 'OrderLiveAttributes', attributes: { identity: { ref: 'ORD-1', orderId: 'o1' } }, 'input-push-token': 1, alert: { sound: 'default' } });
    expect(liveActivityAps('start', state, { identity: { ref: 'r', orderId: 'o' } })).not.toHaveProperty('input-push-token');
    expect(liveActivityAps('end', plan('تم التوصيل').state, { now: NOW })).toMatchObject({ 'dismissal-date': NOW / 1000 + 15 * 60 });
    expect(liveActivityAps('end', plan('ملغي').state, { now: NOW })).toMatchObject({ 'dismissal-date': NOW / 1000 });
    expect(liveRelevance({ stage: 'preparing' })).toBeGreaterThan(liveRelevance({ stage: 'payment' }));
  });
});

describe('order Live Activity: remote start comes from the stored orders only', () => {
  const paid = (extra: object = {}) => ({ id: 'a', status: 'تم الدفع بنجاح', paymentStatus: 'paid', paymentUpdatedAt: iso(60_000), ...extra });

  it('takes a just-paid order or invoice, once', () => {
    expect(remoteStartCandidates([paid()], [], NOW).map((o) => o.id)).toEqual(['a']);
    expect(remoteStartCandidates([paid()], [paid({ status: 'قيد التجهيز' })], NOW)).toHaveLength(1);
  });

  it('ignores unpaid, delivered, cancelled, deleted and old orders', () => {
    for (const order of [
      { id: 'a', status: 'بانتظار الدفع', createdAt: iso(0) },
      { id: 'a', status: 'قيد تجميع القطية', paymentStatus: 'split', createdAt: iso(0) },
      paid({ status: 'تم التوصيل' }),
      paid({ status: 'ملغي', paymentStatus: 'failed' }),
      paid({ isDeleted: true }),
      paid({ paymentUpdatedAt: iso(REMOTE_START_WINDOW_MS + 1) }),
      // An admin edit today does not make last week's payment new.
      paid({ paymentUpdatedAt: undefined, createdAt: iso(7 * 24 * 60 * 60_000), updatedAt: iso(0) }),
    ]) expect(remoteStartCandidates([order], [], NOW), JSON.stringify(order)).toEqual([]);
  });

  it('is wired outside the payment code, and the payment code does not know it exists', () => {
    const server = fs.readFileSync('server.ts', 'utf8');
    const callers = server.split('\n').filter((line) => /dispatchOrderLiveStarts\(|runOrderLiveDispatch\(\)/.test(line));
    expect(callers.every((line) => /function |starting = dispatchOrderLiveStarts\(orders|await runOrderLiveDispatch\(\)/.test(line))).toBe(true);
  });
});

describe('order Live Activity: the Android reading', () => {
  const orders = [
    { id: 'a', status: 'قيد التجهيز', customerPhone: '51234567', createdAt: new Date().toISOString(), customerName: 'سارة', total: 9.75 },
    { id: 'b', status: 'تم التوصيل', customerPhone: '51234567', createdAt: new Date().toISOString() },
    { id: 'c', status: 'جاري التوصيل', customerPhone: '69999999', createdAt: new Date().toISOString() },
  ];
  it('returns only this phone\'s card, with no name or amount, and the followed order\'s last word', () => {
    const reading = orderLiveReading(orders, [], '51234567', 'ar', 'b', clean, orderReference);
    expect(reading.focus!.orderId).toBe('a');
    expect(reading.ended).toMatchObject({ orderId: 'b', state: { kind: 'delivered' } });
    expect(JSON.stringify(reading)).not.toMatch(/سارة|9\.75|5123/);
    expect(orderLiveReading(orders, [], '60000000', 'ar', 'c', clean, orderReference)).toEqual({ focus: null, ended: null });
  });
});

// MARK: - Contract between the server and the app

// This file produces apple/NativeTests/Fixtures/order-live-contract.json and the Swift test decodes it. A field changed
// on one side only breaks one of the two. Regenerate with UPDATE_CONTRACT=1 npx vitest run src/tests/order-live-delivery.test.ts
describe('order Live Activity: contract with Swift', () => {
  const samples: Array<[string, any]> = [
    ['waiting', { status: 'بانتظار الدفع' }],
    ['qatya', { status: 'قيد تجميع القطية', splitPayments: [{ status: 'paid' }, { status: 'pending' }, { status: 'paid' }] }],
    ['paid', { status: 'تم الدفع بنجاح' }],
    ['preparing', { status: 'قيد التجهيز' }],
    ['onTheWay', { status: 'جاري التوصيل' }],
    ['ready', { status: 'جاهز للتوصيل' }],
    ['delivered', { status: 'تم التوصيل' }],
    ['cancelled', { status: 'ملغي' }],
    ['failed', { status: 'فشل في عملية الدفع' }],
    // Phase 7 moments (kept after the originals: the aps cases below index into the list above).
    ['qatyaNear', { status: 'قيد تجميع القطية', createdAt: iso(80 * 60_000), splitPayments: [{ status: 'paid', phone: '+965 1234 5678' }, { status: 'pending', phone: '99999999' }] }],
    ['qatyaFar', { status: 'قيد تجميع القطية', createdAt: iso(10 * 60_000), splitPayments: [{ status: 'pending', phone: '12345678' }] }],
    ['qatyaOver', { status: 'قيد تجميع القطية', createdAt: iso(100 * 60_000) }],
    ['lotteryWaiting', { status: 'قيد تجميع القطية', splitType: 'roulette', splitParticipants: [{}, {}, {}] }],
    ['lotteryReady', { status: 'قيد تجميع القطية', splitType: 'roulette', splitParticipants: [{}, {}, {}, {}], rouletteLoser: 'x' }],
    ['appointmentToday', { status: 'تم الدفع بنجاح', deliveryDate: '2026-12-11', deliveryTime: '19:30' }],
    ['appointmentTomorrow', { status: 'قيد التجهيز', deliveryDate: '2026-12-12', deliveryTime: '10:00' }],
    ['appointmentLater', { status: 'قيد التجهيز', deliveryDate: '2026-12-20', deliveryTime: '10:00' }],
  ];
  const viewer = (phone: string) => clean(phone) === '12345678';

  it('matches the committed fixture', () => {
    const cases = samples.flatMap(([name, raw]) => ['ar', 'en'].map((language) => {
      const order = { id: `id-${name}`, createdAt: '2026-12-11T09:00:00Z', ...raw };
      return {
        name: `${name}-${language}`,
        language,
        order: slimOrder(order, orderStatusText, viewer),
        state: orderLiveState(order, 1, language === 'en', { now: NOW, viewer }),
      };
    }));
    const state = { ...cases[2].state, contact: '+96550000000' };
    const contract = {
      // The moment the states were built at: the Swift test builds its own with the same clock.
      now: Math.floor(NOW / 1000),
      cases,
      aps: {
        start: liveActivityAps('start', state, { now: NOW, identity: { ref: 'ORD-1042', orderId: 'id-paid' }, pushToken: true, alert: { title: 't', body: 'b' } }),
        update: liveActivityAps('update', cases[8].state, { now: NOW }),
        end: liveActivityAps('end', cases[12].state, { now: NOW }),
      },
    };
    const file = 'apple/NativeTests/Tests/NativeCoreTests/order-live-contract.json';
    const text = JSON.stringify(contract, null, 2) + '\n';
    if (process.env.UPDATE_CONTRACT) fs.writeFileSync(file, text);
    expect(fs.readFileSync(file, 'utf8')).toBe(text);
  });
});
