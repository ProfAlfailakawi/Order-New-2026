import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import axios from 'axios';
import { app, startServer } from '../../server';
import { shouldRejectPaymentAmount, PAYMENT_AMOUNT_MISMATCH_MESSAGE } from '../lib/paymentAmountCheck';

const DATA = vi.hoisted(() => ({
  products: [],
  settings: { deliveryFee: 0 },
  zones: [],
  customers: [],
  squads: [],
  orders: [
    { id: 'ORD-1700000000200-AAAA', customerName: 'A', status: 'بانتظار الدفع', items: [], total: 12.5, createdAt: '2026-12-01T10:00:00.000Z' },
    { id: 'ORD-1700000000201-PAID', customerName: 'P', status: 'تم الدفع بنجاح', paymentStatus: 'paid', items: [], total: 12.5, createdAt: '2026-12-01T10:00:00.000Z' },
    { id: 'ORD-1700000000202-NOTO', customerName: 'N', status: 'بانتظار الدفع', items: [], createdAt: '2026-12-01T10:00:00.000Z' },
    { id: 'ORD-1700000000203-SPLT', customerName: 'S', status: 'بانتظار الدفع', items: [], total: 20, splitType: 'traditional',
      splitPayments: [{ id: 'S-1', amount: 5, status: 'paid', phone: '99001133' }], createdAt: '2026-12-01T10:00:00.000Z' },
  ],
  invoices: [
    { id: 'INV-1700000000300-BBBB', customerName: 'I', status: 'بانتظار الدفع', items: [], total: 8, createdAt: '2026-12-01T10:00:00.000Z' },
  ],
}));

vi.mock('firebase-admin', () => {
  const verifyIdToken = vi.fn();
  return {
    default: {
      auth: () => ({ verifyIdToken }),
      apps: { length: 1 },
      app: () => ({}),
      firestore: { FieldValue: { serverTimestamp: vi.fn() } },
    },
  };
});

vi.mock('firebase/firestore', async (importOriginal) => {
  const snapshot = () => ({ exists: () => true, data: () => JSON.parse(JSON.stringify(DATA)) });
  return {
    ...(await importOriginal<any>()),
    getDoc: vi.fn().mockImplementation(async () => snapshot()),
    getDocs: vi.fn().mockResolvedValue({ docs: [] }),
    collection: vi.fn(),
    doc: vi.fn(),
    setDoc: vi.fn(),
    updateDoc: vi.fn(),
    addDoc: vi.fn(),
    runTransaction: vi.fn().mockImplementation(async (_db: any, callback: any) =>
      callback({ get: vi.fn().mockResolvedValue(snapshot()), set: vi.fn(), update: vi.fn() }),
    ),
  };
});

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn().mockReturnValue({
    collection: vi.fn().mockReturnThis(),
    doc: vi.fn().mockReturnThis(),
    get: vi.fn().mockResolvedValue({ exists: false, data: () => ({}) }),
  }),
}));

describe('shouldRejectPaymentAmount (pure rule)', () => {
  it('matching amount passes, including rounding noise', () => {
    expect(shouldRejectPaymentAmount({ total: 12.5 }, 12.5)).toBe(false);
    expect(shouldRejectPaymentAmount({ total: 12.5 }, '12.500')).toBe(false);
    expect(shouldRejectPaymentAmount({ total: 12.5 }, 12.4995)).toBe(false);
  });
  it('a lower amount is refused', () => {
    expect(shouldRejectPaymentAmount({ total: 12.5 }, 0.001)).toBe(true);
    expect(shouldRejectPaymentAmount({ total: 12.5 }, 12.498)).toBe(true);
    expect(shouldRejectPaymentAmount({ total: 12.5 }, 'abc')).toBe(true);
  });
  it('no trusted stored total means pass-through', () => {
    expect(shouldRejectPaymentAmount({}, 1)).toBe(false);
    expect(shouldRejectPaymentAmount({ total: 0 }, 5)).toBe(false);
    expect(shouldRejectPaymentAmount({ total: 'x' }, 5)).toBe(false);
    expect(shouldRejectPaymentAmount(undefined, 5)).toBe(false);
  });
  it('split / part-paid records are left alone', () => {
    expect(shouldRejectPaymentAmount({ total: 20, splitType: 'traditional' }, 5)).toBe(false);
    expect(shouldRejectPaymentAmount({ total: 20, splitPayments: [{ amount: 5 }] }, 5)).toBe(false);
    expect(shouldRejectPaymentAmount({ total: 20, paidAmount: 5 }, 15)).toBe(false);
  });
  it('a higher amount is left as before', () => {
    expect(shouldRejectPaymentAmount({ total: 12.5 }, 15)).toBe(false);
  });
});

describe('/api/create-payment amount check (server wiring)', () => {
  let post: any;
  beforeAll(async () => {
    process.env.UPAYMENTS_API_KEY = 'test_key_for_unit_tests';
    await startServer();
  });
  afterEach(() => vi.restoreAllMocks());

  const gatewayOk = () =>
    vi.spyOn(axios, 'post').mockResolvedValue({ data: { status: true, data: { link: 'https://pay.example/x' } } } as any);
  const pay = (body: any) => request(app).post('/api/create-payment').send(body);

  it('matching amount reaches the gateway with the same payload shape', async () => {
    post = gatewayOk();
    const res = await pay({ amount: 12.5, orderId: 'ORD-1700000000200-AAAA', customerName: 'A', customerMobile: '99001122' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ paymentLink: 'https://pay.example/x' });
    const sent = JSON.parse(post.mock.calls[0][1]);
    expect(sent.order.amount).toBe(12.5);
    expect(sent.paymentGateway).toEqual({ src: 'knet' });
    expect(sent.reference).toEqual({ id: 'ORD-1700000000200-AAAA' });
  });

  it('a lower amount is refused with 400 and never reaches the gateway', async () => {
    post = gatewayOk();
    const res = await pay({ amount: 0.001, orderId: 'ORD-1700000000200-AAAA' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(PAYMENT_AMOUNT_MISMATCH_MESSAGE);
    expect(post).not.toHaveBeenCalled();
  });

  it('a record without a stored total passes unchanged', async () => {
    post = gatewayOk();
    const res = await pay({ amount: 3, orderId: 'ORD-1700000000202-NOTO' });
    expect(res.status).toBe(200);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('an unknown order id passes unchanged (no stored total to compare)', async () => {
    post = gatewayOk();
    const res = await pay({ amount: 3, orderId: 'ORD-DOES-NOT-EXIST' });
    expect(res.status).toBe(200);
  });

  it('invoices are checked with the same rule', async () => {
    post = gatewayOk();
    const bad = await pay({ amount: 1, orderId: 'INV-1700000000300-BBBB' });
    expect(bad.status).toBe(400);
    const good = await pay({ amount: 8, orderId: 'INV-1700000000300-BBBB' });
    expect(good.status).toBe(200);
  });

  it('an already-paid order keeps the existing message (checked first)', async () => {
    post = gatewayOk();
    const res = await pay({ amount: 0.001, orderId: 'ORD-1700000000201-PAID' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('هذا الطلب/الفاتورة مدفوع بالفعل');
  });

  it('split orders are not affected on create-payment', async () => {
    post = gatewayOk();
    const res = await pay({ amount: 5, orderId: 'ORD-1700000000203-SPLT' });
    expect(res.status).toBe(200);
  });

  it('create-split-payment behaves as before (over-remaining still refused, valid part accepted)', async () => {
    post = gatewayOk();
    const over = await request(app).post('/api/create-split-payment')
      .send({ orderId: 'ORD-1700000000203-SPLT', name: 'x', amount: 16, customerMobile: '99001144' });
    expect(over.status).toBe(400);
    expect(over.body.error).toBe('المبلغ يتجاوز المتبقي من الفاتورة');
    const ok = await request(app).post('/api/create-split-payment')
      .send({ orderId: 'ORD-1700000000203-SPLT', name: 'x', amount: 5, customerMobile: '99001144' });
    expect(ok.status).not.toBe(400);
  });
});
