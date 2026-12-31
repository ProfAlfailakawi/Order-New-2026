import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import LZString from 'lz-string';
import { randomBytes } from 'node:crypto';

// Incident 2026-12-23 (INV-5156). The full invoice history is stored in several parts, which this
// server could not read. A first KNET attempt that only said "Duplicate_Merchant_Track_ID" was
// recorded as failed, and saving that replaced 130 invoices with the 24 mirrored in the root
// document. The customer's second attempt was captured, but its invoice was no longer there.
// These tests run the real server code over a small in-memory Firestore.

const fire = vi.hoisted(() => {
  const docs = new Map<string, any>();
  const clone = (v: any) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const snap = (path: string) => ({
    id: path.split('/').pop(), exists: docs.has(path), data: () => clone(docs.get(path)), ref: ref(path),
  });
  const put = (path: string, value: any, merge: boolean) =>
    docs.set(path, clone(merge ? { ...(docs.get(path) || {}), ...value } : value));
  const list = (): any => ({ limit: list, where: list, orderBy: list, onSnapshot: () => () => undefined, get: async () => ({ docs: [], empty: true, size: 0 }) });
  function ref(path: string): any {
    return {
      path,
      get: async () => snap(path),
      set: async (value: any, options?: any) => put(path, value, !!options?.merge),
      update: async (value: any) => put(path, value, true),
      create: async (value: any) => put(path, value, false),
      delete: async () => void docs.delete(path),
      onSnapshot: () => () => undefined,
      collection: (name: string) => collection(`${path}/${name}`),
    };
  }
  function collection(path: string): any { return { ...list(), doc: (id: string) => ref(`${path}/${id}`) }; }
  const store: any = {
    collection,
    settings: () => undefined,
    runTransaction: async (work: any) => {
      const writes: Array<() => void> = [];
      const result = await work({
        get: async (r: any) => {
          if (writes.length) throw new Error('Firestore transactions require all reads before writes.');
          return snap(r.path);
        },
        set: (r: any, value: any, options?: any) => writes.push(() => put(r.path, value, !!options?.merge)),
        update: (r: any, value: any) => writes.push(() => put(r.path, value, true)),
        delete: (r: any) => writes.push(() => docs.delete(r.path)),
      });
      writes.forEach((write) => write());
      return result;
    },
  };
  return { docs, store };
});

vi.mock('firebase-admin', () => ({
  default: {
    apps: { length: 1 },
    app: () => ({}),
    auth: () => ({ verifyIdToken: vi.fn() }),
    messaging: () => ({ sendEachForMulticast: vi.fn().mockResolvedValue({ successCount: 0, failureCount: 0, responses: [] }) }),
    firestore: { FieldValue: { serverTimestamp: () => 'server-time' } },
  },
}));
vi.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({ sendEachForMulticast: vi.fn().mockResolvedValue({ successCount: 0, failureCount: 0, responses: [] }) }),
}));
// No test may reach the real database through the browser SDK either.
vi.mock('firebase/firestore', async (original) => {
  const offline = vi.fn(async () => { throw new Error('offline in tests'); });
  return { ...(await original<any>()), doc: vi.fn(), collection: vi.fn(), getDoc: offline, getDocs: offline, setDoc: offline, updateDoc: offline, addDoc: offline, runTransaction: offline };
});
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => fire.store, FieldValue: { serverTimestamp: () => 'server-time' } }));

import { app, lendDatabaseToTests, startServer } from '../../server';
import { assertNoHistoryLoss, planShardWrite, readShard } from '../lib/appDataShards';

const ROOT = 'appData/shared_company_data';
const invoice = (n: number, extra: any = {}) => ({
  id: `INV-${n}`, totalAmount: 43.5, status: 'تم الدفع بنجاح', paymentStatus: 'paid',
  // Incompressible filler: the stored history has to need several documents, as the real one does.
image: randomBytes(6000).toString('base64'), ...extra,
});
const waiting = { status: 'بانتظار الدفع', paymentStatus: 'pending' };

async function stored(key = 'invoices') {
  return (await readShard(key, async (id) => fire.docs.get(`${ROOT}/shards/${id}`) || null)).value;
}
const invoiceNow = async (id: string) => (await stored()).find((x) => x.id === id);

function seed(rows: any[]) {
  fire.docs.clear();
  const plan = planShardWrite('invoices', rows);
  expect(plan.parts.length).toBeGreaterThan(1);
  plan.parts.forEach((part) => fire.docs.set(`${ROOT}/shards/${part.id}`, part.content));
  fire.docs.set(`${ROOT}/shards/invoices`, plan.base);
  fire.docs.set(`${ROOT}/shards/orders`, { orders: [{ id: 'ORD-1', total: 5, status: 'جديد' }], isCompressed: false });
  fire.docs.set(`${ROOT}/shards/customers`, { customers: [{ id: 'c1', phone: '51000000' }], isCompressed: false });
  // The root document mirrors only the newest rows.
  fire.docs.set(ROOT, { settings: {}, orders: [], customers: [], invoices: rows.slice(-3).map(({ image, ...row }) => row) });
  fire.docs.set('invoices/INV-5156', { id: 'INV-5156', totalAmount: 43.5, ...waiting });
}

let gateway: Record<string, any> = {};
const realFetch = globalThis.fetch;
beforeAll(async () => {
  process.env.UPAYMENTS_API_KEY = 'k';
  globalThis.fetch = vi.fn(async (url: any) => {
    const found = gateway[String(url).split('/').pop() || ''];
    return new Response(JSON.stringify(found ? { status: true, data: { transaction: found } } : {}), {
      status: found ? 201 : 404, headers: { 'content-type': 'application/json' },
    });
  }) as any;
  lendDatabaseToTests(fire.store);
  await startServer();
});
afterAll(() => { globalThis.fetch = realFetch; delete process.env.UPAYMENTS_API_KEY; });

const duplicate = { result: 'Duplicate_Merchant_Track_ID', status: 'done', track_id: 'first', reference: 'INV-5156_1798026333221', total_price: '43.500' };
const capturedPayment = { result: 'CAPTURED', status: 'done', track_id: 'second', order_id: 'gw', reference: 'INV-5156', total_price: '43.500' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

// Compressing a history this size takes a few seconds on a busy machine.
describe('a payment never costs the invoice history', { timeout: 30_000 }, () => {
  beforeEach(() => {
    const rows = Array.from({ length: 129 }, (_, i) => invoice(5000 + i));
    seed([...rows, invoice(5156, waiting)]);
    gateway = { first: duplicate, second: capturedPayment };
  });

  it('replays the incident: first page refused by KNET, second attempt captured', async () => {
    await request(app).get('/api/payment-return/INV-5156').query(duplicate);
    await settle();
    expect(await stored()).toHaveLength(130);
    expect((await invoiceNow('INV-5156')).paymentStatus).toBe('pending');
    expect(fire.docs.get('invoices/INV-5156').paymentStatus).toBe('pending');

    await request(app).post('/api/payment-webhook/INV-5156').type('form').send({ ...capturedPayment, requested_order_id: 'O-1' }).expect(200);
    const page = await request(app).get('/api/payment-return/INV-5156/success').query(capturedPayment);
    await settle();
    expect(page.text).toContain('payment=success');
    expect(await stored()).toHaveLength(130);
    expect((await invoiceNow('INV-5156')).paymentStatus).toBe('paid');
    expect(fire.docs.get('invoices/INV-5156').paymentStatus).toBe('paid');
  });

  it('a payment captured after a real failure still ends as paid', async () => {
    gateway.first = { ...duplicate, result: 'NOT CAPTURED' };
    await request(app).get('/api/payment-return/INV-5156').query({ result: 'NOT CAPTURED', track_id: 'first' });
    await settle();
    expect((await invoiceNow('INV-5156')).paymentStatus).toBe('failed');
    expect(await stored()).toHaveLength(130);
    await request(app).post('/api/payment-webhook/INV-5156').type('form').send(capturedPayment);
    await settle();
    expect((await invoiceNow('INV-5156')).paymentStatus).toBe('paid');
    expect(await stored()).toHaveLength(130);
  });

  it('a failure notice for an earlier attempt does not undo a paid invoice', async () => {
    await request(app).post('/api/payment-webhook/INV-5156').type('form').send(capturedPayment);
    await request(app).post('/api/payment-webhook/INV-5156').type('form').send({ result: 'NOT CAPTURED', track_id: 'nowhere' });
    await settle();
    expect((await invoiceNow('INV-5156')).paymentStatus).toBe('paid');
    expect(fire.docs.get('invoices/INV-5156').paymentStatus).toBe('paid');
  });

  // Incident 2026-12-27: a crawler opened 40 old return links; each paid date became "now".
  const paidDoc = { id: 'INV-5156', totalAmount: 43.5, paymentStatus: 'paid', status: 'تم التوصيل', paidAt: '2026-07-24T20:06:00Z', paymentUpdatedAt: '2026-07-24T20:06:00Z', paymentId: 'old' };

  it('opening the return link of a paid invoice again changes nothing', async () => {
    seed([...Array.from({ length: 129 }, (_, i) => invoice(5000 + i)), invoice(5156, { ...paidDoc })]);
    fire.docs.set('invoices/INV-5156', { ...paidDoc });
    const before = JSON.stringify([...fire.docs]);
    const page = await request(app).get('/api/payment-return/INV-5156/success').query(capturedPayment);
    await request(app).post('/api/payment-webhook/INV-5156').type('form').send(capturedPayment);
    await settle();
    expect(page.text).toContain('payment=success');
    expect(fire.docs.get('invoices/INV-5156')).toEqual(paidDoc);
    expect(JSON.stringify([...fire.docs])).toBe(before);
  });

  it('a crawler on a return link records nothing and the gateway is not asked', async () => {
    const before = JSON.stringify([...fire.docs]);
    const asked = (globalThis.fetch as any).mock.calls.length;
    const page = await request(app).get('/api/payment-return/INV-5156/success').query(capturedPayment)
      .set('User-Agent', 'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)').expect(200);
    await settle();
    expect(page.text).not.toContain('INV-5156');
    expect(page.headers['x-robots-tag']).toContain('noindex');
    expect((globalThis.fetch as any).mock.calls.length).toBe(asked);
    expect(JSON.stringify([...fire.docs])).toBe(before);
  });

  it('a first payment from the Instagram browser is still recorded, with its date', async () => {
    await request(app).get('/api/payment-return/INV-5156/success').query(capturedPayment)
      .set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0 (iPhone16,1; iOS 19_0; ar_KW)');
    await settle();
    expect(fire.docs.get('invoices/INV-5156')).toMatchObject({ paymentStatus: 'paid', paidAt: 'server-time' });
    expect((await invoiceNow('INV-5156')).paidAt).toBeTruthy();
  });

  it('leaves no unused parts behind, and the admin app can read what was saved', async () => {
    await request(app).post('/api/payment-webhook/INV-5156').type('form').send(capturedPayment);
    await settle();
    const base = fire.docs.get(`${ROOT}/shards/invoices`);
    const parts = [...fire.docs.keys()].filter((k) => k.includes('invoices__v2__')).map((k) => k.split('/').pop());
    expect(parts.sort()).toEqual([...base.partIds].sort());
    const text = base.partIds.map((id: string) => fire.docs.get(`${ROOT}/shards/${id}`).chunk).join('');
    expect(text.length).toBe(base.encodedLength);
    expect(JSON.parse(LZString.decompressFromBase64(text)!)).toHaveLength(130);
  });

  it('an order payment leaves the invoice history untouched', async () => {
    const before = JSON.stringify(fire.docs.get(`${ROOT}/shards/invoices`));
    gateway.third = { ...capturedPayment, track_id: 'third', reference: 'ORD-1', total_price: '5.000' };
    await request(app).post('/api/payment-webhook/ORD-1').type('form').send(gateway.third);
    await settle();
    expect((await stored('orders'))[0].paymentStatus).toBe('paid');
    expect(JSON.stringify(fire.docs.get(`${ROOT}/shards/invoices`))).toBe(before);
    expect(await stored()).toHaveLength(130);
  });

  it('saves nothing when part of the history cannot be read', async () => {
    const base = fire.docs.get(`${ROOT}/shards/invoices`);
    base.generation = 'other'; // manifest and parts disagree
    const before = JSON.stringify([...fire.docs].filter(([k]) => k.includes('/shards/')));
    await request(app).post('/api/payment-webhook/INV-5156').type('form').send(capturedPayment);
    await settle();
    expect(JSON.stringify([...fire.docs].filter(([k]) => k.includes('/shards/')))).toBe(before);
    // The invoice's own document still learns that it was paid.
    expect(fire.docs.get('invoices/INV-5156').paymentStatus).toBe('paid');
  });
});

describe('shared list storage', () => {
  it('refuses to drop invoices or to empty another list', () => {
    expect(() => assertNoHistoryLoss('invoices', [{ id: 'A' }, { id: 'B' }], [{ id: 'B' }])).toThrow(/A/);
    expect(() => assertNoHistoryLoss('customers', [{ id: 'A' }, { id: 'B' }], [])).toThrow();
    expect(() => assertNoHistoryLoss('orders', [{ id: 'A' }, { id: 'B' }], [{ id: 'B' }])).not.toThrow();
    expect(() => assertNoHistoryLoss('invoices', [{ id: 'A' }], [{ id: 'A' }, { id: 'B' }])).not.toThrow();
  });
  it('reads plain and compressed lists as before', async () => {
    const read = (d: any) => readShard('orders', async () => d);
    expect((await read({ orders: [{ id: 1 }] })).value).toEqual([{ id: 1 }]);
    expect((await read({ isCompressed: true, compressedData: LZString.compressToBase64('[{"id":2}]') })).value).toEqual([{ id: 2 }]);
    expect((await read(null)).exists).toBe(false);
    await expect(read({ __segmentedShard: true, partIds: [], partCount: 2 })).rejects.toThrow();
  });
});
