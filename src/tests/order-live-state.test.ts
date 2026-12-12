import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import LZString from 'lz-string';
import { deriveOrderStatus, orderLiveState, orderStatusText, orderStatusView, safeSplits } from '../native/orderStatus';
import {
  LIVE_ACTIVITY_WINDOW_MS,
  MAX_LIVE_ACTIVITIES_PER_ORDER,
  MISSING_MIN_MS,
  MISSING_READS_BEFORE_END,
  MISSING_READ_SPACING_MS,
  WindowBudget,
  findLiveRecord,
  orderLiveClientKeys,
  removedOrderPush,
  trackMissingOrder,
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
  // Terminal on the server (terminalStates in server.ts): the activity must end, not linger.
  ['مرفوض', 'cancelled', true],
  ['rejected', 'cancelled', true],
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
      state: { headline: 'في الطريق', kind: 'paid', stepLabel: 'في الطريق', done: 3, total: 5, others: 0, english: false, stage: 'onTheWay', next: 'تم التوصيل' },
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

  it('the last word of a delivered order is «تم التوصيل» / "Delivered", not the payment text', () => {
    for (const status of ['تم التوصيل', 'delivered', 'completed', 'مكتمل']) {
      expect(planOrderLivePush({ id: 'o1', status }, 'ar', 0)).toMatchObject({ event: 'end', state: { headline: 'تم التوصيل', kind: 'delivered' } });
      expect(planOrderLivePush({ id: 'o1', status }, 'en', 0)).toMatchObject({ event: 'end', state: { headline: 'Delivered', kind: 'delivered', english: true } });
    }
    // Not delivered yet: the page's own step words.
    expect(planOrderLivePush({ id: 'o1', status: 'جاري التوصيل' }, 'ar', 0)!.state.headline).toBe('في الطريق');
  });

  it('«مرفوض» / rejected end the activity like the server\'s terminal states', () => {
    const server = fs.readFileSync('server.ts', 'utf8');
    const terminal = server.match(/const terminalStates = \[([^\]]+)\]/)![1].split(',').map((t) => t.trim().replace(/["']/g, ''));
    expect(terminal).toContain('مرفوض');
    for (const status of terminal) {
      expect(planOrderLivePush({ id: 'o1', status }, 'ar', 0)!.event, status).toBe('end');
    }
    const view = orderStatusView({ status: 'مرفوض' });
    expect(view.kind).toBe('cancelled');
    expect(view.steps.some((s) => s.state === 'pending' && s.key === 'delivered')).toBe(false);
  });

  it('keeps the page\'s own status words, steps and counts', () => {
    for (const [status] of STATUSES) {
      const order = { id: 'o1', status, splitPayments: [{ phone: '51234567', status: 'paid' }] };
      const view = deriveOrderStatus(orderStatusText(order), status, safeSplits(order));
      const state = orderLiveState(order, 1, false);
      expect(state).toMatchObject({
        kind: view.kind,
        stepLabel: view.steps.find((s) => s.state === 'current')?.label ?? '',
        done: view.steps.filter((s) => s.state === 'done').length,
        total: view.steps.length,
        others: 1,
        english: false,
      });
      if (!['delivered', 'preparing', 'onTheWay'].includes(state.stage!)) expect(state.headline).toBe(view.text);
    }
  });

  it('English mode never shows an Arabic word, for any status the system writes', () => {
    for (const [status] of STATUSES) {
      const state = orderLiveState({ id: 'o1', status, splitPayments: [{ status: 'paid' }, { status: 'pending' }] }, 0, true);
      expect(JSON.stringify(state), status).not.toMatch(/[\u0600-\u06FF]/);
    }
    expect(orderLiveState({ status: 'جاري التوصيل' }, 0, true)).toMatchObject({ headline: 'On the way', stepLabel: 'On the way', next: 'Delivered' });
    expect(orderLiveState({ status: 'حالة جديدة لا نعرفها' }, 0, true).headline).toBe('Being prepared');
  });

  it('a split payment counts shares, never names or amounts', () => {
    const state = orderLiveState({ status: 'قيد تجميع القطية', total: 9.5, splitPayments: [
      { name: 'سارة', amount: 3, status: 'paid' }, { name: 'علي', amount: 3, status: 'paid' }, { name: 'نور', amount: 3.5, status: 'pending' },
    ] }, 0, false);
    expect(state).toMatchObject({ sharesPaid: 2, sharesTotal: 3 });
    expect(JSON.stringify(state)).not.toMatch(/سارة|علي|9\.5|3\.5/);
  });

  it('mirrors the page status text rules for payment-status fallbacks', () => {
    expect(orderStatusText({ paymentStatus: 'split', status: 'جديد' })).toBe('قيد تجميع القطية');
    expect(orderStatusText({ paymentStatus: 'paid' })).toBe('تم الدفع بنجاح');
    expect(orderStatusText({ paymentStatus: 'failed' })).toBe('فشل في عملية الدفع');
    expect(orderStatusText({})).toBe('بانتظار الدفع');
    expect(orderLiveState({ status: 'paid' }, 0, true)).toMatchObject({ headline: 'Payment received', english: true });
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
      state: { headline: 'ملغي', kind: 'cancelled', stepLabel: '', done: 0, total: 0, others: 0, english: false, stage: 'cancelled' },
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
    // The cap can never clear by asking again: a 409 the app stops on, not a 429 it would wait out.
    expect(liveActivityRegistrationFailure('TOO_MANY_REGISTRATIONS')).toMatchObject({ status: 409, code: 'LIVE_ACTIVITY_CAP' });
    expect(liveActivityRegistrationFailure('TOO_MANY_ATTEMPTS')).toMatchObject({ status: 429, retryAfter: LIVE_ACTIVITY_WINDOW_MS / 1000 });
    expect(liveActivityRegistrationFailure('LIVE_ACTIVITY_STORAGE_UNAVAILABLE').status).toBe(503);
    expect(liveActivityRegistrationFailure('anything else').status).toBe(503);
    expect(MAX_LIVE_ACTIVITIES_PER_ORDER).toBeGreaterThanOrEqual(20);
  });

  it('the server wires the shared classification, the limiter and the strict read', () => {
    const server = fs.readFileSync('server.ts', 'utf8');
    expect(server).not.toContain('safeOrderLiveState');
    expect(server).not.toMatch(/توصيل\|وصل\|delivered/);
    expect(server).toContain('app.post("/api/order-live-activity/register", orderLiveRegisterLimiter');
    expect(server).toContain('app.post("/api/order-live-activity/unregister", orderLiveUnregisterLimiter');
    expect(server).toContain('const orderLiveRegisterLimiter = orderLiveLimiter();');
    expect(server).toContain('const orderLiveUnregisterLimiter = orderLiveLimiter();');
    // No limiter key is derived from the caller-supplied phone.
    const start = server.indexOf('const orderLiveCaller = ');
    expect(start).toBeGreaterThan(-1);
    const limiter = server.slice(start, server.indexOf('const orderLiveUnregisterLimiter'));
    expect(limiter).toContain('keyGenerator');
    expect(limiter).not.toMatch(/body\??\.phone/);
    expect(server).toContain('dispatchOrderLiveActivities(readShardArrayStrict("orders", snapshot.data()))');
    expect(server).not.toContain('"الطلب غير متاح"');
  });
});

describe('order Live Activity: throttling cannot be turned against another caller', () => {
  const keys = orderLiveClientKeys;
  it('derives the caller address with and without a proxy sidecar, behind Hosting or not', () => {
    // Direct to Cloud Run, no sidecar: the socket peer is the front end (private) or the client.
    expect(keys('169.254.1.1', '203.0.113.9')).toEqual({ address: '203.0.113.9', pair: '-|203.0.113.9' });
    expect(keys('203.0.113.9', undefined)).toEqual({ address: '203.0.113.9', pair: '-|203.0.113.9' });
    // Sidecar that appends its own loopback/private hop.
    expect(keys('127.0.0.1', '203.0.113.9, 127.0.0.1').address).toBe('203.0.113.9');
    expect(keys('::ffff:127.0.0.1', '203.0.113.9, 10.8.0.2').address).toBe('203.0.113.9');
    // Behind the Hosting rewrite: the last public hop is the edge; the pair adds the client Hosting saw.
    const a = keys('127.0.0.1', '198.51.100.7, 151.101.1.1, 127.0.0.1');
    expect(a).toEqual({ address: '151.101.1.1', pair: '198.51.100.7|151.101.1.1' });
    expect(keys('169.254.8.1', ['198.51.100.7', ' 151.101.1.1'])).toEqual(a);
    expect(keys('127.0.0.1', '198.51.100.8, 151.101.1.1').pair).not.toBe(a.pair);
    // Different callers never collapse into one key.
    expect(keys('127.0.0.1', '203.0.113.9').address).not.toBe(keys('127.0.0.1', '203.0.113.10').address);
    // Junk is not an address; IPv6 is grouped by the normaliser (express-rate-limit's /56 ipKeyGenerator on the server).
    expect(keys('203.0.113.9', 'evil<script>').pair).toBe('-|203.0.113.9');
    expect(keys('::1', '2001:db8::1, 2001:db8:ffff::2', (ip) => `n(${ip})`)).toEqual({ address: 'n(2001:db8:ffff::2)', pair: 'n(2001:db8::1)|n(2001:db8:ffff::2)' });
  });

  it('a spoofed X-Forwarded-For on a direct call cannot mint fresh buckets for the caller-level limits', () => {
    // Every request from 203.0.113.66 sends a different random header: the address key never changes.
    const addresses = new Set<string>();
    for (let i = 0; i < 50; i += 1) addresses.add(keys('169.254.1.1', `10.0.${i}.1, 198.51.${i}.7, 203.0.113.66`).address);
    expect([...addresses]).toEqual(['203.0.113.66']);
    // So the per-caller failure budget runs out after its max, however the header is varied.
    const failed = new WindowBudget(60);
    let refused = 0;
    for (let i = 0; i < 100; i += 1) {
      const caller = keys('169.254.1.1', `198.51.${i}.7, 203.0.113.66`).address;
      if (failed.exhausted(caller, 0)) { refused += 1; continue; }
      failed.spend(caller, 0);
    }
    expect(refused).toBe(40);
    // A forged victim address never lands in the victim's bucket.
    const victim = keys('169.254.1.1', '198.51.100.7');
    const forged = keys('169.254.1.1', '198.51.100.7, 203.0.113.66');
    expect(forged.address).not.toBe(victim.address);
    expect(forged.pair).not.toBe(victim.pair);
  });

  it('the server keys the express limiter and the per-caller failure budget on the address only', () => {
    const server = fs.readFileSync('server.ts', 'utf8');
    expect(server).toContain('keyGenerator: (req) => orderLiveCaller(req).address,');
    expect(server).toContain('orderLiveFailedCallers.spend(caller.address);');
    expect(server).toContain('orderLiveFailedOrders.spend(orderId);');
    expect(server).not.toMatch(/orderLiveFailedCallers\.\w+\((input\.)?caller\.pair/);
  });

  it('WindowBudget counts within a window and forgets after it', () => {
    const budget = new WindowBudget(2, 1000, 3);
    expect(budget.exhausted('k', 0)).toBe(false);
    budget.spend('k', 0); budget.spend('k', 10);
    expect(budget.exhausted('k', 20)).toBe(true);
    expect(budget.exhausted('other', 20)).toBe(false);
    expect(budget.exhausted('k', 1001)).toBe(false);
    for (const key of ['a', 'b', 'c', 'd']) budget.spend(key, 2000);
    expect(budget.exhausted('d', 2001)).toBe(false);
    // Overflow forgets only the oldest windows, never every counter.
    const full = new WindowBudget(1, 10_000, 3);
    for (const key of ['x', 'y', 'z']) full.spend(key, 0);
    full.spend('w', 1);
    expect(full.exhausted('x', 2)).toBe(false);
    expect(full.exhausted('y', 2)).toBe(true);
    expect(full.exhausted('z', 2)).toBe(true);
    expect(full.exhausted('w', 2)).toBe(true);
  });

  it('only failed ownership checks are counted against a phone, after the check', () => {
    const server = fs.readFileSync('server.ts', 'utf8');
    const register = server.slice(server.indexOf('async function assertOrderLiveOwner'), server.indexOf('async function unregisterOrderLiveActivity'));
    const check = register.indexOf('orderBelongsToPhone(order, phone)');
    const failed = register.indexOf('orderLiveFailedChecks.spend');
    const notFound = register.indexOf('throw new Error("ORDER_NOT_FOUND")');
    expect(check).toBeGreaterThan(-1);
    expect(failed).toBeGreaterThan(check);
    expect(notFound).toBeGreaterThan(failed);
    // Past the failure branch nothing is keyed by the phone or the caller.
    expect(register.slice(notFound)).not.toContain('orderLiveFailedChecks');
    expect(register.slice(notFound)).not.toContain('orderLiveFailedCallers');
    expect(register.slice(notFound)).not.toContain('orderLiveFailedOrders');
    expect(register.indexOf('orderLiveFailedCallers.spend')).toBeGreaterThan(check);
  });

  it('the app waits out exactly the window the server announces in Retry-After', () => {
    const swift = fs.readFileSync('apple/LiveActivityKit/Sources/LiveKitCore.swift', 'utf8');
    const minutes = Number(swift.match(/static let throttledCooldown: TimeInterval = (\d+) \* 60/)![1]);
    expect(minutes * 60 * 1000).toBe(LIVE_ACTIVITY_WINDOW_MS);
  });
});

describe('order Live Activity: an order that has really left the data', () => {
  it('an invoice is followed like an order: paid keeps updating, a delivered/completed invoice ends', () => {
    expect(planOrderLivePush({ id: 'INV-1', invoiceId: 'INV-1', status: 'تم الدفع بنجاح', paymentStatus: 'paid' }, 'ar', 0)!.event).toBe('update');
    for (const status of ['تم التوصيل', 'delivered', 'completed']) {
      expect(planOrderLivePush({ id: 'INV-1', invoiceId: 'INV-1', status, paymentStatus: 'paid' }, 'ar', 0)!.event, status).toBe('end');
    }
  });

  it('looks for a paid order among the invoices before calling it gone', () => {
    const invoices = [{ id: 'INV-1', invoiceId: 'INV-1' }, { id: 'x', invoiceId: 'ORD-9' }];
    expect(findLiveRecord(invoices, 'INV-1')).toBe(invoices[0]);
    expect(findLiveRecord(invoices, 'ORD-9')).toBe(invoices[1]);
    expect(findLiveRecord(invoices, 'nope')).toBeUndefined();
    expect(findLiveRecord(null, 'INV-1')).toBeUndefined();
    expect(findLiveRecord(invoices, '')).toBeUndefined();
  });

  it('ends only after several spaced successful reads without the order', () => {
    const t0 = 1_000_000;
    let m = trackMissingOrder({}, t0);
    expect(m).toMatchObject({ missingReads: 1, missingSince: t0, counted: true, end: false });
    // A burst of snapshots right after is one observation.
    const burst = trackMissingOrder(m, t0 + 1000);
    expect(burst).toMatchObject({ missingReads: 1, counted: false, end: false });
    m = trackMissingOrder(m, t0 + MISSING_READ_SPACING_MS);
    expect(m).toMatchObject({ missingReads: 2, counted: true, end: false });
    // Enough reads but not enough time yet.
    m = trackMissingOrder(m, t0 + 2 * MISSING_READ_SPACING_MS);
    expect(m.missingReads).toBe(MISSING_READS_BEFORE_END);
    expect(m.end).toBe(false);
    m = trackMissingOrder(m, t0 + MISSING_MIN_MS);
    expect(m.end).toBe(true);
    // Found again in between: the caller clears the fields and the count starts over.
    expect(trackMissingOrder({ missingReads: 0, missingSince: 0, missingAt: 0 }, t0 + MISSING_MIN_MS)).toMatchObject({ missingReads: 1, end: false });
  });

  it('the removal push ends the activity at once and is only reachable through the missing-order track', () => {
    expect(removedOrderPush('en')).toEqual({ event: 'end', state: { headline: 'Cancelled', kind: 'cancelled', stepLabel: '', done: 0, total: 0, others: 0, english: true, stage: 'cancelled' } });
    const server = fs.readFileSync('server.ts', 'utf8');
    const dispatch = server.slice(server.indexOf('async function dispatchOrderLiveActivities'), server.indexOf('function startOrderLiveActivityWatcher'));
    expect(dispatch).toContain('if (!isUsableOrdersRead(orders)) return;');
    expect(dispatch).toContain('if (!invoices) return;');
    expect(dispatch.indexOf('if (!missing.end) return;')).toBeLessThan(dispatch.indexOf('plan = removedOrderPush(entry.language);'));
  });
});

describe('order Live Activity: the app side cannot be wiped by an empty or cached reading, or confuse two orders', () => {
  const controller = fs.readFileSync('apple/ios/App/App/Screens/OrderLiveController.swift', 'utf8');
  const companion = fs.readFileSync('apple/ios/App/App/Screens/OrderCompanion.swift', 'utf8');
  const data = fs.readFileSync('apple/ios/App/App/Screens/OrderData.swift', 'utf8');

  it('an empty list leaves the card and its registration alone', () => {
    expect(controller).toMatch(/guard !orders\.isEmpty else \{ return \}/);
    expect(companion).toContain('forgetOrders(keepLiveActivity: true)');
    expect(companion).toContain('OrderLiveBuild.canSync(orders: orders, fresh: fresh)');
  });

  it('a reading from the offline cache does not move the card', () => {
    expect(data).toMatch(/case \.loaded\(_, false, _\) = track\.state/);
    expect(data).toContain('fresh: fresh');
  });

  it('the card is keyed by the order id, because the short number is only the last four characters', () => {
    expect(controller).toContain('OrderLiveBuild.key(attributes.identity)');
    expect(controller).toContain('desired: choice?.id');
    expect(controller).not.toMatch(/desired: (now|choice)\?\.ref/);
  });
});
