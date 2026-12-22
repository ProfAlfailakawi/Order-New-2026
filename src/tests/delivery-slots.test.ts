import { describe, expect, it } from 'vitest';
import { deliverySlots, deliveryTimeText, readDeliverySlot } from '../lib/deliverySlots';
import { fulfillmentQueue } from '../lib/orderFulfillment';
import { appointmentSeconds } from '../native/orderStatus';

const at = (text: string) => Date.parse(`${text}:00+03:00`);
const hours = (open: string, close: string, enabled = true) => ({ enabled, open, close });
const week = (day: any) => Object.fromEntries(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map((d) => [d, day]));
const noonToEleven = { openingHours: week(hours('12:00', '23:30')) };
const TUESDAY = at('2026-12-22T14:10');

describe('times a customer may ask for', () => {
  it('starts after the time cooking needs and stays inside the working hours of two days', () => {
    const slots = deliverySlots(noonToEleven, TUESDAY);
    expect(slots[0]).toEqual({ value: '2026-12-22T16:00', day: 'today', label: '4:00 م' });
    expect(slots.filter((s) => s.day === 'today').at(-1)!.value).toBe('2026-12-22T23:00');
    expect(slots.filter((s) => s.day === 'tomorrow').map((s) => s.value)).toEqual(
      Array.from({ length: 23 }, (_, i) => `2026-12-23T${String(12 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`),
    );
  });

  it('leaves out a day off, and keeps a shift that runs past midnight', () => {
    expect(deliverySlots({ openingHours: { ...week(hours('12:00', '23:30')), wednesday: hours('12:00', '23:30', false) } }, TUESDAY).some((s) => s.day === 'tomorrow')).toBe(false);
    const late = deliverySlots({ openingHours: week(hours('17:00', '02:00')) }, TUESDAY).map((s) => s.value);
    expect(late).toContain('2026-12-23T01:30');
    expect(late).not.toContain('2026-12-23T02:00');
  });

  it('every time it offers is accepted when it is sent', () => {
    for (const store of [noonToEleven, { openingHours: week(hours('17:00', '02:00')) }, undefined, {}]) {
      for (const slot of deliverySlots(store, TUESDAY)) {
        expect(readDeliverySlot(slot.value, store, TUESDAY)).toEqual({ deliveryDate: slot.value.slice(0, 10), deliveryTime: slot.value.slice(11) });
        // The form took half an hour to fill in.
        expect(readDeliverySlot(slot.value, store, TUESDAY + 30 * 60_000)).not.toBe('unavailable');
      }
    }
  });
});

describe('the time that arrives with the order', () => {
  it('nothing chosen leaves the order as it always was', () => {
    for (const none of [undefined, null, '']) expect(readDeliverySlot(none, noonToEleven, TUESDAY)).toBeNull();
  });

  it('refuses a time that has passed, is too far, is outside the hours, or is not a time', () => {
    for (const bad of ['2026-12-22T14:30', '2026-12-21T18:00', '2026-12-24T18:00', '2026-12-23T03:00', '2026-02-31T18:00', '2026-12-22T18:07', 'الحين', { a: 1 }, 5]) {
      expect(readDeliverySlot(bad, noonToEleven, TUESDAY), String(bad)).toBe('unavailable');
    }
  });

  it('is read the same way by the tracking page, the kitchen and the live card', () => {
    const order = { id: 'ORD-1', paymentStatus: 'paid', status: 'تم الدفع', createdAt: new Date().toISOString(), deliveryDate: '2026-12-22', deliveryTime: '19:30' };
    expect(deliveryTimeText(order)).toBe('الثلاثاء 22/12 · 7:30 م');
    expect(fulfillmentQueue([order], [])).toEqual([{ id: 'ORD-1', stage: 'paid', deliverAt: 'الثلاثاء 22/12 · 7:30 م' }]);
    expect(appointmentSeconds(order)).toBe(at('2026-12-22T19:30') / 1000);
    expect(deliveryTimeText({ deliveryDate: '2026-12-22' })).toBe('');
  });
});
