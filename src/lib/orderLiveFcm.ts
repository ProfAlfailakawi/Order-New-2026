import type { OrderLiveState } from '../native/orderStatus';
import { timingSafeEqual } from 'node:crypto';

export type OrderLiveFcmAction = 'start' | 'update' | 'end';
export type OrderLiveFcmData = Record<string, string>;

const STAGES = new Set(['payment', 'paid', 'qatya', 'preparing', 'onTheWay', 'delivered', 'cancelled', 'failed']);

/** Data only: an allowlisted projection of one person's own order state. Never a name, reference, amount, address or server word. */
export function orderLiveFcmData(action: OrderLiveFcmAction, orderId: unknown, state: OrderLiveState, deviceKey: unknown): OrderLiveFcmData | null {
  const key = String(orderId || '');
  const binding = String(deviceKey || '');
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(key) || !/^[a-f0-9]{32}$/.test(binding) || !STAGES.has(String(state.stage))) return null;
  const bounded = (value: unknown, max: number) => String(Math.max(0, Math.min(max, Math.floor(Number(value) || 0))));
  const data: OrderLiveFcmData = {
    liveVersion: '1', liveAction: action, liveKind: 'order', liveKey: key, liveDeviceKey: binding,
    liveStage: String(state.stage), liveDone: bounded(state.done, 1000), liveTotal: bounded(state.total, 1000),
    liveOthers: bounded(state.others, 1000), liveSharesPaid: bounded(state.sharesPaid, 1000),
    liveSharesTotal: bounded(state.sharesTotal, 1000), liveEnglish: state.english ? '1' : '0',
  };
  if (state.zone === 'near' || state.zone === 'over') data.liveZone = state.zone;
  if (Number.isFinite(state.endsAt)) data.liveEndsAt = String(Math.floor(Number(state.endsAt)));
  return data;
}

export function validOrderFcmToken(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 80 && value.length <= 4096 && /^[A-Za-z0-9_:-]+$/.test(value);
}

export function orderFcmTokenMatches(stored: unknown, supplied: unknown): boolean {
  if (!validOrderFcmToken(stored) || !validOrderFcmToken(supplied)) return false;
  const left = Buffer.from(stored, 'utf8'), right = Buffer.from(supplied, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

/** A sign-out tombstone blocks an in-flight request from resurrecting that exact device session. */
export function orderFcmRegistrationIsRevoked(revoked: unknown, registrationId: unknown): boolean {
  return typeof registrationId === 'string' && /^[a-f0-9]{32}$/.test(registrationId) && revoked === registrationId;
}

export type OrderLiveFcmSendResult = { sent: boolean; dead?: boolean; skipped?: boolean; reason?: string };
type Messaging = { send: (message: any) => Promise<string> };

/** Fail-closed sender. Unit tests inject a fake; production remains off until ORDER_ANDROID_LIVE_FCM=1. */
export function createOrderLiveFcmSender(options: { enabled: () => boolean; messaging: () => Messaging | null }) {
  return {
    configured: () => options.enabled() && Boolean(options.messaging()),
    async send(token: string, data: OrderLiveFcmData, highPriority: boolean): Promise<OrderLiveFcmSendResult> {
      if (!options.enabled()) return { sent: false, skipped: true, reason: 'FCM_DISABLED' };
      if (!validOrderFcmToken(token)) return { sent: false, dead: true, reason: 'FCM_TOKEN_INVALID' };
      const messaging = options.messaging();
      if (!messaging) return { sent: false, skipped: true, reason: 'FCM_NOT_CONFIGURED' };
      try {
        await messaging.send({
          token,
          data,
          android: {
            priority: highPriority ? 'high' : 'normal',
            ttl: highPriority ? 15 * 60 * 1000 : 5 * 60 * 1000,
            collapseKey: 'order-live',
          },
        });
        return { sent: true };
      } catch (error: any) {
        const code = String(error?.code || '');
        const dead = code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token';
        return { sent: false, dead, reason: code || 'FCM_SEND_FAILED' };
      }
    },
  };
}
