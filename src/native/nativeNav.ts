/**
 * جسر الغلاف الأصلي لتطبيق Apple (apple/ios/App/App/NativeShell.swift).
 *
 * الغلاف لا يقرّر ما يحقّ لأحد فتحه: يعرض فقط الوجهات التي تعلنها الصفحة هنا
 * للحساب الداخل، وحين تُختار يستدعي الدالة نفسها التي يستدعيها زرّها في الموقع.
 * في المتصفح لا أثر لشيء من هذا (لا يقرؤه أحد).
 */
export type NativeNavItem = {
  id: string;
  label: string;
  /** اسم رمز SF Symbols للتبويب الأصلي. */
  symbol: string;
  badge?: number;
  /** يظهر في شريط تبويبات iPhone (أربعة على الأكثر)، والباقي تحت «المزيد». */
  tab?: boolean;
  /** عنوان القسم في «المزيد» والشريط الجانبي. */
  group?: string;
};
export type NativeNavState = {
  items: NativeNavItem[];
  active?: string | null;
  themePref?: "light" | "dark" | "auto" | null;
  search?: boolean;
};
export type NativeNavActions = {
  open: (id: string) => void;
  account?: () => void;
  search?: () => void;
  /** منتقي المظهر الأصلي (تلقائي/نهاري/ليلي): يضبط تفضيل الصفحة نفسه. */
  theme?: (pref: "light" | "dark" | "auto") => void;
  /** طلبٌ من ودجت أو Siri أو Spotlight أو Live Activity يفتح أحد طلبات الشخص (تتحقّق منه الصفحة نفسها). */
  track?: (id: string) => boolean | void;
  /** رابطٌ عام أو Handoff لصفحةٍ من المتجر نفسه: تتحقّق الصفحة أنّ لا دفع ولا إتمام مفتوح قبل الانتقال. */
  go?: (path: string) => boolean | void;
  /** وجهةٌ من Siri أو Spotlight أو ودجت (لا من نقرة): لا تُغلق إتماماً مفتوحاً ولا تقطع دفعاً. */
  intent?: (id: string) => boolean | void;
};
// track/go/intent تعيد true حين تقبل الصفحة الطلب، فيُظهر الغلاف التبويب المطلوب (ولو كان «المزيد» مختاراً).

export type ThemePref = "light" | "dark" | "auto";

/** «المظهر» الذي اختاره المستخدم يبقى معلَنا للغلاف أيا كانت الصفحة التي تنشر وجهاتها. */
export function publishThemePref(pref: ThemePref) {
  if (typeof window === "undefined") return;
  const w = window as any;
  w.__themePref = pref;
  w.__nativeNav = { ...(w.__nativeNav ?? { items: [] }), themePref: pref };
  try {
    window.dispatchEvent(new Event("native-nav"));
  } catch {}
}

export function publishNativeNav(state: NativeNavState | null, actions?: NativeNavActions) {
  if (typeof window === "undefined") return;
  const w = window as any;
  const next = state ?? { items: [] };
  w.__nativeNav = { ...next, themePref: next.themePref ?? w.__themePref ?? null };
  if (actions) w.__nativeNavActions = actions;
  try {
    window.dispatchEvent(new Event("native-nav"));
  } catch {}
}

/** داخل تطبيق Apple: html[data-native-shell] = "tabs" | "stack" | "split". */
export function isInNativeShell() {
  return typeof document !== "undefined" && document.documentElement.hasAttribute("data-native-shell");
}
