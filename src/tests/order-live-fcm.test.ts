import { describe, expect, it, vi } from 'vitest';
import { createOrderLiveFcmSender, orderFcmRegistrationIsRevoked, orderFcmTokenMatches, orderLiveFcmData, validOrderFcmToken } from '../lib/orderLiveFcm';
import type { OrderLiveState } from '../native/orderStatus';

const state = {
  headline: 'A private customer name', kind: 'qatya', stepLabel: 'Private server wording', done: 3, total: 8,
  others: 2, english: false, stage: 'qatya', zone: 'near', endsAt: 1_800_000_000,
  sharesPaid: 5, sharesTotal: 7,
} as OrderLiveState;
const token = 'x'.repeat(160);
const deviceKey = 'a'.repeat(32);

describe('Order Android Live FCM privacy projection', () => {
  it('sends only bounded state, action and the opaque order key', () => {
    const data = orderLiveFcmData('update', 'own_order_123', state, deviceKey)!;
    expect(data).toEqual({
      liveVersion: '1', liveAction: 'update', liveKind: 'order', liveKey: 'own_order_123', liveDeviceKey: deviceKey, liveStage: 'qatya',
      liveDone: '3', liveTotal: '8', liveOthers: '2', liveSharesPaid: '5', liveSharesTotal: '7',
      liveEnglish: '0', liveZone: 'near', liveEndsAt: '1800000000',
    });
    for (const forbidden of ['headline', 'stepLabel', 'ref', 'amount', 'address', 'name', 'contact']) expect(data).not.toHaveProperty(forbidden);
    expect(JSON.stringify(data)).not.toContain('Private');
  });

  it('rejects invalid order keys, stages and timestamps and clamps counts', () => {
    expect(orderLiveFcmData('start', 'name with spaces', state, deviceKey)).toBeNull();
    expect(orderLiveFcmData('start', 'id', state, 'not-a-device-key')).toBeNull();
    expect(orderLiveFcmData('start', 'id', { ...state, stage: 'unexpected' } as unknown as OrderLiveState, deviceKey)).toBeNull();
    const data = orderLiveFcmData('start', 'id', { ...state, done: 1e9, total: -3 } as OrderLiveState, deviceKey)!;
    expect(data.liveDone).toBe('1000');
    expect(data.liveTotal).toBe('0');
  });

  it('carries the server end action as an end so the device can stop only its own card', () => {
    expect(orderLiveFcmData('end', 'own_order_123', { ...state, stage: 'delivered' } as OrderLiveState, deviceKey)?.liveAction).toBe('end');
  });

  it('accepts opaque FCM tokens only within a strict bound', () => {
    expect(validOrderFcmToken(token)).toBe(true);
    expect(validOrderFcmToken('a'.repeat(79))).toBe(false);
    expect(validOrderFcmToken('a'.repeat(4097))).toBe(false);
    expect(validOrderFcmToken('f'.repeat(100) + ' ')).toBe(false);
    expect(orderFcmTokenMatches(token, token)).toBe(true);
    expect(orderFcmTokenMatches(token, 'y'.repeat(160))).toBe(false);
    expect(orderFcmTokenMatches(token, 'invalid')).toBe(false);
  });

  it('rejects only the exact registration session revoked by sign-out', () => {
    expect(orderFcmRegistrationIsRevoked(deviceKey, deviceKey)).toBe(true);
    expect(orderFcmRegistrationIsRevoked(deviceKey, 'b'.repeat(32))).toBe(false);
    expect(orderFcmRegistrationIsRevoked(deviceKey, 'invalid')).toBe(false);
  });

  it('fails closed by default and uses data-only FCM with bounded priority/TTL', async () => {
    const messages: any[] = [];
    const send = vi.fn(async (message: any) => { messages.push(message); return 'message-id'; });
    const disabled = createOrderLiveFcmSender({ enabled: () => false, messaging: () => ({ send }) });
    expect(await disabled.send(token, orderLiveFcmData('start', 'id', state, deviceKey)!, true)).toMatchObject({ skipped: true });
    expect(send).not.toHaveBeenCalled();
    const enabled = createOrderLiveFcmSender({ enabled: () => true, messaging: () => ({ send }) });
    expect(await enabled.send(token, orderLiveFcmData('start', 'id', state, deviceKey)!, true)).toEqual({ sent: true });
    const payload = messages[0];
    expect(payload.notification).toBeUndefined();
    expect(payload.data.liveAction).toBe('start');
    expect(payload.android).toEqual({ priority: 'high', ttl: 900000, collapseKey: 'order-live' });
  });
});
