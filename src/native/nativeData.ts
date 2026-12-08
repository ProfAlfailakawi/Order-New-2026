/**
 * جسر بيانات الصفحة إلى الشاشات الأصلية في تطبيق Apple (apple/ios/App/App/Screens).
 *
 * أوردر لا يملك حساباً ولا كلمة سر ولا كوكيز جلسة: الهوية رقم الجوال، والبيانات تأتي من `/api/*`
 * عبر الصفحة نفسها. فكل ما تحتاجه الشاشات الأصلية يمرّ من هنا:
 *   · لقطة قراءة صغيرة (`window.__nativeData` + الحدث `native-data`)،
 *   · وكل طلب أصلي يمرّ من `window.__nativeRequest` — دالة تنفّذ العمل داخل الصفحة نفسها
 *     (السلة، حساب الأسعار، `fetch('/api/…')`) فلا يخرج رمز ولا ترويسة ولا منطق سعر إلى Swift.
 * في المتصفح وفي أندرويد لا يقرأ شيئًا من هذا أحد (الدالة لا تُسجَّل خارج غلاف Apple).
 *
 * قائمة مغلقة: لا يمرّ إلا ما تحتاجه الشاشات الأصلية، وما عداها يُرفض هنا قبل أن يُنفَّذ.
 * لا أسعار اشتراك ولا باقات (App Store 3.1.1)، والدفع يبقى صفحة ويب.
 */
export type NativePath = 'menu' | 'cart' | 'track' | '';

export type NativeData = {
  v: 1;
  /** رقم الجوال المعروف للصفحة (مفتاح الكاش الأصلي)؛ null = زائر. */
  account: string | null;
  authenticated: false;
  role: null;
  /** لغة الصفحة (الأصلي يعرض العربية والإنجليزية فقط). */
  locale: string;
  /** الوجهة التي تعرضها الصفحة الآن؛ فارغ = شيء ويب فوقها (ترحيب، نجاح الدفع، نافذة…) فلا تُرسَم الشاشة الأصلية. */
  path: NativePath;
  /** عدد قطع السلة (شارة تبويب السلة). */
  cartCount: number;
  /** يزيد كلما تغيّرت السلة من الصفحة. */
  cartRev: number;
  /** المتجر مفتوح الآن حسب ساعات العمل. */
  storeOpen: boolean;
};

export function buildNativeData(input: {
  phone?: string | null;
  locale?: string | null;
  path?: string | null;
  cartCount?: number;
  cartRev?: number;
  storeOpen?: boolean;
}): NativeData {
  const phone = String(input.phone ?? '').replace(/\D/g, '').slice(-8);
  const path = input.path === 'menu' || input.path === 'cart' || input.path === 'track' ? input.path : '';
  return {
    v: 1,
    account: phone.length === 8 ? phone : null,
    authenticated: false,
    role: null,
    locale: String(input.locale || 'ar').slice(0, 8),
    path,
    cartCount: Math.max(0, Math.floor(input.cartCount || 0)),
    cartRev: Math.max(0, Math.floor(input.cartRev || 0)),
    storeOpen: input.storeOpen !== false,
  };
}

export function publishNativeData(data: NativeData) {
  if (typeof window === 'undefined') return;
  (window as any).__nativeData = data;
  try { window.dispatchEvent(new Event('native-data')); } catch { /* */ }
}

/** مغادرة الصفحة: لا يبقى شيء منها عند الغلاف. */
export function clearNativeData() {
  if (typeof window === 'undefined') return;
  (window as any).__nativeData = null;
  try { window.dispatchEvent(new Event('native-data')); } catch { /* */ }
}

const ALLOWED: Record<string, RegExp[]> = {
  GET: [
    /^\/native\/menu$/,
    /^\/native\/menu\/search$/,
    /^\/native\/menu\/image$/,
    /^\/native\/cart$/,
    /^\/native\/checkout\/state$/,
    /^\/native\/regions$/,
    /^\/native\/track$/,
    /^\/native\/track\/profile$/,
  ],
  POST: [
    /^\/native\/product\/quote$/,
    /^\/native\/cart\/add$/,
    /^\/native\/cart\/remove$/,
    /^\/native\/cart\/promo$/,
    /^\/native\/cart\/promo\/clear$/,
    /^\/native\/checkout\/fields$/,
    /^\/native\/checkout\/step$/,
    /^\/native\/checkout\/same-order$/,
    /^\/native\/track\/repay$/,
    /^\/native\/track\/reorder$/,
    /^\/native\/track\/open-web$/,
    /^\/native\/track\/live-activity\/register$/,
    /^\/native\/track\/live-activity\/unregister$/,
  ],
};

/** هل يحقّ لشاشة أصلية أن تطلب هذا؟ (مسار نسبي إلى /native فقط، بلا مضيف ولا مسارات التفافية.) */
export function isNativeRequest(method: string, path: string): boolean {
  if (typeof path !== 'string' || !path.startsWith('/native/')) return false;
  // الفحص على المسار وحده: نص البحث (الاستعلام) قد يحوي «..» أو «//» كما يكتبه المستخدم على الويب، وهو لا يغيّر المسار.
  const bare = path.split('?')[0];
  if (bare.includes('..') || bare.includes('//')) return false;
  const rules = ALLOWED[String(method || '').toUpperCase()];
  return !!rules && rules.some((r) => r.test(bare));
}

export type NativeRequestInput = {
  method: string;
  path: string;
  body?: string | null;
  headers?: Record<string, string>;
  timeoutMs?: number;
};
export type NativeRequestResult = { status: number; type: string; text: string };

export const json = (status: number, value: unknown): NativeRequestResult => ({
  status,
  type: 'application/json',
  text: JSON.stringify(value),
});

/** يسجّل منفّذ الطلبات الأصلية: `perform` تنفّذ العمل داخل الصفحة بحالتها. */
export function registerNativeRequest(perform: (input: NativeRequestInput) => Promise<NativeRequestResult>) {
  if (typeof window === 'undefined') return () => {};
  const fn = async (input: NativeRequestInput): Promise<NativeRequestResult> => {
    if (!input || !isNativeRequest(input.method, input.path)) {
      return json(403, { error: 'NATIVE_REQUEST_NOT_ALLOWED', code: 'NATIVE_REQUEST_NOT_ALLOWED' });
    }
    try {
      return await perform(input);
    } catch (e: any) {
      return json(500, { error: String(e?.message || 'NATIVE_REQUEST_FAILED').slice(0, 300), code: e?.code ? String(e.code) : 'NATIVE_REQUEST_FAILED' });
    }
  };
  (window as any).__nativeRequest = fn;
  return () => {
    if ((window as any).__nativeRequest === fn) delete (window as any).__nativeRequest;
  };
}
