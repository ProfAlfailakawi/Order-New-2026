import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  QATYA_NEAR_MS,
  QATYA_WINDOW_MS,
  appointmentDay,
  appointmentSeconds,
  orderLiveMoment,
  orderLiveState,
  orderStatusView,
  qatyaZone,
} from '../native/orderStatus';
import {
  QATYA_OVER_LINGER_S,
  QATYA_STALE_GRACE_S,
  decideLivePush,
  liveActivityAps,
  liveAlert,
  liveRelevance,
  mayStartRemoteCard,
  nextLiveWake,
  planOrderLivePush,
} from '../lib/orderLivePush';
import { slimOrder } from '../native/orderNativeRoutes';
import { orderStatusText } from '../native/orderStatus';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const qatya = (agoMs: number, extra: any = {}) => ({ id: 'q1', status: 'قيد تجميع القطية', createdAt: iso(agoMs), ...extra });
const hash = (value: unknown) => JSON.stringify(value);

describe('order Live Activity moments: the share countdown', () => {
  it('ends at the shorter of the server timeouts and carries no amount or name', () => {
    expect(QATYA_WINDOW_MS).toBe(90 * 60_000);
    const state = orderLiveState(qatya(10 * 60_000, { total: 12.5, name: 'سارة', splitPayments: [{ status: 'paid', name: 'فهد', amount: 3 }] }), 0, false, { now: NOW });
    expect(state.endsAt).toBe(Math.floor((NOW - 10 * 60_000 + QATYA_WINDOW_MS) / 1000));
    expect(state.zone).toBeUndefined();
    const text = JSON.stringify(state);
    for (const secret of ['سارة', 'فهد', '12.5', 'amount', 'name']) expect(text).not.toContain(secret);
  });

  it('is near in the last quarter hour and over once the time passed', () => {
    const end = Math.floor(NOW / 1000) + 900;
    expect(qatyaZone(end, NOW - 1000)).toBeUndefined();
    expect(qatyaZone(end, NOW)).toBe('near');
    expect(qatyaZone(end, NOW + 899_000)).toBe('near');
    expect(qatyaZone(end, NOW + 900_000)).toBe('over');
    expect(qatyaZone(undefined, NOW)).toBeUndefined();
    expect(QATYA_NEAR_MS).toBe(15 * 60_000);
  });

  it('knows whose share is whose, with no amount: only for the viewer', () => {
    const order = qatya(5 * 60_000, { splitPayments: [{ status: 'paid', phone: '+965 1111 2222' }, { status: 'pending', phone: '99998888' }] });
    const view = orderStatusView(order);
    expect(orderLiveMoment(order, view, (p) => p.replace(/\D/g, '').endsWith('99998888')).myShare).toBe('unpaid');
    expect(orderLiveMoment(order, view, (p) => p.replace(/\D/g, '').endsWith('11112222')).myShare).toBe('paid');
    expect(orderLiveMoment(order, view).myShare).toBeUndefined();
  });

  it('the delivered end push carries its own time for the one celebration, no other push does', () => {
    const t = Math.floor(NOW / 1000);
    const delivered = orderLiveState({ id: 'a', status: 'تم التوصيل' }, 0, false, { now: NOW });
    expect(delivered.kind).toBe('delivered');
    expect(delivered.finalAt).toBeUndefined();
    const end = liveActivityAps('end', delivered, { now: NOW });
    expect((end['content-state'] as any).finalAt).toBe(t);
    // The state object itself is not mutated, and an update or a cancelled end never carries it.
    expect(delivered.finalAt).toBeUndefined();
    expect((liveActivityAps('update', delivered, { now: NOW })['content-state'] as any).finalAt).toBeUndefined();
    const cancelled = orderLiveState({ id: 'b', status: 'ملغي' }, 0, false, { now: NOW });
    expect((liveActivityAps('end', cancelled, { now: NOW })['content-state'] as any).finalAt).toBeUndefined();
  });

  it('a card with a time goes stale seconds after it, never 45 minutes later and never in the past', () => {
    const state = orderLiveState(qatya(80 * 60_000), 0, false, { now: NOW });
    const t = Math.floor(NOW / 1000);
    const aps = liveActivityAps('update', state, { now: NOW });
    expect(aps['stale-date']).toBe(state.endsAt! + QATYA_STALE_GRACE_S);
    expect(aps['stale-date']).toBeLessThan(t + 45 * 60);
    // A time long past (or none) keeps the normal stale date.
    const old = orderLiveState(qatya(200 * 60_000), 0, false, { now: NOW });
    expect(liveActivityAps('update', old, { now: NOW })['stale-date']).toBe(t + 45 * 60);
    expect(liveActivityAps('update', orderLiveState({ id: 'a', status: 'قيد التجهيز' }, 0, false), { now: NOW })['stale-date']).toBe(t + 45 * 60);
  });

  it('rises above the kitchen in the last quarter hour, and says so once', () => {
    const near = orderLiveState(qatya(80 * 60_000), 0, false, { now: NOW });
    const far = orderLiveState(qatya(10 * 60_000), 0, false, { now: NOW });
    expect(liveRelevance(near)).toBe(95);
    expect(liveRelevance(far)).toBe(50);
    expect(liveRelevance({ stage: 'onTheWay' })).toBeGreaterThan(95);
    expect(liveAlert('qatya', false, 'near')).toEqual({ title: 'باقي ربع ساعة على القطّية', body: 'افتح لتتابع.' });
    expect(liveAlert('qatya', true, 'near')).toEqual({ title: 'Shares close in 15 minutes', body: 'Open to follow.' });
    expect(liveAlert('qatya', false)).toBeUndefined();

    const nearPlan = planOrderLivePush(qatya(80 * 60_000), 'ar', 0, { now: NOW })!;
    const farPlan = planOrderLivePush(qatya(10 * 60_000), 'ar', 0, { now: NOW })!;
    const record = { lastPushHash: 'h', lastPushAt: new Date(NOW).toISOString(), createdAt: iso(60_000), lastStage: 'qatya', lastKind: 'qatya' };
    // Entering the last quarter hour: priority 10 with the one alert.
    expect(decideLivePush(record, nearPlan, hash(nearPlan.state), NOW)).toMatchObject({ priority: 10, alert: { title: 'باقي ربع ساعة على القطّية' } });
    // Already told: no second sound, and the changes after it are silent priority 5.
    expect(decideLivePush({ ...record, lastZone: 'near' }, nearPlan, 'new', NOW)).toEqual({ priority: 5, heartbeat: false });
    // Someone whose own share is paid hears nothing: one sound only for who it concerns.
    const paidPlan = planOrderLivePush(qatya(80 * 60_000, { splitPayments: [{ status: 'paid', phone: '12345678' }] }), 'ar', 0, { now: NOW, viewer: (p) => p === '12345678' })!;
    expect(paidPlan.state.myShare).toBe('paid');
    expect(decideLivePush(record, paidPlan, 'new', NOW)!.alert).toBeUndefined();
    // The time passing ends the card (it must not sit on «time is up» for hours), with a short linger and no alert.
    const overPlan = planOrderLivePush(qatya(100 * 60_000), 'ar', 0, { now: NOW })!;
    expect(overPlan.state.zone).toBe('over');
    expect(overPlan.event).toBe('end');
    expect(decideLivePush({ ...record, lastZone: 'near' }, overPlan, 'new', NOW)!.alert).toBeUndefined();
    const endAps = liveActivityAps('end', overPlan.state, { now: NOW });
    expect(endAps['dismissal-date']).toBe(Math.floor(NOW / 1000) + QATYA_OVER_LINGER_S);
    expect(QATYA_OVER_LINGER_S).toBeLessThanOrEqual(15 * 60);
    // A card whose stage was never recorded (the person has just seen it in the app) gets no alert.
    expect(decideLivePush({ lastPushHash: 'h', lastPushAt: new Date(NOW).toISOString(), createdAt: iso(60_000) }, nearPlan, 'new', NOW)!.alert).toBeUndefined();
    expect(farPlan.state.zone).toBeUndefined();
  });
});

describe('order Live Activity moments: the wake chain', () => {
  const end = Math.floor(NOW / 1000) + 3600;
  it('books the next boundary only: fifteen minutes before, then a few seconds after', () => {
    // A second of padding so the run lands inside the last quarter hour, not on its edge.
    expect(nextLiveWake([end], NOW)).toBe(end * 1000 - QATYA_NEAR_MS + 1000);
    expect(nextLiveWake([end], end * 1000 - QATYA_NEAR_MS + 1000)).toBe(end * 1000 + 5000);
    expect(nextLiveWake([end], end * 1000 + 5000)).toBeUndefined();
  });
  it('takes the earliest of several and ignores cards with no time', () => {
    expect(nextLiveWake([undefined, end + 7200, end, NaN], NOW)).toBe(end * 1000 - QATYA_NEAR_MS + 1000);
    expect(nextLiveWake([], NOW)).toBeUndefined();
    expect(nextLiveWake([undefined], NOW)).toBeUndefined();
  });
});

describe('order Live Activity moments: one card per person', () => {
  it('does not start a second order\'s card while the first is up', () => {
    expect(mayStartRemoteCard([], 'a')).toBe(true);
    expect(mayStartRemoteCard([{ orderId: 'a', active: true }], 'a')).toBe(true);
    expect(mayStartRemoteCard([{ orderId: 'a', active: true }], 'b')).toBe(false);
    expect(mayStartRemoteCard([{ orderId: 'a', active: false }], 'b')).toBe(true);
  });
});

describe('order Live Activity moments: server rules read from the code', () => {
  const server = fs.readFileSync('server.ts', 'utf8');
  it('counts the share window from createdAt only, like the server expiry', () => {
    expect(orderLiveState({ id: 'q', status: 'قيد تجميع القطية', date: iso(5 * 60_000) }, 0, false, { now: NOW }).endsAt).toBeUndefined();
  });
  it('the one-card gate reads only active cards, and a deferred start sends no «payment received»', () => {
    expect(server).toMatch(/collection\("orderLiveActivities"\)\.where\("phoneHash", "==", [^\n]*\.where\("active", "==", true\)/);
    expect(server).toContain('orderLiveDeferred.delete(waitKey)');
    expect(server).toMatch(/\.\.\.\(deferred \? \{\} : \{ alert:/);
  });
});

describe('order Live Activity moments: the draw', () => {
  const draw = (extra: any = {}) => ({ id: 'r1', status: 'قيد تجميع القطية', splitType: 'roulette', createdAt: iso(60_000), ...extra });
  it('waits, then says the result is in; a count, never a name, and no countdown', () => {
    const waiting = orderLiveState(draw({ splitParticipants: [{ name: 'سارة' }, { name: 'فهد' }, { name: 'نورة' }] }), 0, false, { now: NOW });
    expect(waiting).toMatchObject({ lottery: 'waiting', joined: 3 });
    expect(waiting.endsAt).toBeUndefined();
    const ready = orderLiveState(draw({ splitParticipants: [{ name: 'سارة' }, {}], rouletteLoser: 'سارة' }), 0, false, { now: NOW });
    expect(ready).toMatchObject({ lottery: 'ready', joined: 2 });
    const text = JSON.stringify([waiting, ready]);
    for (const secret of ['سارة', 'فهد', 'نورة']) expect(text).not.toContain(secret);
  });
});

describe('order Live Activity moments: the delivery appointment', () => {
  it('reads the admin\'s date and time as Kuwait time, and needs both', () => {
    // 2026-12-11 19:30 in Kuwait is 16:30 UTC.
    expect(appointmentSeconds({ deliveryDate: '2026-12-11', deliveryTime: '19:30' })).toBe(Date.parse('2026-12-11T16:30:00Z') / 1000);
    expect(appointmentSeconds({ deliveryDate: '2026-02-30', deliveryTime: '19:30' })).toBeUndefined();
    expect(appointmentSeconds({ deliveryDate: '2027-02-29', deliveryTime: '19:30' })).toBeUndefined();
    expect(appointmentSeconds({ deliveryDate: '2028-02-29', deliveryTime: '19:30' })).toBe(Date.parse('2028-02-29T16:30:00Z') / 1000);
    expect(appointmentSeconds({ deliveryDate: '2026-13-01', deliveryTime: '19:30' })).toBeUndefined();
    expect(appointmentSeconds({ deliveryDate: '2026-12-11' })).toBeUndefined();
    expect(appointmentSeconds({ deliveryTime: '19:30' })).toBeUndefined();
    expect(appointmentSeconds({ deliveryDate: 'tomorrow', deliveryTime: '19:30' })).toBeUndefined();
    expect(appointmentSeconds({ deliveryDate: '2026-12-11', deliveryTime: '25:00' })).toBeUndefined();
  });
  it('is today or tomorrow in Kuwait, stays two hours past, and is silent after tomorrow', () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    expect(appointmentDay(at('2026-12-11T16:30:00Z'), NOW)).toBe('today');
    expect(appointmentDay(at('2026-12-12T07:00:00Z'), NOW)).toBe('tomorrow');
    expect(appointmentDay(at('2026-12-20T07:00:00Z'), NOW)).toBeUndefined();
    expect(appointmentDay(at('2026-12-11T10:30:00Z'), NOW)).toBe('today');
    expect(appointmentDay(at('2026-12-11T09:00:00Z'), NOW)).toBeUndefined();
    // 21:30 UTC is already the next day in Kuwait.
    expect(appointmentDay(at('2026-12-11T21:30:00Z'), Date.parse('2026-12-11T20:00:00Z'))).toBe('tomorrow');
    expect(appointmentDay(undefined, NOW)).toBeUndefined();
  });
  it('is only for an order that is paid, being prepared or on the way', () => {
    const base = { id: 'a', deliveryDate: '2026-12-11', deliveryTime: '19:30', createdAt: iso(60_000) };
    expect(orderLiveState({ ...base, status: 'تم الدفع بنجاح' }, 0, false, { now: NOW }).appointmentDay).toBe('today');
    expect(orderLiveState({ ...base, status: 'جاري التوصيل' }, 0, false, { now: NOW }).appointmentDay).toBe('today');
    for (const status of ['بانتظار الدفع', 'تم التوصيل', 'ملغي']) {
      expect(orderLiveState({ ...base, status }, 0, false, { now: NOW }).appointmentAt, status).toBeUndefined();
    }
  });
});

describe('order Live Activity moments: the track bridge and old cards', () => {
  it('slimOrder adds `live` only when there is something to follow', () => {
    expect(slimOrder({ id: 'a', status: 'تم الدفع بنجاح' }, orderStatusText)).not.toHaveProperty('live');
    const slim: any = slimOrder(qatya(10 * 60_000), orderStatusText);
    expect(slim.live.endsAt).toBeGreaterThan(0);
    expect(Object.keys(slim.live)).toEqual(['endsAt']);
  });
  it('a state built before this change decodes the same: no new key appears for an ordinary order', () => {
    const state = orderLiveState({ id: 'a', status: 'قيد التجهيز' }, 0, false, { now: NOW });
    for (const key of ['endsAt', 'zone', 'lottery', 'joined', 'myShare', 'appointmentAt', 'appointmentDay']) expect(state).not.toHaveProperty(key);
  });
});
