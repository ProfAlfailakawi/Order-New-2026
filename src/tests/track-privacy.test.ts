import { describe, expect, it } from 'vitest';
import { TrackLookupBudget, isAwaitingPayment, limitTrackedOrder, openedByCompleteReference } from '../lib/trackPrivacy';

const ID = 'ORD-1700000000000-AB12';
const order = {
  id: ID,
  linkedInvoiceId: ID,
  invoiceId: 'INV-5148',
  customerName: 'أحمد سالم الكندري',
  customerPhone: '99887766',
  customerId: 'c-1',
  address: { region: 'الرميثية', block: '4', street: '5', building: '6', phone: '99887766' },
  notes: 'اتصل على 99887766',
  status: 'تم الدفع',
  paymentStatus: 'paid',
  paymentUrl: 'https://pay.example/abc',
  paymentId: 'P-1',
  loyaltyPoints: 40,
  total: 12,
  deliveryFee: 1,
  createdAt: '2026-10-01T10:00:00.000Z',
  items: [{ name: 'مجبوس', quantity: 1, price: 11, itemNotes: 'لأم سالم 66554433', selectedAddons: [{ name: 'دقوس', price: 0.5 }] }],
  splitPayments: [{ id: 's1', name: 'سالم', phone: '66554433', amount: 6, status: 'paid', paymentId: 'P-2', paymentUrl: 'https://pay.example/s1' }],
  splitParticipants: [{ name: 'سالم', phone: '66554433' }],
};

const PRIVATE = ['99887766', '66554433', 'الكندري', 'pay.example', 'P-1', 'P-2', 'c-1', 'loyaltyPoints', '"street"', '"block"', '"building"'];
const expectNothingPrivate = (record: any) => {
  const text = JSON.stringify(record);
  for (const value of PRIVATE) expect(text, value).not.toContain(value);
};

describe('tracking an order without its phone number', () => {
  it('a short number shows how the order is doing, and nothing else', () => {
    for (const asked of ['AB12', 'INV-5148', '5148', 'ORD-AB12']) {
      const seen = limitTrackedOrder(order, asked);
      expect(seen).toMatchObject({ id: ID, invoiceId: 'INV-5148', status: 'تم الدفع', paymentStatus: 'paid', limitedView: true, items: [] });
      expect(seen.total).toBeUndefined();
      expect(seen.customerName).toBeUndefined();
      expect(seen.address).toBeUndefined();
      expect(seen.splitPayments).toBeUndefined();
      expectNothingPrivate(seen);
    }
  });

  it('the complete reference adds the dishes, the amounts and who shares the bill', () => {
    const seen = limitTrackedOrder(order, ID.toLowerCase());
    expect(seen).toMatchObject({ total: 12, deliveryFee: 1, customerName: 'أحمد', address: 'الرميثية', limitedView: true });
    expect(seen.items).toEqual([{ name: 'مجبوس', quantity: 1, price: 11, selectedAddons: [{ name: 'دقوس', price: 0.5 }] }]);
    expect(seen.splitPayments).toEqual([{ id: 's1', name: 'سالم', amount: 6, status: 'paid' }]);
    expect(seen.splitParticipants).toEqual([{ name: 'سالم' }]);
    expectNothingPrivate(seen);
  });

  it('an order still to be paid keeps its amount, so paying again asks for the right sum', () => {
    const unpaid = { ...order, status: 'بانتظار الدفع', paymentStatus: 'pending' };
    const seen = limitTrackedOrder(unpaid, 'INV-5148');
    expect(seen.total).toBe(12);
    expect(seen.items).toHaveLength(1);
    expect(seen.splitPayments).toEqual([{ id: 's1', amount: 6, status: 'paid' }]);
    expect(seen.splitParticipants).toBeUndefined();
    expect(seen.address).toBeUndefined();
    expectNothingPrivate(seen);
  });

  it('a field nobody thought of stays private', () => {
    const seen = limitTrackedOrder({ ...order, secretNote: 'خاص', deliveryInfo: { zoneName: 'الرميثية', driverPhone: '55443322' } }, ID);
    expect(JSON.stringify(seen)).not.toContain('خاص');
    expect(JSON.stringify(seen)).not.toContain('55443322');
  });

  it('never changes the stored record', () => {
    const before = JSON.stringify(order);
    limitTrackedOrder(order, ID);
    limitTrackedOrder(order, 'AB12');
    expect(JSON.stringify(order)).toBe(before);
  });

  it('knows a complete reference from a number that can be counted up to', () => {
    expect(openedByCompleteReference(order, `#${ID}`)).toBe(true);
    expect(openedByCompleteReference(order, `${ID}-S-123`)).toBe(true);
    for (const asked of ['AB12', 'INV-5148', '', undefined, 'ORD-1700000000001-CD34']) expect(openedByCompleteReference(order, asked)).toBe(false);
  });

  it('knows when an order still waits for its payment', () => {
    expect(isAwaitingPayment({ status: 'بانتظار الدفع' })).toBe(true);
    expect(isAwaitingPayment({ status: 'فشل الدفع', paymentStatus: 'failed' })).toBe(true);
    expect(isAwaitingPayment({ status: 'قيد تجميع القطية', paymentStatus: 'partial' })).toBe(true);
    for (const done of [{ paymentStatus: 'paid' }, { status: 'تم الدفع' }, { status: 'تم التوصيل', paymentStatus: 'pending' }, { status: 'ملغي' }]) {
      expect(isAwaitingPayment(done)).toBe(false);
    }
  });
});

describe('how many orders one visitor may ask about', () => {
  const visitor = (n: number, address = 'edge') => ({ address, pair: `${address}|10.0.0.${n}` });

  it('a page that asks about the same order all evening is never refused', () => {
    const budget = new TrackLookupBudget();
    for (let i = 0; i < 5000; i += 1) expect(budget.allows(visitor(1), `|${ID}`)).toBe(true);
  });

  it('trying one number after another stops, without stopping anyone else', () => {
    const budget = new TrackLookupBudget();
    expect(budget.allows(visitor(1), `|${ID}`)).toBe(true);
    const answers = Array.from({ length: 100 }, (_, i) => budget.allows(visitor(1), `|INV-${5000 + i}`));
    expect(answers.filter(Boolean)).toHaveLength(59);
    expect(budget.allows(visitor(1), `|${ID}`)).toBe(true);
    expect(budget.allows(visitor(2), '|INV-5148')).toBe(true);
  });

  it('changing the visitor does not get around the limit on the address', () => {
    const budget = new TrackLookupBudget();
    const answers = Array.from({ length: 900 }, (_, i) => budget.allows(visitor(i), `|INV-${i}`));
    expect(answers.filter(Boolean)).toHaveLength(600);
    expect(budget.allows(visitor(1, 'another-edge'), '|INV-1')).toBe(true);
  });
});
