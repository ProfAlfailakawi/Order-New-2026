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
  const fulfillment = order?.fulfillmentStage;
  if (fulfillment === 'preparing') rawStatus = 'قيد التجهيز';
  if (fulfillment === 'onTheWay') rawStatus = 'جاري التوصيل';
  if (fulfillment === 'delivered') rawStatus = 'تم التوصيل';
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
  deriveOrderStatus(orderStatusText(order), String(order?.fulfillmentStage === 'onTheWay' ? 'جاري التوصيل' : order?.fulfillmentStage === 'delivered' ? 'تم التوصيل' : order?.status || ''), safeSplits(order));

/** الطلب المنتهي لا يتغيّر بعدها: نفس `OOrders.isActive` في OrderLogic.swift (معكوساً). */
export const isFinishedOrderKind = (kind: StatusKind) => kind === 'delivered' || kind === 'cancelled' || kind === 'failed';

/** مراحل البطاقة: تُشتق من خطوات الصفحة نفسها، ولا تضيف حالة جديدة. */
export type OrderLiveStage = 'payment' | 'qatya' | 'paid' | 'preparing' | 'onTheWay' | 'delivered' | 'cancelled' | 'failed';

/**
 * ما يعرضه النشاط الحي: نفس حقول `OrderLiveState` في Swift، بلا مبلغ ولا اسم ولا عنوان.
 * الحقول الاختيارية تغيب من JSON حين لا قيمة لها (النسخ القديمة من التطبيق تتجاهل الزائد، والجديدة تقبل الناقص).
 */
export type OrderLiveState = {
  headline: string; kind: StatusKind; stepLabel: string; done: number; total: number; others: number; english: boolean;
  stage?: OrderLiveStage;
  /** اسم المرحلة القادمة بعد الجارية. */
  next?: string;
  /** القطيّة: كم دفع من كم، بلا أسماء ولا مبالغ. */
  sharesPaid?: number;
  sharesTotal?: number;
  /** رقم المطعم إن كان مسجّلاً في إعدادات المتجر فقط. */
  contact?: string;
  /** القطّية الجارية: متى ينتهي وقتها (ثوانٍ منذ 1970). لا مبلغ ولا اسم. */
  endsAt?: number;
  /** `near` في آخر ربع ساعة، `over` بعد أن مضى الوقت ولم تتغيّر حالة الطلب بعد. */
  zone?: 'near' | 'over';
  /** القرعة: بانتظار المنضمّين، أو ظهرت النتيجة. بلا اسم من خسر. */
  lottery?: 'waiting' | 'ready';
  /** كم انضمّ للقرعة (عدد فقط). */
  joined?: number;
  /** حصة صاحب الجهاز في القطّية: دُفعت أم لا (متابعة فقط، بلا مبلغ). */
  myShare?: 'paid' | 'unpaid';
  /** موعد التوصيل الذي ضبطته الإدارة (ثوانٍ منذ 1970)، ويومه بتوقيت الكويت. */
  appointmentAt?: number;
  appointmentDay?: 'today' | 'tomorrow';
  /** بطاقة «تم التوصيل» فقط، من دفعة الإنهاء: متى سُجّل التوصيل (ثوانٍ منذ 1970). يستعملها التطبيق ليحتفل مرة واحدة ولا يحتفل بتوصيل قديم. */
  finalAt?: number;
};

// MARK: - لحظات الطلب (القطّية، القرعة، موعد التوصيل): متابعة فقط، من حقول الطلب المخزّنة

/**
 * وقت القطّية: أقصر المهلتين في الخادم (server.ts: 90 دقيقة عند أي طلب تتبّع، و120 دقيقة في المهمة الخلفية).
 * العدّاد لا يَعد بأكثر مما قد يحدث فعلاً، فيبلغ الصفر قبل الإلغاء لا بعده.
 */
export const QATYA_WINDOW_MS = 90 * 60 * 1000;
/** آخر ربع ساعة: اللحظة الحاسمة الوحيدة في بطاقة القطّية. */
export const QATYA_NEAR_MS = 15 * 60 * 1000;
/** موعد التوصيل يبقى معروضاً بعد حلوله حتى هذا الحد، ثم يسكت. */
export const APPOINTMENT_GRACE_MS = 2 * 60 * 60 * 1000;
const KUWAIT_OFFSET_MS = 3 * 60 * 60 * 1000;

/** ما تأخذه البطاقة من الطلب الخام، بلا زمن حاضر: يُحسب منه `zone` واليوم لاحقاً بساعة واحدة. */
export type OrderLiveMoment = {
  endsAt?: number;
  lottery?: 'waiting' | 'ready';
  joined?: number;
  myShare?: 'paid' | 'unpaid';
  appointmentAt?: number;
};

const parseTime = (value: unknown) => {
  const at = typeof value === 'number' ? value : Date.parse(String(value || ''));
  return Number.isFinite(at) ? at : NaN;
};

/** «2026-12-12» و«19:30» بتوقيت الكويت (بلا توقيت صيفي). فارغ أو غير صالح: لا موعد. */
export function appointmentSeconds(order: any): number | undefined {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(order?.deliveryDate || '').trim());
  const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(order?.deliveryTime || '').trim());
  if (!date || !time) return undefined;
  const year = +date[1], month = +date[2], day = +date[3];
  // Date.UTC normalizes impossible dates into the following month. A normalized
  // date must never become a confirmed delivery appointment on the Lock Screen.
  const calendar = new Date(Date.UTC(year, month - 1, day, +time[1], +time[2]));
  if (year < 100 || calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return undefined;
  const at = calendar.getTime() - KUWAIT_OFFSET_MS;
  return Number.isFinite(at) ? Math.floor(at / 1000) : undefined;
}

/**
 * @param viewer true لرقم المشارك الذي تُبنى له البطاقة (يُعرف به صاحب الحصة). بدونه لا سطر «حصتك».
 */
export function orderLiveMoment(order: any, view: OrderStatusView, viewer?: (phone: string) => boolean): OrderLiveMoment {
  const moment: OrderLiveMoment = {};
  if (view.kind === 'qatya') {
    if (String(order?.splitType || '') === 'roulette') {
      const joined = Array.isArray(order?.splitParticipants) ? order.splitParticipants.length : 0;
      moment.lottery = order?.rouletteLoser ? 'ready' : 'waiting';
      moment.joined = joined;
      return moment;
    }
    // Only `createdAt`: it is what the server's expiry reads, so the card never counts down for an order the server will not expire.
    const created = parseTime(order?.createdAt);
    if (Number.isFinite(created)) moment.endsAt = Math.floor((created + QATYA_WINDOW_MS) / 1000);
    if (viewer) {
      const mine = safeSplits(order).find((sp: any) => sp?.phone && viewer(String(sp.phone)));
      if (mine) moment.myShare = mine.status === 'paid' ? 'paid' : 'unpaid';
    }
    return moment;
  }
  const stage = liveStage(view);
  if (stage === 'paid' || stage === 'preparing' || stage === 'onTheWay') {
    const appointment = appointmentSeconds(order);
    if (appointment !== undefined) moment.appointmentAt = appointment;
  }
  return moment;
}

/** `near` / `over` للقطّية؛ بلا قيمة بعيداً عن الموعد. */
export function qatyaZone(endsAt: number | undefined, nowMs: number): 'near' | 'over' | undefined {
  if (endsAt === undefined) return undefined;
  const left = endsAt * 1000 - nowMs;
  if (left < 1000) return 'over';
  return left <= QATYA_NEAR_MS ? 'near' : undefined;
}

/** يوم الموعد بتوقيت الكويت، أو لا شيء إن مضى بأكثر من مهلته أو كان بعد غد (لا يُعرض). */
export function appointmentDay(appointmentAt: number | undefined, nowMs: number): 'today' | 'tomorrow' | undefined {
  if (appointmentAt === undefined) return undefined;
  const at = appointmentAt * 1000;
  if (nowMs - at > APPOINTMENT_GRACE_MS) return undefined;
  const dayOf = (ms: number) => Math.floor((ms + KUWAIT_OFFSET_MS) / 86_400_000);
  const diff = dayOf(at) - dayOf(nowMs);
  return diff <= 0 ? 'today' : diff === 1 ? 'tomorrow' : undefined;
}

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

/** كلمات الحالة بالإنجليزية. مرآة `OrderLiveWords.english` في Swift (اختبار العقد يثبّت التطابق). */
export const LIVE_ENGLISH_WORDS: Record<string, string> = {
  'بانتظار الدفع': 'Waiting for payment',
  'فشل في عملية الدفع': 'Payment did not go through',
  'تم الدفع بنجاح': 'Payment received',
  'قيد تجميع القطية': 'Collecting the shares',
  'ملغي': 'Cancelled',
  'ملغي - انتهى وقت القطية': 'Cancelled: share time ran out',
  'مرفوض': 'Declined',
  'تم التوصيل': 'Delivered',
  'قيد التجهيز': 'Being prepared',
  'قيد الانتظار': 'Waiting',
  'بانتظار التحضير': 'Waiting to be prepared',
  'تم إنشاء الطلب': 'Order placed',
  'الدفع': 'Payment',
  'التجهيز': 'Preparing',
  'في الطريق': 'On the way',
};

const hasArabic = (text: string) => /[\u0600-\u06FF]/.test(text);

/** The page's own words in the card's language; an Arabic word with no translation falls back by kind, never leaks. */
export function liveWords(words: string, english: boolean, fallback: string): string {
  if (!words) return fallback;
  if (!english) return words;
  return LIVE_ENGLISH_WORDS[words] ?? (hasArabic(words) ? fallback : words);
}

export function liveStage(view: OrderStatusView): OrderLiveStage {
  if (view.kind === 'cancelled' || view.kind === 'failed' || view.kind === 'delivered') return view.kind;
  const current = view.steps.find((s) => s.state === 'current')?.key;
  if (current === 'on-the-way') return 'onTheWay';
  if (current === 'preparing') return 'preparing';
  if (view.kind === 'paid' || view.kind === 'qatya') return view.kind;
  return 'payment';
}

/** مرآة `OrderLiveBuild.state(for:others:english:)`: العنوان نص الصفحة، والخطوة هي الخطوة الجارية. */
export type LiveStateOptions = { viewer?: (phone: string) => boolean; now?: number };

export function orderLiveState(order: any, others: number, english: boolean, options: LiveStateOptions = {}): OrderLiveState {
  const view = orderStatusView(order);
  const words = view.text.trim();
  const stage = liveStage(view);
  const currentIndex = view.steps.findIndex((s) => s.state === 'current');
  const stepLabel = (view.steps[currentIndex]?.label ?? '').trim();
  const next = currentIndex < 0 ? '' : (view.steps.slice(currentIndex + 1).find((s) => s.state === 'pending')?.label ?? '').trim();
  // الطلب الموصَّل: الكلمة الأخيرة «تم التوصيل» لا نص الدفع الذي تعرضه الصفحة.
  // التجهيز والطريق: العنوان كلمة الخطوة نفسها، لا «تم الدفع».
  const headline = stage === 'delivered' ? liveFallback('delivered', english)
    : stage === 'onTheWay' ? (english ? 'On the way' : 'في الطريق')
    : stage === 'preparing' ? (english ? 'Being prepared' : 'قيد التجهيز')
    : liveWords(words, english, liveFallback(view.kind, english));
  const splits = safeSplits(order);
  const state: OrderLiveState = {
    headline,
    kind: view.kind,
    stepLabel: liveWords(stepLabel, english, ''),
    done: view.steps.filter((s) => s.state === 'done').length,
    total: view.steps.length,
    others: Math.max(0, Math.floor(Number(others) || 0)),
    english,
    stage,
  };
  if (next) state.next = liveWords(next, english, '');
  if (view.kind === 'qatya' && splits.length > 0) {
    state.sharesPaid = splits.filter((sp: any) => sp?.status === 'paid').length;
    state.sharesTotal = splits.length;
  }
  const moment = orderLiveMoment(order, view, options.viewer);
  const nowMs = options.now ?? Date.now();
  if (moment.endsAt !== undefined) {
    state.endsAt = moment.endsAt;
    const zone = qatyaZone(moment.endsAt, nowMs);
    if (zone) state.zone = zone;
  }
  if (moment.lottery) { state.lottery = moment.lottery; state.joined = moment.joined ?? 0; }
  if (moment.myShare) state.myShare = moment.myShare;
  const day = appointmentDay(moment.appointmentAt, nowMs);
  if (moment.appointmentAt !== undefined && day) { state.appointmentAt = moment.appointmentAt; state.appointmentDay = day; }
  return state;
}
