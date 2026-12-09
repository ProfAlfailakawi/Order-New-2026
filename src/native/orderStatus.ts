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
  const raw = String(rawStatus || '');
  // «مرفوض» / rejected نهائية كالإلغاء (الخادم يعدّها حالة نهائية): لا خطوات قادمة ولا متابعة حيّة.
  const isRejected = statusText.includes('مرفوض') || raw.includes('مرفوض') || raw.toLowerCase().includes('rejected');
  const isCancelled = statusText.includes('ملغي') || isRejected;
  const isFailed = statusText.includes('فشل');
  const isDelivered = statusText === 'تم التوصيل' || raw.includes('تم التوصيل') || raw.toLowerCase().includes('delivered');
  const isPaid = isPaidVisualStatus(statusText) || isDelivered;
  const isQatya = statusText.includes('قطية') && !isCancelled;
  const needsPayment = statusText === 'بانتظار الدفع' || statusText === 'فشل في عملية الدفع';
  const splitPaid = splits.filter((sp: any) => sp?.status === 'paid').length;
  const rules: Array<{ when: boolean; line: string }> = [
    { when: isCancelled, line: 'الفاتورة ملغية أو انتهى وقت القطية قبل اكتمال المبلغ. للاستفسار تواصل معانا.' },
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

// MARK: - النشاط الحي (Live Activity): مصدر واحد للخادم والتطبيق
//
// الخادم (server.ts) يرسل تحديثات APNs بالحالة نفسها التي يبنيها التطبيق محلياً (OrderLiveBuild.swift) من هذا الملف،
// فلا يختلف تصنيف ولا صياغة بين الدفع المحلي ودفع الخادم.

/**
 * نص الحالة كما تعرضه الصفحة: مرآة `getStatusDisplay(order).text` في OrderPage.tsx (بلا ألوان ولا أيقونات
 * ولا حالة الجلسة). أي تعديل هناك يُعكس هنا؛ اختبار order-live-state يثبّت كل نصوص الحالات المستخدمة.
 */
export function orderStatusText(order: any): string {
  let rawStatus = String(order?.status ?? '');
  const ps = order?.paymentStatus;
  if ((ps === 'split' || ps === 'partial') && (!rawStatus || rawStatus === 'جديد' || rawStatus === 'بانتظار الدفع' || rawStatus === 'بانتظار اكتمال القطية')) {
    rawStatus = 'قيد تجميع القطية';
  }
  if (!rawStatus) rawStatus = ps === 'paid' ? 'تم الدفع بنجاح' : ps === 'failed' ? 'فشل في عملية الدفع' : 'جديد';
  const s = rawStatus.toLowerCase();
  if (s === 'قيد تجميع القطية' || s === 'بانتظار اكتمال القطية' || s === 'split' || s === 'partial') return 'قيد تجميع القطية';
  if (s === 'جديد' || s === 'بانتظار الدفع' || s === 'pending') return 'بانتظار الدفع';
  if (s === 'فشل في عملية الدفع' || s === 'failed') return 'فشل في عملية الدفع';
  if (s === 'تم الدفع' || s === 'تم الدفع بنجاح' || (s.includes('تم الدفع') && s.includes('جاري')) || s === 'paid' || s === 'مدفوعة' || s === 'مدفوع') return 'تم الدفع بنجاح';
  if (s.includes('انتهى وقت القطية')) return 'ملغي - انتهى وقت القطية';
  if (s.includes('cancel') || s.includes('ملغي')) return 'ملغي';
  if (s.includes('complete') || s.includes('مكتمل')) return 'تم التوصيل';
  if (s.includes('paid') || s.includes('processed') || s.includes('مدفوع') || s.includes('تم الدفع') || s.includes('توصيل')) return 'تم الدفع بنجاح';
  return rawStatus;
}

/** حالة الطلب كاملة من سجله الخام (نص الصفحة + الاشتقاق أعلاه). */
export const orderStatusView = (order: any): OrderStatusView =>
  deriveOrderStatus(orderStatusText(order), String(order?.status || ''), safeSplits(order));

/** الطلب المنتهي لا يتغيّر بعدها: نفس `OOrders.isActive` في OrderLogic.swift (معكوساً). */
export const isFinishedOrderKind = (kind: StatusKind) => kind === 'delivered' || kind === 'cancelled' || kind === 'failed';

/** ما يعرضه النشاط الحي: نفس حقول `OrderLiveState` في Swift، بلا مبلغ ولا اسم ولا عنوان. */
export type OrderLiveState = { headline: string; kind: StatusKind; stepLabel: string; done: number; total: number; others: number; english: boolean };

/** مرآة `OrderBriefing.fallback(kind:english:)`: تُستعمل فقط إن خلا نص الحالة. */
const liveFallback = (kind: StatusKind, english: boolean) => {
  switch (kind) {
    case 'delivered': return english ? 'Delivered' : 'تم التوصيل';
    case 'cancelled': return english ? 'Cancelled' : 'ملغي';
    case 'failed': return english ? 'Payment did not go through' : 'الدفع ما تم';
    case 'paid': return english ? 'Paid' : 'مدفوع';
    case 'qatya': return english ? 'Waiting for the shares' : 'بانتظار الحصص';
    default: return english ? 'Being prepared' : 'قيد التحضير';
  }
};

/** مرآة `OrderLiveBuild.state(for:others:english:)`: العنوان نص الصفحة، والخطوة هي الخطوة الجارية. */
export function orderLiveState(order: any, others: number, english: boolean): OrderLiveState {
  const view = orderStatusView(order);
  const words = view.text.trim();
  return {
    // الطلب الموصَّل: الكلمة الأخيرة «تم التوصيل» لا نص الدفع الذي تعرضه الصفحة.
    headline: view.kind === 'delivered' ? liveFallback('delivered', english) : words || liveFallback(view.kind, english),
    kind: view.kind,
    stepLabel: (view.steps.find((s) => s.state === 'current')?.label ?? '').trim(),
    done: view.steps.filter((s) => s.state === 'done').length,
    total: view.steps.length,
    others: Math.max(0, Math.floor(Number(others) || 0)),
    english,
  };
}
