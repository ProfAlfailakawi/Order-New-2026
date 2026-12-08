/**
 * Pure decisions for the order Live Activity's server pushes (used by server.ts; unit-tested).
 * Classification and wording come from src/native/orderStatus.ts, the same source the app's own
 * «طلباتي» screen (and so its local Live Activity updates) is built from.
 */
import LZString from 'lz-string';
import { isFinishedOrderKind, orderLiveState, orderStatusView, type OrderLiveState } from '../native/orderStatus';

/** At most this many activities (devices / split participants) may follow one order. */
export const MAX_LIVE_ACTIVITIES_PER_ORDER = 6;

/**
 * The array stored in an appData shard, or `null` when it could not be read (missing document data,
 * failed decompression, bad JSON, unexpected shape). Unlike `readArrayFromShardData` in server.ts,
 * a failed read is never reported as an empty list.
 */
export function readShardArrayStrict(key: string, shardData: any): any[] | null {
  if (!shardData || typeof shardData !== 'object') return null;
  if (shardData.isCompressed && shardData.compressedData) {
    const raw = String(shardData.compressedData || '');
    let decompressed = '';
    try { decompressed = LZString.decompressFromBase64(raw) || LZString.decompressFromUTF16(raw) || ''; } catch { return null; }
    if (!decompressed) return null;
    try {
      const parsed = JSON.parse(decompressed);
      if (Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed?.[key])) return parsed[key];
    } catch { /* fall through */ }
    return null;
  }
  if (Array.isArray(shardData[key])) return shardData[key];
  if (Array.isArray(shardData.items)) return shardData.items;
  return null;
}

/** A usable orders snapshot: read succeeded and it is not empty. Anything else must not drive pushes. */
export const isUsableOrdersRead = (orders: unknown): orders is any[] => Array.isArray(orders) && orders.length > 0;

const isDeletedOrder = (order: any) => order?.isDeleted === true || order?.deleted === true;

export type OrderLivePush = { event: 'update' | 'end'; state: OrderLiveState };

/**
 * What to push for one registered activity, or `null` for "push nothing".
 * - order not in the snapshot: nothing (it may be a partial or lagging read; the activity goes stale by its own stale date);
 * - order positively delivered / cancelled / failed, or soft-deleted by the restaurant: end;
 * - otherwise: update with the same state the app shows.
 */
export function planOrderLivePush(order: any | undefined | null, language: unknown, others: number): OrderLivePush | null {
  if (!order) return null;
  const english = language === 'en';
  if (isDeletedOrder(order)) {
    return { event: 'end', state: { headline: english ? 'Cancelled' : 'ملغي', kind: 'cancelled', stepLabel: '', done: 0, total: 0, others: 0, english } };
  }
  const state = orderLiveState(order, others, english);
  if (isFinishedOrderKind(state.kind)) return { event: 'end', state: { ...state, others: 0 } };
  return { event: 'update', state };
}

/** The 8-digit phones that own an order: the customer and every split / roulette participant (as /api/track-orders matches). */
export function orderOwnerPhones(order: any, cleanPhone: (value: unknown) => string): string[] {
  const phones = new Set<string>();
  const owner = cleanPhone(order?.customerPhone || order?.phone || order?.address?.phone || '');
  if (owner) phones.add(owner);
  const lists = [order?.splitPayments, order?.splitParticipants];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const participant of list) {
      const phone = cleanPhone(participant?.phone || '');
      if (phone) phones.add(phone);
    }
  }
  return [...phones];
}

/**
 * For every owner key (the server uses a phone hash), the ids of that person's orders that are still
 * active (not delivered, cancelled, failed or deleted): the same set the app counts `others` from.
 */
export function activeOrderIdsByOwner(
  orders: any[],
  cleanPhone: (value: unknown) => string,
  ownerKey: (phone: string) => string,
): Map<string, Set<string>> {
  const byOwner = new Map<string, Set<string>>();
  for (const order of Array.isArray(orders) ? orders : []) {
    const id = String(order?.id || '');
    if (!id || isDeletedOrder(order)) continue;
    if (isFinishedOrderKind(orderStatusView(order).kind)) continue;
    for (const phone of orderOwnerPhones(order, cleanPhone)) {
      const key = ownerKey(phone);
      let set = byOwner.get(key);
      if (!set) byOwner.set(key, (set = new Set()));
      set.add(id);
    }
  }
  return byOwner;
}

/** Other active orders of the same person, besides `orderId`. */
export function otherActiveOrders(active: Set<string> | undefined, orderId: string): number {
  if (!active) return 0;
  return Math.max(0, active.size - (active.has(orderId) ? 1 : 0));
}

/** HTTP answer for a failed registration. One answer covers unknown order, wrong phone and deleted order. */
export function liveActivityRegistrationFailure(reason: string): { status: number; error: string } {
  if (reason === 'ORDER_NOT_FOUND') return { status: 403, error: 'Order not available' };
  if (reason === 'INVALID_REGISTRATION') return { status: 400, error: 'Invalid registration' };
  if (reason === 'TOO_MANY_REGISTRATIONS') return { status: 429, error: 'Too many registrations' };
  return { status: 503, error: 'Live Activity registration unavailable' };
}
