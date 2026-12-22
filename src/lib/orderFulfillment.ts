import { deliveryTimeText } from './deliverySlots';

export type FulfillmentStage = 'paid' | 'preparing' | 'onTheWay' | 'delivered';
export const fulfillmentLabels: Record<FulfillmentStage, string> = {
  paid: 'تم الدفع بنجاح', preparing: 'قيد التجهيز', onTheWay: 'جاري التوصيل', delivered: 'تم التوصيل',
};

/** Only confirmed payments may enter fulfillment. Financial status is never changed here. */
export function fulfillmentStage(order: any): FulfillmentStage | null {
  const status = String(order?.status || '').trim().toLowerCase();
  if (order?.isDeleted || order?.deleted || /ملغي|فشل|cancel|fail|reject|مرفوض/.test(status)) return null;
  const paid = order?.paymentStatus === 'paid' || /^(تم الدفع( بنجاح)?|مدفوعة|مدفوع|paid)$/.test(status);
  if (!paid) return null;
  const recorded = order?.fulfillmentStage;
  if (recorded && Object.prototype.hasOwnProperty.call(fulfillmentLabels, recorded)) return recorded;
  if (/تم التوصيل|delivered/.test(status)) return 'delivered';
  if (/جاري التوصيل|on the way|out for delivery/.test(status)) return 'onTheWay';
  if (/تجهيز|تحضير|preparing/.test(status)) return 'preparing';
  return 'paid';
}

export function nextFulfillmentStage(current: FulfillmentStage): FulfillmentStage | null {
  return ({ paid: 'preparing', preparing: 'onTheWay', onTheWay: 'delivered', delivered: null } as const)[current];
}

export function canManageFulfillment(claims: Record<string, unknown>): boolean {
  return claims.admin === true || claims.role === 'admin'
    || claims.uid === '2KVrKwyvmVaKQYc9iiw87xoztrA3'
    || claims.uid === 'abi4lzKo4VfiLkrBAkYfK8NjtLS2'
    || (claims.email_verified === true && ['volcanokw@gmail.com'].includes(String(claims.email || '').toLowerCase()));
}

/** `deliverAt` only when the order has a set delivery time. */
export type FulfillmentEntry = { id: string; stage: FulfillmentStage; deliverAt?: string };

export function fulfillmentQueue(orders: any[], invoices: any[]): FulfillmentEntry[] {
  const result = new Map<string, FulfillmentEntry>();
  for (const o of [...invoices, ...orders]) {
    const id = String(o?.id || '');
    const stage = fulfillmentStage(o);
    const date = o?.createdAt || o?.paidAt || o?.date;
    const created = typeof date?.seconds === 'number' ? date.seconds * 1000 : Date.parse(String(date || ''));
    const recent = Number.isFinite(created) && created <= Date.now() + 300000 && Date.now() - created < 48 * 3600000;
    if (id && stage && stage !== 'delivered' && (recent || stage === 'preparing' || stage === 'onTheWay'))
      result.set(id, { id, stage, ...(deliveryTimeText(o) ? { deliverAt: deliveryTimeText(o) } : {}) });
  }
  return [...result.values()];
}
