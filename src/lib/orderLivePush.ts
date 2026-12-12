/**
 * Pure decisions for the order Live Activity's server pushes (used by server.ts; unit-tested).
 * Classification and wording come from src/native/orderStatus.ts, the same source the app's own
 * «طلباتي» screen (and so its local Live Activity updates) is built from.
 */
import LZString from 'lz-string';
import { QATYA_NEAR_MS, isFinishedOrderKind, orderLiveState, orderStatusView, type LiveStateOptions, type OrderLiveStage, type OrderLiveState } from '../native/orderStatus';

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
export function planOrderLivePush(order: any | undefined | null, language: unknown, others: number, options: LiveStateOptions = {}): OrderLivePush | null {
  if (!order) return null;
  const english = language === 'en';
  if (isDeletedOrder(order)) return removedOrderPush(language);
  const state = orderLiveState(order, others, english, options);
  if (isFinishedOrderKind(state.kind)) return { event: 'end', state: { ...state, others: 0 } };
  // A share collection whose time passed does not sit on screen until the 8 hour cap: the card ends (with a short linger, see
  // `liveActivityAps`). If the order is paid afterwards its stage changes and the app or the next start brings its card back.
  if (state.zone === 'over' && state.stage === 'qatya') return { event: 'end', state: { ...state, others: 0 } };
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
  return { event: 'end', state: { headline: english ? 'Cancelled' : 'ملغي', kind: 'cancelled', stepLabel: '', done: 0, total: 0, others: 0, english, stage: 'cancelled' } };
};

// MARK: - Delivery decisions (when, how urgently, and with what alert)

/** The card goes «possibly out of date» this long after a push (`OrderLive.staleAfter` in the app). */
export const LIVE_STALE_AFTER_MS = 45 * 60 * 1000;
/** An unchanged card is sent again after this long, so its stale date keeps moving. */
export const LIVE_HEARTBEAT_AFTER_MS = 20 * 60 * 1000;
/** ActivityKit ends an activity after eight hours; nothing is refreshed past that. */
export const LIVE_ACTIVITY_MAX_MS = 8 * 60 * 60 * 1000;
export const LIVE_DELIVERED_LINGER_S = 15 * 60;
/** The share collection's card goes stale this long after its time, if nothing newer reached it. */
export const QATYA_STALE_GRACE_S = 10;
/** How long the «time is up» card stays after it ended (the server may still be about to sweep the order). */
export const QATYA_OVER_LINGER_S = 10 * 60;

/** Higher wins the Dynamic Island and the top of the Lock Screen when several cards are up. */
export function liveRelevance(state: Pick<OrderLiveState, 'stage'> & Partial<Pick<OrderLiveState, 'zone'>>): number {
  const score: Partial<Record<OrderLiveStage, number>> = { onTheWay: 100, delivered: 90, preparing: 75, paid: 60, qatya: 50, payment: 30 };
  // The last quarter of an hour of a share collection is the one thing that ends soonest: it rises above everything but the road.
  if (state.stage === 'qatya' && state.zone === 'near') return 95;
  return score[state.stage ?? 'payment'] ?? 10;
}

export type LiveAlert = { title: string; body: string };

/** Only the three decisive moments: the order left for the road, it arrived, and the last quarter of an hour of a share collection. No number, name, amount or address. */
export function liveAlert(stage: OrderLiveStage | undefined, english: boolean, zone?: 'near' | 'over'): LiveAlert | undefined {
  if (stage === 'qatya' && zone === 'near') return english ? { title: 'Shares close in 15 minutes', body: 'Open to follow.' } : { title: 'باقي ربع ساعة على القطّية', body: 'افتح لتتابع.' };
  if (stage === 'onTheWay') return english ? { title: 'Your order is on the way', body: 'It has left for delivery.' } : { title: 'طلبك خرج للتوصيل', body: 'المندوب بالطريق.' };
  if (stage === 'delivered') return english ? { title: 'Your order arrived', body: 'Enjoy your meal.' } : { title: 'وصل طلبك', body: 'بالعافية.' };
  return undefined;
}

export type LivePushRecord = { lastPushHash?: string | null; lastPushAt?: string | null; lastStage?: string | null; lastKind?: string | null; lastZone?: string | null; createdAt?: string | null };
export type LivePushDecision = { priority: 5 | 10; heartbeat: boolean; alert?: LiveAlert };

/**
 * Whether to send `plan` now. A changed state goes at once (priority 10 only when the stage or the kind moved);
 * an unchanged one is repeated at priority 5 before its stale date, for as long as the card can still be alive.
 */
export function decideLivePush(record: LivePushRecord, plan: OrderLivePush, hash: string, now = Date.now()): LivePushDecision | null {
  if (record.lastPushHash === hash) {
    if (plan.event !== 'update') return null;
    const last = Date.parse(String(record.lastPushAt || ''));
    const born = Date.parse(String(record.createdAt || ''));
    if (!Number.isFinite(last) || now - last < LIVE_HEARTBEAT_AFTER_MS) return null;
    if (Number.isFinite(born) && now - born > LIVE_ACTIVITY_MAX_MS) return null;
    return { priority: 5, heartbeat: true };
  }
  const stage = plan.state.stage;
  const zone = plan.state.zone ?? null;
  // Entering the last quarter hour is decisive (priority 10); the time passing only rewrites the card, at priority 5.
  const enteredNear = zone === 'near' && (record.lastZone ?? null) !== 'near';
  const moved = (record.lastStage ?? null) !== (stage ?? null) || (record.lastKind ?? null) !== plan.state.kind || enteredNear;
  const important = plan.event === 'end' || moved;
  // No alert for a card whose stage was never recorded: the person has just seen it in the app. Entering the last quarter
  // hour of a share collection is the only change inside one stage that makes a sound, and only once (`near` never repeats).
  const stageAlert = record.lastStage && record.lastStage !== stage ? liveAlert(stage, plan.state.english) : undefined;
  // One sound only for who it concerns: not for a person whose own share is already paid.
  const zoneAlert = record.lastStage && stage === 'qatya' && zone === 'near' && (record.lastZone ?? null) !== 'near' && plan.event === 'update' && plan.state.myShare !== 'paid'
    ? liveAlert(stage, plan.state.english, 'near') : undefined;
  const alert = stageAlert ?? zoneAlert;
  return { priority: important ? 10 : 5, heartbeat: false, ...(alert ? { alert } : {}) };
}

/**
 * The next time the server must run for a card that counts down: the start of the last quarter hour and a few seconds
 * after the end. One future boundary at most; the run it wakes books the next one. Nothing is booked for a card with no time.
 */
export function nextLiveWake(endsAtSeconds: Array<number | undefined>, nowMs: number): number | undefined {
  let next: number | undefined;
  for (const endsAt of endsAtSeconds) {
    if (endsAt === undefined || !Number.isFinite(endsAt)) continue;
    for (const at of [endsAt * 1000 - QATYA_NEAR_MS + 1000, endsAt * 1000 + 5000]) {
      if (at > nowMs + 2000 && (next === undefined || at < next)) next = at;
    }
  }
  return next;
}

/** One card per person: a second order's card does not start by itself while the person's first card is up. */
export function mayStartRemoteCard(existing: Array<{ orderId?: unknown; active?: unknown }>, orderId: string): boolean {
  return !existing.some((card) => card?.active && String(card.orderId || '') !== orderId);
}

/** The `aps` dictionary of one Live Activity push (Apple: «Starting and updating Live Activities with push notifications»). */
export function liveActivityAps(
  event: 'start' | 'update' | 'end',
  state: OrderLiveState,
  options: { now?: number; alert?: LiveAlert; identity?: { ref: string; orderId: string }; pushToken?: boolean } = {},
): Record<string, unknown> {
  const timestamp = Math.floor((options.now ?? Date.now()) / 1000);
  // The delivered card carries the push's own time so the app can celebrate once and never for an old delivery (Phase 10).
  const contentState: OrderLiveState = event === 'end' && state.kind === 'delivered' && state.finalAt === undefined ? { ...state, finalAt: timestamp } : state;
  const aps: Record<string, unknown> = { timestamp, event, 'content-state': contentState };
  if (event === 'end') {
    aps['dismissal-date'] = timestamp + (state.kind === 'delivered' ? LIVE_DELIVERED_LINGER_S : state.zone === 'over' ? QATYA_OVER_LINGER_S : 0);
  } else {
    // A card that counts down to a time goes «possibly old» at that time, so the system never leaves a frozen 0:00 on screen.
    const normalStale = timestamp + LIVE_STALE_AFTER_MS / 1000;
    aps['stale-date'] = state.endsAt !== undefined && state.endsAt + QATYA_STALE_GRACE_S > timestamp ? Math.min(normalStale, state.endsAt + QATYA_STALE_GRACE_S) : normalStale;
    aps['relevance-score'] = liveRelevance(state);
  }
  if (event === 'start') {
    aps['attributes-type'] = 'OrderLiveAttributes';
    aps.attributes = { identity: options.identity };
    // iOS 18+: the system then hands the app an update token for the card it started.
    if (options.pushToken) aps['input-push-token'] = 1;
  }
  if (options.alert) aps.alert = { ...options.alert, sound: 'default' };
  return aps;
}

// MARK: - Starting the card from the server once a payment is confirmed
//
// Observed from the stored orders and invoices only: nothing in the payment, cart or checkout code calls this.

/** A payment older than this does not open a card any more. */
export const REMOTE_START_WINDOW_MS = 3 * 60 * 60 * 1000;
export const MAX_START_TOKENS_PER_PHONE = 5;
export const START_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** When the order was positively paid; NaN when the record does not say. `updatedAt` is ignored: any edit moves it. */
export function orderPaidAt(order: any): number {
  for (const value of [order?.paidAt, order?.paymentUpdatedAt, order?.completedAt, order?.createdAt, order?.date]) {
    const at = typeof value === 'number' ? value : Date.parse(String(value || ''));
    if (Number.isFinite(at)) return at;
  }
  return NaN;
}

/** Orders and invoices that were just paid and are still on their way (one entry per order id, invoices win). */
export function remoteStartCandidates(orders: any[], invoices: any[] | null | undefined, now = Date.now()): any[] {
  const byId = new Map<string, any>();
  for (const order of [...(orders || []), ...(invoices || [])]) {
    const id = String(order?.id || '');
    if (id) byId.set(id, order);
  }
  return [...byId.values()].filter((order) => {
    if (isDeletedOrder(order)) return false;
    const at = orderPaidAt(order);
    if (!Number.isFinite(at) || now - at > REMOTE_START_WINDOW_MS || at - now > 5 * 60 * 1000) return false;
    const stage = orderLiveState(order, 0, false).stage;
    const paid = String(order?.paymentStatus || '') === 'paid' || orderStatusView(order).kind === 'paid';
    return paid && (stage === 'paid' || stage === 'preparing' || stage === 'onTheWay' || stage === 'payment');
  });
}

// MARK: - A reading for a device that polls (Android)

/** The card to show for one phone: its newest order on the way, and how the followed order ended if it just did. */
export function orderLiveReading(orders: any[], invoices: any[] | null | undefined, phone: string, language: unknown, follow: string,
  cleanPhone: (value: unknown) => string, reference: (order: any) => string) {
  const english = language === 'en';
  const byId = new Map<string, any>();
  for (const order of [...(orders || []), ...(invoices || [])]) {
    const id = String(order?.id || '');
    if (id && orderOwnerPhones(order, cleanPhone).includes(phone)) byId.set(id, order);
  }
  const createdAt = (order: any) => Date.parse(String(order?.createdAt || order?.date || '')) || 0;
  // A day-old order that was never marked delivered is not "on its way" for a device that only polls, and neither is
  // one still waiting for payment: it must not pin an ongoing notification.
  const active = [...byId.values()]
    .filter((o) => !isDeletedOrder(o) && !isFinishedOrderKind(orderStatusView(o).kind) && Date.now() - createdAt(o) < 24 * 60 * 60 * 1000
      && orderLiveState(o, 0, false).stage !== 'payment')
    .sort((a, b) => createdAt(b) - createdAt(a));
  const focus = active[0];
  const followed = follow && String(focus?.id || '') !== follow ? byId.get(follow) : undefined;
  const ended = followed ? planOrderLivePush(followed, language, 0) : null;
  return {
    focus: focus ? { orderId: String(focus.id), ref: reference(focus), state: orderLiveState(focus, active.length - 1, english) } : null,
    ended: ended?.event === 'end' ? { orderId: follow, ref: reference(followed), state: ended.state } : null,
  };
}
