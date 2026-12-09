/**
 * Pure decisions for the order Live Activity's server pushes (used by server.ts; unit-tested).
 * Classification and wording come from src/native/orderStatus.ts, the same source the app's own
 * «طلباتي» screen (and so its local Live Activity updates) is built from.
 */
import LZString from 'lz-string';
import { isFinishedOrderKind, orderLiveState, orderStatusView, type OrderLiveState } from '../native/orderStatus';

/** At most this many activities (devices of the customer and of every قطية participant) may follow one order. */
export const MAX_LIVE_ACTIVITIES_PER_ORDER = 20;

/**
 * The array stored in an appData shard, or `null` when it could not be read (missing document data,
 * failed decompression, bad JSON, unexpected shape). Unlike `readArrayFromShardData` in server.ts,
 * a failed read is never reported as an empty list.
 */
export function readShardArrayStrict(key: string, shardData: any): any[] | null {
  if (!shardData || typeof shardData !== 'object') return null;
  if (shardData.isCompressed && shardData.compressedData) {
    const raw = String(shardData.compressedData || '');
    let decompressed: string;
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
 * - order not in the snapshot: nothing here (see `trackMissingOrder` for an order that has really left the data);
 * - order positively delivered / cancelled / failed, or soft-deleted by the restaurant: end;
 * - otherwise: update with the same state the app shows.
 */
export function planOrderLivePush(order: any | undefined | null, language: unknown, others: number): OrderLivePush | null {
  if (!order) return null;
  const english = language === 'en';
  if (isDeletedOrder(order)) return removedOrderPush(language);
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
export function liveActivityRegistrationFailure(reason: string): { status: number; error: string; code?: string; retryAfter?: number } {
  if (reason === 'ORDER_NOT_FOUND') return { status: 403, error: 'Order not available' };
  if (reason === 'INVALID_REGISTRATION') return { status: 400, error: 'Invalid registration' };
  // The order already has its full set of followers: asking again cannot succeed, so this is not a 429.
  if (reason === 'TOO_MANY_REGISTRATIONS') return { status: 409, error: 'Too many registrations', code: 'LIVE_ACTIVITY_CAP' };
  if (reason === 'TOO_MANY_ATTEMPTS') return { status: 429, error: 'Too many requests', retryAfter: LIVE_ACTIVITY_WINDOW_MS / 1000 };
  return { status: 503, error: 'Live Activity registration unavailable' };
}

// MARK: - Throttling

/** One window for every Live Activity limit; the iOS app waits this long after a 429 (`OrderLiveRetry.throttledCooldown`). */
export const LIVE_ACTIVITY_WINDOW_MS = 10 * 60 * 1000;

/**
 * Rate-limit keys for a caller, derived the same way whether or not a proxy sidecar sits in front of Node.
 * The chain is X-Forwarded-For followed by the socket peer. Hops added inside Google's network after the front end
 * (a sidecar appending 127.0.0.1 / a private address, or a private socket peer) are dropped from the end. What is left
 * ends with the hop Cloud Run's front end appended, which a caller cannot forge:
 * - direct call to the run.app URL: `[...anything the caller sent], client`;
 * - through the Firebase Hosting rewrite (`/api/**`): `[...anything the caller sent], client, hosting-edge`.
 *
 * `address` is that last public hop alone. It is the ONLY key the caller-level limits may use: on a direct call the
 * hop before it is caller-written, so a key that includes it could be refreshed per request with a random header.
 * `pair` adds the hop before it (the real client behind Hosting) and is only ever used as an extra, finer bucket on top
 * of an `address` limit, never instead of one. Neither key can be pointed at another caller's bucket.
 */
export function orderLiveClientKeys(socketAddress: string, forwardedFor: unknown, normalize: (ip: string) => string = (ip) => ip): { address: string; pair: string } {
  const hops = String(Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor || '')
    .split(',').map(cleanHop).filter(Boolean);
  const chain = [...hops, cleanHop(socketAddress)].filter(Boolean);
  while (chain.length > 1 && isInternalAddress(chain[chain.length - 1])) chain.pop();
  const lastHop = chain[chain.length - 1] || '-';
  const previous = chain.length >= 2 ? chain[chain.length - 2] : '';
  const address = isIpAddress(lastHop) ? normalize(lastHop) : lastHop;
  return { address, pair: `${isIpAddress(previous) ? normalize(previous) : '-'}|${address}` };
}

const cleanHop = (hop: unknown) => String(hop || '').trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');

const isIpAddress = (text: string) =>
  /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(text) ||
  (text.length <= 45 && text.includes(':') && /^[0-9a-f:.]+$/.test(text));

/** Loopback, private, link-local and shared (100.64/10) addresses: never a client seen from the internet. */
const isInternalAddress = (ip: string) =>
  /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) ||
  ip === '::1' || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip) || !isIpAddress(ip);

/** A small fixed-window counter kept in memory (per instance). */
export class WindowBudget {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  constructor(readonly max: number, readonly windowMs: number = LIVE_ACTIVITY_WINDOW_MS, private readonly maxKeys = 20000) {}
  private entry(key: string, now: number) {
    const found = this.hits.get(key);
    if (found && found.resetAt > now) return found;
    if (found) this.hits.delete(key);
    return undefined;
  }
  exhausted(key: string, now = Date.now()): boolean { return (this.entry(key, now)?.count ?? 0) >= this.max; }
  spend(key: string, now = Date.now()): void {
    const found = this.entry(key, now);
    if (found) { found.count += 1; return; }
    if (this.hits.size >= this.maxKeys) {
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
      // Still full: forget the oldest windows only (a Map iterates in insertion order), never every counter at once.
      for (const k of this.hits.keys()) {
        if (this.hits.size < this.maxKeys) break;
        this.hits.delete(k);
      }
    }
    this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
  }
}

// MARK: - An order that has really left the data

/** The record of the same order among the invoices (a paid order is moved there by the admin's "pay" action). */
export function findLiveRecord(records: any[] | null | undefined, orderId: string): any | undefined {
  if (!orderId || !Array.isArray(records)) return undefined;
  return records.find((r: any) => String(r?.id || '') === orderId) ?? records.find((r: any) => String(r?.invoiceId || '') === orderId);
}

export const MISSING_READS_BEFORE_END = 3;
export const MISSING_MIN_MS = 3 * 60 * 1000;
export const MISSING_READ_SPACING_MS = 30 * 1000;

export type MissingTrack = { missingReads: number; missingSince: number; missingAt: number };

/**
 * Called only after a SUCCESSFUL, non-empty read in which the order is in neither the orders nor the invoices.
 * Reads closer than `MISSING_READ_SPACING_MS` to the last counted one are not counted (a burst of snapshots is one
 * observation). The activity is ended once the order has been absent in `MISSING_READS_BEFORE_END` counted reads in a
 * row spanning at least `MISSING_MIN_MS`. Finding the order again resets the count (the caller clears these fields).
 */
export function trackMissingOrder(previous: Partial<MissingTrack> | undefined, now: number): MissingTrack & { counted: boolean; end: boolean } {
  const reads = Math.max(0, Number(previous?.missingReads) || 0);
  const since = Number(previous?.missingSince) || 0;
  const at = Number(previous?.missingAt) || 0;
  if (reads === 0 || !since) return { missingReads: 1, missingSince: now, missingAt: now, counted: true, end: false };
  const counted = now - at >= MISSING_READ_SPACING_MS;
  const next = counted ? reads + 1 : reads;
  return {
    missingReads: next, missingSince: since, missingAt: counted ? now : at, counted,
    end: next >= MISSING_READS_BEFORE_END && now - since >= MISSING_MIN_MS,
  };
}

/** The end push for an order that has positively left the data: removed from the Lock Screen at once. */
export const removedOrderPush = (language: unknown): OrderLivePush => {
  const english = language === 'en';
  return { event: 'end', state: { headline: english ? 'Cancelled' : 'ملغي', kind: 'cancelled', stepLabel: '', done: 0, total: 0, others: 0, english } };
};
