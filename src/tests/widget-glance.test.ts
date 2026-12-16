import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createGlance, GLANCE_MIN_GAP_MS, GLANCE_TTL_MS, glanceApns, glanceBearer, glanceSha, type GlanceRecord, type GlanceStore } from '../lib/widgetGlance';
import { glanceOwners, orderGlanceReading, ordersOfOwner } from '../lib/orderWidget';

const memory = () => {
  const map = new Map<string, GlanceRecord>();
  const store: GlanceStore = {
    get: async (id) => map.get(id) ?? null,
    set: async (id, v) => { map.set(id, v); },
    patch: async (id, v) => { const old = map.get(id); if (old) map.set(id, { ...old, ...v }); },
    remove: async (id) => { map.delete(id); },
    byOwner: async (owner) => [...map].filter(([, r]) => r.owner === owner).map(([id, record]) => ({ id, record })),
  };
  return { map, store };
};
const key = 'ab'.repeat(32), other = 'cd'.repeat(32), push = 'ef'.repeat(32);
const setup = (reading: () => any = () => ({ n: 1 }), extra = {}) => {
  const { map, store } = memory();
  const clock = { at: 1_800_000_000_000 };
  const send = vi.fn(async () => ({ sent: true }) as any);
  const read = vi.fn(async () => reading());
  return { map, clock, send, read, glance: createGlance({ store, send, read, now: () => clock.at, ...extra }) };
};
const enroll = (g: any, k = key, owner = 'a', deviceId = 'd1', more = {}) => g.enroll({ key: k, owner, language: 'ar', deviceId, ...more });

describe('widget keys', () => {
  it('stores the hash only, and opens the reading of its owner only', async () => {
    const t = setup();
    expect((await enroll(t.glance)).status).toBe(200);
    expect(JSON.stringify([...t.map])).not.toContain(key);
    expect(t.map.has(glanceSha(key))).toBe(true);
    expect((await t.glance.snapshot(key, {})).body).toMatchObject({ reading: { n: 1 } });
    expect(t.read).toHaveBeenLastCalledWith(expect.objectContaining({ owner: 'a' }));
    expect((await t.glance.snapshot(other, {})).status).toBe(401);
    expect((await enroll(t.glance, key, 'b')).status).toBe(403);
  });
  it('a withdrawn, expired or refused key is refused', async () => {
    let reading: any = { n: 1 };
    const t = setup(() => reading);
    await enroll(t.glance); await t.glance.revoke(key);
    expect((await t.glance.snapshot(key, {})).status).toBe(401);
    await enroll(t.glance); t.clock.at += GLANCE_TTL_MS + 1;
    expect((await t.glance.snapshot(key, {})).status).toBe(401);
    await enroll(t.glance); reading = 'refused';
    expect((await t.glance.snapshot(key, {})).status).toBe(401);
    expect(t.map.size).toBe(0);
  });
  it('answers «same», nothing, and an outage differently', async () => {
    let reading: any = { n: 1 };
    const t = setup(() => { if (reading === 'down') throw new Error('x'); return reading; });
    await enroll(t.glance);
    const first: any = (await t.glance.snapshot(key, {})).body;
    expect((await t.glance.snapshot(key, { known: first.hash })).body).toEqual({ same: true });
    reading = null; expect((await t.glance.snapshot(key, {})).status).toBe(204);
    reading = 'down'; await expect(t.glance.snapshot(key, {})).rejects.toThrow();
    expect(t.map.size).toBe(1);
  });
  it('one key per device, the newest devices win', async () => {
    const t = setup(undefined, { perOwner: 2 });
    await enroll(t.glance, key, 'a', 'd1'); t.clock.at += 1;
    await enroll(t.glance, other, 'a', 'd1'); expect(t.map.size).toBe(1);
    t.clock.at += 1; await enroll(t.glance, '11'.repeat(32), 'a', 'd2'); t.clock.at += 1; await enroll(t.glance, '22'.repeat(32), 'a', 'd3');
    expect([...t.map.values()].map((r) => r.deviceId)).toEqual(['d2', 'd3']);
  });
  it('pushes only a real change, once, and drops a dead token', async () => {
    let reading = { n: 1 };
    const t = setup(() => reading);
    await enroll(t.glance); await t.glance.snapshot(key, { push });
    expect(await t.glance.changed('a')).toBe(0);
    reading = { n: 2 }; expect(await t.glance.changed('a')).toBe(1); expect(await t.glance.changed('a')).toBe(0);
    expect(t.send).toHaveBeenCalledWith('widgets', push);
    reading = { n: 3 }; expect(await t.glance.changed('a')).toBe(0);
    expect(await t.glance.changed('a', { urgent: true })).toBe(1);
    t.clock.at += GLANCE_MIN_GAP_MS; reading = { n: 4 };
    t.send.mockResolvedValueOnce({ sent: false, dead: true });
    expect(await t.glance.changed('a')).toBe(0);
    expect([...t.map.values()][0].push).toBeNull();
  });
  it('older iPhones get the silent refresh, and the switches stop everything', async () => {
    const env = { reading: true, push: true };
    const t = setup(undefined, { readingOn: () => env.reading, pushOn: () => env.push });
    await enroll(t.glance, key, 'a', 'd1', { device: push });
    env.push = false; expect(await t.glance.changed('a')).toBe(0);
    env.push = true; expect(await t.glance.changed('a')).toBe(1);
    expect(t.send).toHaveBeenCalledWith('background', push);
    env.reading = false; expect((await t.glance.snapshot(key, {})).status).toBe(503);
  });
  it('the pushes are exactly what Apple documents and carry nothing', () => {
    expect(glanceApns('widgets', 'com.x')).toEqual({ headers: { 'apns-push-type': 'widgets', 'apns-topic': 'com.x.push-type.widgets', 'apns-priority': '10' }, body: '{"aps":{"content-changed":true}}' });
    expect(JSON.parse(glanceApns('background', 'com.x').body)).toEqual({ aps: { 'content-available': 1 }, glance: 1 });
    expect(glanceBearer('Bearer ' + key)).toBe(key); expect(glanceBearer('Bearer x')).toBe('');
  });
});

describe('the Order reading', () => {
  const clean = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-8);
  const base = { customerPhone: '99887766', customerName: 'اسم سري', total: 12.75, address: { area: 'منطقة سرية' }, items: [{ name: 'مجبوس' }], createdAt: '2026-12-17T08:00:00Z' };
  const order = (id: string, more = {}) => ({ ...base, id, status: 'تم الدفع بنجاح', ...more });
  const owns = (phone: string) => clean(phone) === '99887766';

  it('never carries a name, phone, address, dish or amount', () => {
    const reading = orderGlanceReading([order('ord1', { fulfillmentStage: 'onTheWay', deliveryDate: '2026-12-17', deliveryTime: '19:30' })], false)!;
    const text = JSON.stringify(reading);
    for (const secret of ['اسم سري', '99887766', 'منطقة سرية', 'مجبوس', '12.75']) expect(text).not.toContain(secret);
    expect(Object.keys(reading).sort()).toEqual(['active', 'english', 'orders']);
    for (const name of Object.keys(reading.orders[0])) expect(['id', 'ref', 'headline', 'kind', 'active', 'stage', 'step', 'next', 'done', 'total', 'sharesPaid', 'sharesTotal', 'endsAt', 'appointmentAt']).toContain(name);
    expect(reading.orders[0]).toMatchObject({ headline: 'في الطريق', stage: 'onTheWay', active: true });
    expect(reading.orders[0].appointmentAt).toBe(Date.parse('2026-12-17T16:30:00Z') / 1000);
  });
  it('shows only the person’s own orders, the live one first, at most three', () => {
    const all = [order('old', { fulfillmentStage: 'delivered', createdAt: '2026-12-17T09:00:00Z' }), order('mine'), order('gone', { isDeleted: true }), order('b1', { customerPhone: '11112222' }), order('x2', { createdAt: '2026-12-01T00:00:00Z' }), order('x3', { createdAt: '2026-12-02T00:00:00Z' })];
    const mine = ordersOfOwner(all, [], owns, clean);
    expect(mine.map((o) => o.id).sort()).toEqual(['mine', 'old', 'x2', 'x3']);
    const reading = orderGlanceReading(mine, false)!;
    expect(reading.orders).toHaveLength(3); expect(reading.orders[0].id).toBe('mine'); expect(reading.active).toBe(3);
  });
  it('time alone never changes the reading', () => {
    vi.useFakeTimers();
    try {
      const o = order('q', { status: 'قيد تجميع القطية', splitPayments: [{ phone: '99887766', status: 'paid' }, { phone: '1', status: 'pending' }] });
      vi.setSystemTime('2026-12-17T08:01:00Z'); const a = JSON.stringify(orderGlanceReading([o], false));
      vi.setSystemTime('2026-12-17T09:29:00Z'); expect(JSON.stringify(orderGlanceReading([o], false))).toBe(a);
    } finally { vi.useRealTimers(); }
  });
  it('looks only at people with something recent', () => {
    const now = Date.parse('2026-12-17T12:00:00Z');
    const list = [order('a', { customerPhone: '10000001' }), order('b', { customerPhone: '10000002', fulfillmentStage: 'delivered', createdAt: '2026-12-01T00:00:00Z' }), order('c', { customerPhone: '10000003', createdAt: '2026-10-01T00:00:00Z' })];
    expect(glanceOwners(list, [], (p) => p, clean, now)).toEqual(['10000001']);
  });
  it('a key needs the order as proof, not a phone alone', () => {
    const server = readFileSync('server.ts', 'utf8');
    const route = server.slice(server.indexOf('"/api/widget/enroll"'), server.indexOf('"/api/widget/snapshot"'));
    expect(route.indexOf('assertOrderLiveOwner')).toBeGreaterThan(0);
    expect(route.indexOf('assertOrderLiveOwner')).toBeLessThan(route.indexOf('orderGlance.enroll'));
  });
});
