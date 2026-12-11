import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import express from 'express';
import rateLimit from 'express-rate-limit';
import type { AddressInfo } from 'node:net';
import { orderLiveTriggerAuth, spacedRunner, startOncePerDevice, type TriggerClaims } from '../lib/orderLiveTrigger';
import { orderLiveReading } from '../lib/orderLivePush';

const SA = 'order-live-trigger@p.iam.gserviceaccount.com';
const good: TriggerClaims = { email: SA, email_verified: true, aud: 'https://order-x.a.run.app/api/order-live-activity/events' };

async function call(authorization: string | undefined, claims: TriggerClaims | Error, serviceAccount = SA) {
  const out = { status: 0, passed: false };
  const auth = orderLiveTriggerAuth({
    serviceAccount: () => serviceAccount,
    audienceHosts: () => 'order-x.a.run.app|shop.example',
    verify: async () => { if (claims instanceof Error) throw claims; return claims; },
  });
  await auth({ headers: { authorization } }, { status: (code) => ({ end: () => { out.status = code; } }) }, () => { out.passed = true; });
  return out;
}

describe('order Live Activity: who may wake the dispatch', () => {
  it('lets in the trigger account with an audience on this service', async () => {
    expect((await call('Bearer t', good)).passed).toBe(true);
    expect((await call('Bearer t', { ...good, aud: 'https://shop.example/api/order-live-activity/heartbeat' })).passed).toBe(true);
  });

  it('refuses everyone else', async () => {
    expect(await call(undefined, good)).toEqual({ status: 401, passed: false });
    expect(await call('Bearer forged', new Error('bad signature'))).toEqual({ status: 401, passed: false });
    for (const claims of [{ ...good, email: 'someone@p.iam.gserviceaccount.com' }, { ...good, email_verified: false },
      { ...good, aud: 'https://another.a.run.app' }, { ...good, aud: undefined }]) {
      expect(await call('Bearer t', claims)).toEqual({ status: 403, passed: false });
    }
    // Not set up yet: nobody.
    expect(await call('Bearer t', { ...good, email: '' }, '')).toEqual({ status: 403, passed: false });
  });

  it('the setup script configures the container that runs the server', () => {
    const script = fs.readFileSync('scripts/setup-live-activity-events.sh', 'utf8');
    expect(script).toContain('--container=nginx-container');
    expect(script).toContain('c["name"] == "nginx-container"');
    expect(script).not.toContain('--container=app-container');
  });

  it('both routes are behind it', () => {
    expect(fs.readFileSync('server.ts', 'utf8')).toMatch(/"\/api\/order-live-activity\/heartbeat"\], orderLiveTriggerOnly,/);
  });
});

describe('order Live Activity: strangers on a shared address', () => {
  it('are limited without the limit ever reaching a verified wake-up', async () => {
    const limiter = rateLimit({ windowMs: 60_000, max: 2, keyGenerator: () => 'shared-edge', validate: false });
    const app = express();
    app.post('/heartbeat', orderLiveTriggerAuth({
      serviceAccount: () => SA,
      audienceHosts: () => 'order-x.a.run.app',
      verify: async (token) => { if (token !== 'genuine') throw new Error('bad signature'); return good; },
      refused: (req, res, status) => limiter(req, res, () => res.status(status).end()),
    }), (_req, res) => { res.status(204).end(); });
    const server = app.listen(0);
    const post = async (token: string) => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/heartbeat`,
      { method: 'POST', headers: { authorization: `Bearer ${token}` } })).status;
    try {
      expect([await post('x'), await post('x'), await post('x')]).toEqual([401, 401, 429]);
      expect(await post('genuine')).toBe(204);
    } finally {
      server.close();
    }
  });
});

describe('order Live Activity: run spacing', () => {
  it('waits out the interval, shares one later run, and reports a failure', async () => {
    let time = 0;
    const waits: number[] = [];
    let fail = false;
    const run = vi.fn(async () => { if (fail) throw new Error('read'); });
    const spaced = spacedRunner(run, 5000, () => time, async (ms) => { waits.push(ms); time += ms; });
    await spaced();
    time = 1000;
    await Promise.all([spaced(), spaced(), spaced()]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([4000]);
    fail = true;
    await expect(spaced()).rejects.toThrow('read');
  });
});

describe('order Live Activity: one remote start per device and order', () => {
  const store = new Set<string>();
  const ledger = (id: string) => ({
    id,
    create: async () => { if (store.has(id)) throw Object.assign(new Error('exists'), { code: 6 }); store.add(id); },
    delete: async () => { store.delete(id); },
  });

  it('sends once, also across instances, and again only after a failed send', async () => {
    const send = vi.fn(async () => ({ sent: true }));
    const first = new Set<string>();
    await Promise.all([1, 2].map(() => startOncePerDevice(ledger('d1|o1'), first, {}, send)));
    await startOncePerDevice(ledger('d1|o1'), new Set(), {}, send); // another instance
    expect(send).toHaveBeenCalledTimes(1);
    await startOncePerDevice(ledger('d2|o1'), first, {}, async () => ({ sent: false }));
    expect(store.has('d2|o1')).toBe(false);
    await startOncePerDevice(ledger('d2|o1'), first, {}, send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does not remember an order as started when the ledger could not be written', async () => {
    const started = new Set<string>();
    await startOncePerDevice({ ...ledger('d3|o1'), create: async () => { throw new Error('unavailable'); } }, started, {}, async () => ({ sent: true }));
    expect(started.size).toBe(0);
  });
});

describe('order Live Activity: an unpaid order', () => {
  it('is not offered to a polling device', () => {
    const order = { id: 'a', status: 'بانتظار الدفع', customerPhone: '51234567', createdAt: new Date().toISOString() };
    const clean = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-8);
    expect(orderLiveReading([order], [], '51234567', 'ar', '', clean, () => 'r').focus).toBeNull();
  });
});
