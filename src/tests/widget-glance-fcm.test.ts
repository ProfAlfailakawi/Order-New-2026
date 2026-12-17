import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createGlance, glanceFcmSender, glanceSha, type GlanceRecord, type GlanceStore } from '../lib/widgetGlance';
import { orderGlanceReading } from '../lib/orderWidget';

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
const key = 'ab'.repeat(32), apple = 'cd'.repeat(32), push = 'ef'.repeat(32), fcm = 'f'.repeat(152);

const setup = (extra: Record<string, unknown> = {}) => {
  const { map, store } = memory();
  const state = { n: 1 };
  const send = vi.fn(async () => ({ sent: true }) as any);
  const sendFcm = vi.fn(async () => ({ sent: true }) as any);
  const glance = createGlance({ store, send, sendFcm, read: async () => ({ ...state }), ...extra });
  return { map, state, send, sendFcm, glance };
};
const enroll = (g: any, k: string, deviceId: string) => g.enroll({ key: k, owner: 'a', language: 'ar', deviceId });

describe('Android widgets (FCM)', () => {
  it('takes a well-formed token from snapshot only, and nudges beside an iPhone without touching it', async () => {
    const t = setup();
    await enroll(t.glance, key, 'android');
    await enroll(t.glance, apple, 'iphone');
    await t.glance.snapshot(key, { fcm: 'short' });
    expect(t.map.get(glanceSha(key))?.fcm).toBeUndefined();
    await t.glance.snapshot(key, { fcm });
    await t.glance.snapshot(apple, { push });
    t.state.n = 2;
    expect(await t.glance.changed('a', { urgent: true })).toBe(2);
    expect(t.sendFcm).toHaveBeenCalledExactlyOnceWith(fcm);
    expect(t.send).toHaveBeenCalledExactlyOnceWith('widgets', push);
    expect(t.map.size).toBe(2);
  });
  it('drops a dead token, and the push switch stops it', async () => {
    let on = false;
    const t = setup({ pushOn: () => on });
    await enroll(t.glance, key, 'android');
    await t.glance.snapshot(key, { fcm });
    t.state.n = 2;
    expect(await t.glance.changed('a')).toBe(0);
    expect(t.sendFcm).not.toHaveBeenCalled();
    on = true;
    t.sendFcm.mockResolvedValueOnce({ sent: false, dead: true });
    expect(await t.glance.changed('a')).toBe(0);
    expect(t.map.get(glanceSha(key))?.fcm).toBeNull();
    expect(t.send).not.toHaveBeenCalled();
  });
  it('without a sender nothing is sent and nothing fails', async () => {
    const t = setup({ sendFcm: undefined });
    await enroll(t.glance, key, 'android');
    await t.glance.snapshot(key, { fcm });
    t.state.n = 2;
    expect(await t.glance.changed('a')).toBe(0);
    expect(t.send).not.toHaveBeenCalled();
  });
  it('sends an empty data message at normal priority', async () => {
    const messaging = { send: vi.fn(async () => 'id') };
    expect(await glanceFcmSender(() => messaging)(fcm)).toEqual({ sent: true });
    expect(messaging.send).toHaveBeenCalledWith({ token: fcm, data: { glance: '1' }, android: { priority: 'normal', ttl: 3_600_000, collapseKey: 'glance' } });
    messaging.send.mockRejectedValueOnce({ code: 'messaging/registration-token-not-registered' });
    expect((await glanceFcmSender(() => messaging)(fcm)).dead).toBe(true);
    messaging.send.mockRejectedValueOnce({ code: 'messaging/invalid-argument' });
    expect((await glanceFcmSender(() => messaging)(fcm)).dead).toBe(true);
    expect((await glanceFcmSender(() => null)(fcm)).reason).toBe('FCM_NOT_CONFIGURED');
  });
  it('the sample reading is the shape the server builds, without money or people', () => {
    const fixture = JSON.parse(readFileSync('src/tests/fixtures/order-glance-reading.json', 'utf8'));
    const built = orderGlanceReading([{ id: 'order-a', createdAt: '2026-01-01', status: 'preparing', phone: '51234567', customerName: 'x', total: 9 }], false)!;
    expect(Object.keys(built).sort()).toEqual(Object.keys(fixture).sort());
    for (const name of Object.keys(built.orders[0])) {
      expect(['id', 'ref', 'headline', 'kind', 'active', 'stage', 'step', 'next', 'done', 'total', 'sharesPaid', 'sharesTotal', 'endsAt', 'appointmentAt']).toContain(name);
    }
    expect(JSON.stringify([built, fixture])).not.toMatch(/51234567|customer|amount|price|address/i);
  });
});
