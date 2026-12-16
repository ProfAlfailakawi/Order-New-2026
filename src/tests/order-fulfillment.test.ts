import { describe, expect, it } from 'vitest';
import { canManageFulfillment, fulfillmentQueue, fulfillmentStage, nextFulfillmentStage } from '../lib/orderFulfillment';

describe('order fulfillment', () => {
  it('advances one step and stops at delivery', () => {
    expect(nextFulfillmentStage('paid')).toBe('preparing');
    expect(nextFulfillmentStage('preparing')).toBe('onTheWay');
    expect(nextFulfillmentStage('onTheWay')).toBe('delivered');
    expect(nextFulfillmentStage('delivered')).toBeNull();
  });
  it('rejects unpaid and cancelled records and preserves financial state', () => {
    expect(fulfillmentStage({ status: 'بانتظار الدفع' })).toBeNull();
    expect(fulfillmentStage({ status: 'ملغي', paymentStatus: 'paid', fulfillmentStage: 'preparing' })).toBeNull();
    expect(fulfillmentStage({ status: 'مدفوعة', paymentStatus: 'paid', fulfillmentStage: 'onTheWay' })).toBe('onTheWay');
    expect(fulfillmentQueue([{ id: '1', status: 'جديد' }], [{ id: '2', status: 'مدفوعة', createdAt: new Date().toISOString() }])).toEqual([{ id: '2', stage: 'paid' }]);
  });
  it('requires a verified admin identity for email-based management', () => {
    expect(canManageFulfillment({ email: 'volcanokw@gmail.com' })).toBe(false);
    expect(canManageFulfillment({ email: 'volcanokw@gmail.com', email_verified: true })).toBe(true);
    expect(canManageFulfillment({ role: 'kitchen' })).toBe(false);
    expect(canManageFulfillment({ admin: true })).toBe(true);
  });
});
