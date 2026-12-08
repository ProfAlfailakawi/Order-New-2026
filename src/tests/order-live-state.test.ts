import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import LZString from 'lz-string';
import { deriveOrderStatus, orderLiveState, orderStatusText, orderStatusView, safeSplits } from '../native/orderStatus';
import {
  MAX_LIVE_ACTIVITIES_PER_ORDER,
  activeOrderIdsByOwner,
  isUsableOrdersRead,
  liveActivityRegistrationFailure,
  otherActiveOrders,
  orderOwnerPhones,
  planOrderLivePush,
  readShardArrayStrict,
} from '../lib/orderLivePush';

const clean = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-8);

// Every order status string the codebase writes or compares (server.ts, OrderPage, SplitPayment, admin),
// with the kind the customer's own «طلباتي» screen derives and whether the Live Activity must end.
const STATUSES: Array<[status: string, kind: string, ends: boolean]> = [
  ['جديد', 'waiting', false],
  ['بانتظار الدفع', 'waiting', false],
  ['pending', 'waiting', false],
  ['قيد الانتظار', 'waiting', false],
  ['بانتظار التحضير', 'waiting', false],
  ['قيد التجهيز', 'waiting', false],
  ['مرفوض', 'waiting', false],
  ['قيد تجميع القطية', 'qatya', false],
  ['بانتظار اكتمال القطية', 'qatya', false],
  ['split', 'qatya', false],
  ['تم الدفع', 'paid', false],
  ['تم الدفع بنجاح', 'paid', false],
  ['paid', 'paid', false],
  ['مدفوع', 'paid', false],
  ['جاهز للتوصيل', 'paid', false],
  ['جاري التوصيل', 'paid', false],
  ['تم الدفع - جاري التوصيل', 'paid', false],
  ['تم التوصيل', 'delivered', true],
  ['delivered', 'delivered', true],
  ['completed', 'delivered', true],
  ['مكتمل', 'delivered', true],
  ['فشل في عملية الدفع', 'failed', true],
  ['failed', 'failed', true],
  ['ملغي', 'cancelled', true],
  ['ملغي - انتهى وقت القطية', 'cancelled', true],
  ['cancelled', 'cancelled', true],
];

describe('order Live Activity: one classification for the app and the server', () => {
  it.each(STATUSES)('«%s» → %s (ends: %s)', (status, kind, ends) => {
    const order = { id: 'o1', status };
    expect(orderStatusView(order).kind).toBe(kind);
    const plan = planOrderLivePush(order, 'ar', 0)!;
    expect(plan.state.kind).toBe(kind);
    expect(plan.event).toBe(ends ? 'end' : 'update');
  });

  it('covers every Arabic order status literal the server and the tracking pages use', () => {
    const sources = ['server.ts', 'src/pages/OrderPage.tsx', 'src/pages/SplitPayment.tsx', 'src/native/orderStatus.ts']
      .map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    const found = new Set<string>();
    for (const m of sources.matchAll(/\bstatus\s*(?:===|==|=|:)\s*["']([^"'\n]*[؀-ۿ][^"'\n]*)["']/g)) found.add(m[1]);
    for (const m of sources.matchAll(/["'](جاري التوصيل|جاهز للتوصيل|بانتظار التحضير|تم التوصيل)["']/g)) found.add(m[1]);
    expect(found.size).toBeGreaterThan(8);
    const covered = new Set(STATUSES.map(([s]) => s));
    expect([...found].filter((s) => !covered.has(s))).toEqual([]);
  });

  it('«جاري التوصيل» and «جاهز للتوصيل» are on their way, never delivered', () => {
    const onTheWay = planOrderLivePush({ id: 'o1', status: 'جاري التوصيل' }, 'ar', 0)!;
    expect(onTheWay).toEqual({
      event: 'update',
      state: { headline: 'تم الدفع بنجاح', kind: 'paid', stepLabel: 'في الطريق', done: 3, total: 5, others: 0, english: false },
    });
    const ready = planOrderLivePush({ id: 'o1', status: 'جاهز للتوصيل' }, 'ar', 2)!;
    expect(ready.event).toBe('update');
    expect(ready.state).toMatchObject({ kind: 'paid', headline: 'تم الدفع بنجاح', done: 3, total: 4, others: 2 });
  });

  it('only «تم التوصيل» / delivered ends as delivered, with every step done', () => {
    const plan = planOrderLivePush({ id: 'o1', status: 'تم التوصيل' }, 'ar', 4)!;
    expect(plan.event).toBe('end');
    expect(plan.state).toMatchObject({ kind: 'delivered', stepLabel: '', others: 0 });
    expect(plan.state.done).toBe(plan.state.total);
  });

  it('builds exactly what the app builds from the page status (OrderLiveBuild.state)', () => {
    for (const [status] of STATUSES) {
      const order = { id: 'o1', status, splitPayments: [{ phone: '51234567', status: 'paid' }] };
      const view = deriveOrderStatus(orderStatusText(order), status, safeSplits(order));
      expect(orderLiveState(order, 1, false)).toEqual({
        headline: view.text,
        kind: view.kind,
        stepLabel: view.steps.find((s) => s.state === 'current')?.label ?? '',
        done: view.steps.filter((s) => s.state === 'done').length,
        total: view.steps.length,
        others: 1,
        english: false,
      });
    }
  });

  it('mirrors the page status text rules for payment-status fallbacks', () => {
    expect(orderStatusText({ paymentStatus: 'split', status: 'جديد' })).toBe('قيد تجميع القطية');
    expect(orderStatusText({ paymentStatus: 'paid' })).toBe('تم الدفع بنجاح');
    expect(orderStatusText({ paymentStatus: 'failed' })).toBe('فشل في عملية الدفع');
    expect(orderStatusText({})).toBe('بانتظار الدفع');
    expect(orderLiveState({ status: 'paid' }, 0, true)).toMatchObject({ headline: 'تم الدفع بنجاح', english: true });
  });
});

describe('order Live Activity: a failed or partial read never ends an activity', () => {
  it('pushes nothing for an order missing from the snapshot', () => {
    expect(planOrderLivePush(undefined, 'ar', 0)).toBeNull();
    expect(planOrderLivePush(null, 'en', 3)).toBeNull();
  });

  it('ends only on a positive signal: finished status or a delete tombstone', () => {
    expect(planOrderLivePush({ id: 'o1', status: 'تم الدفع بنجاح', isDeleted: true }, 'ar', 2)).toEqual({
      event: 'end',
      state: { headline: 'ملغي', kind: 'cancelled', stepLabel: '', done: 0, total: 0, others: 0, english: false },
    });
    expect(planOrderLivePush({ id: 'o1', status: 'ملغي' }, 'en', 0)!.event).toBe('end');
  });

  it('a shard that cannot be read is null, not an empty list', () => {
    expect(readShardArrayStrict('orders', undefined)).toBeNull();
    expect(readShardArrayStrict('orders', {})).toBeNull();
    expect(readShardArrayStrict('orders', { isCompressed: true, compressedData: '%%%not-lz%%%' })).toBeNull();
    expect(readShardArrayStrict('orders', { isCompressed: true, compressedData: LZString.compressToBase64('{"broken":') })).toBeNull();
    expect(readShardArrayStrict('orders', { isCompressed: true, compressedData: LZString.compressToBase64('{"other":[]}') })).toBeNull();
    const orders = [{ id: 'o1' }];
    expect(readShardArrayStrict('orders', { isCompressed: true, compressedData: LZString.compressToBase64(JSON.stringify(orders)) })).toEqual(orders);
    expect(readShardArrayStrict('orders', { orders, isCompressed: false })).toEqual(orders);
    expect(readShardArrayStrict('orders', { items: orders })).toEqual(orders);
  });

  it('only a non-empty successful read may drive pushes', () => {
    expect(isUsableOrdersRead(null)).toBe(false);
    expect(isUsableOrdersRead([])).toBe(false);
    expect(isUsableOrdersRead([{ id: 'o1' }])).toBe(true);
  });
});

describe('order Live Activity: others and registration answers', () => {
  const orders = [
    { id: 'a', status: 'جاري التوصيل', customerPhone: '+965 5123 4567' },
    { id: 'b', status: 'تم الدفع بنجاح', phone: '51234567' },
    { id: 'c', status: 'تم التوصيل', customerPhone: '51234567' },
    { id: 'd', status: 'بانتظار الدفع', customerPhone: '51234567', isDeleted: true },
    { id: 'e', status: 'قيد تجميع القطية', customerPhone: '69999999', splitPayments: [{ phone: '51234567' }], splitParticipants: [{ phone: '60000000' }] },
    { id: 'f', status: 'ملغي', address: { phone: '51234567' } },
  ];

  it('counts the same person\'s other active orders (owner or split participant)', () => {
    const byOwner = activeOrderIdsByOwner(orders, clean, (p) => `h:${p}`);
    expect([...byOwner.get('h:51234567')!].sort()).toEqual(['a', 'b', 'e']);
    expect(otherActiveOrders(byOwner.get('h:51234567'), 'a')).toBe(2);
    expect(otherActiveOrders(byOwner.get('h:60000000'), 'e')).toBe(0);
    expect(otherActiveOrders(byOwner.get('h:51234567'), 'c')).toBe(3);
    expect(otherActiveOrders(undefined, 'a')).toBe(0);
    expect(orderOwnerPhones(orders[4], clean).sort()).toEqual(['51234567', '60000000', '69999999']);
  });

  it('answers unknown, foreign and deleted orders identically, and caps registrations', () => {
    expect(liveActivityRegistrationFailure('ORDER_NOT_FOUND')).toEqual({ status: 403, error: 'Order not available' });
    expect(liveActivityRegistrationFailure('INVALID_REGISTRATION').status).toBe(400);
    expect(liveActivityRegistrationFailure('TOO_MANY_REGISTRATIONS').status).toBe(429);
    expect(liveActivityRegistrationFailure('LIVE_ACTIVITY_STORAGE_UNAVAILABLE').status).toBe(503);
    expect(liveActivityRegistrationFailure('anything else').status).toBe(503);
    expect(MAX_LIVE_ACTIVITIES_PER_ORDER).toBeGreaterThan(1);
  });

  it('the server wires the shared classification, the limiter and the strict read', () => {
    const server = fs.readFileSync('server.ts', 'utf8');
    expect(server).not.toContain('safeOrderLiveState');
    expect(server).not.toMatch(/توصيل\|وصل\|delivered/);
    expect(server).toContain('app.post("/api/order-live-activity/register", orderLiveActivityLimiter');
    expect(server).toContain('app.post("/api/order-live-activity/unregister", orderLiveActivityLimiter');
    expect(server).toContain('dispatchOrderLiveActivities(readShardArrayStrict("orders", snapshot.data()))');
    expect(server).not.toContain('"الطلب غير متاح"');
  });
});
