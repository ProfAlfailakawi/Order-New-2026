/**
 * حالة الطلب للشاشة الأصلية: نفس اشتقاق لوحة «حالة الطلب» في OrderPage.tsx (الملاحظة والخطوات)،
 * على نص الحالة الذي تحسبه الصفحة نفسها (`getStatusDisplay`). لا حالات جديدة.
 */
import { trackPaymentDone } from '../utils/trackStepState';

export const isPaidVisualStatus = (text: string) =>
  text.includes('توصيل') || (text.includes('دفع') && !text.includes('بانتظار') && !text.includes('فشل') && !text.includes('لم يدفع'));

export const orderReference = (order: any) => {
  const raw = String(order?.invoiceId || order?.id || order?.displayId || '').trim().toUpperCase();
  if (!raw) return 'ORD-0000';
  const stripped = raw.replace(/^(ORD|INV|REF)[-\s#]*/gi, '').replace(/[^A-Z0-9]/gi, '');
  const last4 = stripped.slice(-4);
  return last4 ? `ORD-${last4}` : `ORD-${raw.slice(-4) || '0000'}`;
};

export const safeSplits = (order: any): any[] => {
  const splits = order?.splitPayments;
  if (!splits) return [];
  if (Array.isArray(splits)) return splits;
  if (typeof splits === 'object') return Object.values(splits);
  return [];
};

export type StatusStep = { key: string; label: string; state: 'done' | 'current' | 'pending' | 'returned'; badge?: string };
export type StatusKind = 'cancelled' | 'failed' | 'delivered' | 'paid' | 'qatya' | 'waiting';
export type OrderStatusView = {
  text: string;
  kind: StatusKind;
  note: string;
  steps: StatusStep[];
  needsPayment: boolean;
  /** الدفع الكامل أو القطية جارية: زر إعادة الطلب يظهر لما هو مدفوع فقط. */
  canReorder: boolean;
};

export function deriveOrderStatus(statusText: string, rawStatus: string, splits: any[]): OrderStatusView {
  const isCancelled = statusText.includes('ملغي');
  const isFailed = statusText.includes('فشل');
  const raw = String(rawStatus || '');
  const isDelivered = statusText === 'تم التوصيل' || raw.includes('تم التوصيل') || raw.toLowerCase().includes('delivered');
  const isPaid = isPaidVisualStatus(statusText) || isDelivered;
  const isQatya = statusText.includes('قطية') && !isCancelled;
  const needsPayment = statusText === 'بانتظار الدفع' || statusText === 'فشل في عملية الدفع';
  const splitPaid = splits.filter((sp: any) => sp?.status === 'paid').length;
  const rules: Array<{ when: boolean; line: string }> = [
    { when: statusText.includes('ملغي'), line: 'الفاتورة ملغية أو انتهى وقت القطية قبل اكتمال المبلغ. للاستفسار تواصل معانا.' },
    { when: statusText.includes('فشل'), line: 'محاولة الدفع ما ضبطت. جرّب مرة ثانية.' },
    { when: isPaidVisualStatus(statusText), line: 'تبي المندوب ينتبه لشي بالطريق أو الموقع؟ بلّغنا بالواتساب.' },
    { when: statusText.includes('تجهيز') || (statusText.includes('دفع') && !statusText.includes('بانتظار') && !statusText.includes('فشل')), line: 'تم الدفع بنجاح' },
    { when: statusText.includes('قطية'), line: 'القطيّة شغالة والربع يدفعون، والفاتورة ما تتأكد لين يكمل المبلغ.' },
  ];
  const note = rules.find((r) => r.when)?.line ?? 'استلمنا طلبك، بانتظار الدفع حتى نبلش التجهيز.';
  const isPreparing = statusText.includes('تجهيز');
  const isOnTheWay = raw.includes('جاري التوصيل');
  const payDone = trackPaymentDone({ isPaid, isPreparing, isOnTheWay, isCancelled, isFailed });
  const steps: StatusStep[] = [
    { key: 'created', label: 'تم إنشاء الطلب', state: 'done' },
    {
      key: 'payment', label: 'الدفع',
      state: payDone ? 'done' : isCancelled || isFailed ? 'returned' : 'current',
      badge: isQatya && splits.length > 0 ? `${splitPaid}/${splits.length}` : undefined,
    },
    { key: 'paid', label: 'تم الدفع بنجاح', state: payDone ? 'done' : 'pending' },
  ];
  if (isPreparing) steps.push({ key: 'preparing', label: 'التجهيز', state: isDelivered ? 'done' : 'current' });
  if (isOnTheWay) steps.push({ key: 'on-the-way', label: 'في الطريق', state: isDelivered ? 'done' : 'current' });
  if (isDelivered) steps.push({ key: 'delivered', label: 'تم التوصيل', state: 'done' });
  else if (!isCancelled && !isFailed) steps.push({ key: 'delivered', label: 'تم التوصيل', state: 'pending' });
  const kind: StatusKind = isCancelled ? 'cancelled' : isFailed ? 'failed' : isDelivered ? 'delivered' : isPaid ? 'paid' : isQatya ? 'qatya' : 'waiting';
  const canReorder = (isPaid || statusText.includes('مكتمل')) && !isFailed && !statusText.includes('بانتظار') && !statusText.includes('قيد تجميع');
  return { text: statusText, kind, note, steps, needsPayment, canReorder };
}
