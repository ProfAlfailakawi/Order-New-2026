import { glanceHash } from './widgetGlance';
import { isFinishedOrderKind, orderLiveMoment, orderLiveState, orderReference, orderStatusView } from '../native/orderStatus';
import { orderOwnerPhones } from './orderLivePush';

/**
 * What the Home Screen widgets show: the same words as the Live Activity card, from the same function.
 * No amount, no dish, no name, no phone, no address. Mirrors `OrderGlance` in apple/ios/App/Shared/OrderGlance.swift.
 */
export type OrderGlanceItem = {
  id: string; ref: string; headline: string; kind: string; active: boolean;
  stage?: string; step?: string; next?: string; done: number; total: number;
  sharesPaid?: number; sharesTotal?: number; endsAt?: number; appointmentAt?: number;
};
export type OrderGlanceReading = { english: boolean; active: number; orders: OrderGlanceItem[] };

const createdAt = (order: any) => Date.parse(String(order?.createdAt || order?.date || '')) || 0;
const isDeleted = (order: any) => order?.isDeleted === true || order?.deleted === true;

/** `owns` recognises the person by the phone's hash: the widget's key never names a phone. */
export function ordersOfOwner(orders: any[], invoices: any[] | null, owns: (phone: string) => boolean, cleanPhone: (value: unknown) => string): any[] {
  const byId = new Map<string, any>();
  // The current orders win over their invoice copies.
  for (const order of [...(invoices || []), ...(orders || [])]) {
    const id = String(order?.id || '');
    if (!id) continue;
    if (isDeleted(order)) byId.delete(id);
    else if (orderOwnerPhones(order, cleanPhone).some(owns)) byId.set(id, order);
  }
  return [...byId.values()];
}

export function orderGlanceReading(mine: any[], english: boolean): OrderGlanceReading | null {
  if (!mine.length) return null;
  const active = (order: any) => !isFinishedOrderKind(orderStatusView(order).kind);
  const sorted = [...mine].sort((a, b) => Number(active(b)) - Number(active(a)) || createdAt(b) - createdAt(a) || String(a.id).localeCompare(String(b.id)));
  return {
    english,
    active: mine.filter(active).length,
    orders: sorted.slice(0, 3).map((order) => {
      // `now: 0` leaves out the words that change by the clock alone (the phone works them out), so time never looks like a change.
      const state = orderLiveState(order, 0, english, { now: 0 });
      const item: OrderGlanceItem = {
        id: String(order.id).slice(0, 80), ref: orderReference(order).slice(0, 24), headline: state.headline, kind: state.kind,
        active: active(order), done: state.done, total: state.total,
      };
      if (state.stage) item.stage = state.stage;
      if (state.stepLabel) item.step = state.stepLabel;
      if (state.next) item.next = state.next;
      if (state.sharesPaid !== undefined) { item.sharesPaid = state.sharesPaid; item.sharesTotal = state.sharesTotal; }
      if (state.endsAt !== undefined) item.endsAt = state.endsAt;
      const appointment = orderLiveMoment(order, orderStatusView(order)).appointmentAt;
      if (appointment !== undefined) item.appointmentAt = appointment;
      return item;
    }),
  };
}

/** The reading's fingerprint for each of `wanted`, in one pass over the stored orders. */
export function orderGlanceHashes(orders: any[], invoices: any[] | null, wanted: Set<string>, ownerKey: (phone: string) => string, cleanPhone: (value: unknown) => string): Map<string, string> {
  const byId = new Map<string, any>();
  for (const order of [...(invoices || []), ...(orders || [])]) {
    const id = String(order?.id || '');
    if (id) byId.set(id, order);
  }
  const mine = new Map<string, any[]>([...wanted].map((owner) => [owner, []]));
  for (const order of byId.values()) {
    if (isDeleted(order)) continue;
    for (const owner of new Set(orderOwnerPhones(order, cleanPhone).map(ownerKey))) mine.get(owner)?.push(order);
  }
  return new Map([...mine].map(([owner, list]) => {
    const reading = orderGlanceReading(list, false);
    return [owner, reading ? glanceHash(reading) : 'empty'];
  }));
}
