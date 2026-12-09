import { setThemePref } from "../lib/themePref";
import { publishNativeNav } from "./nativeNav";

/** حدث يفتح ورقة «الحساب والإعدادات» (المظهر) من الغلاف الأصلي في أي صفحة. */
export const NATIVE_ACCOUNT_EVENT = "native-account-open";

/** وجهات الغلاف الأصلي لتطبيق Apple: المنيو، السلة، تتبع الطلبات. `active` فارغ حين لا تطابق الصفحة تبويباً (القطيّة، 404، التحميل). */
export function publishOrderNav(
  active: "menu" | "cart" | "track" | null,
  cartCount: number,
  open: (id: string) => void,
  search?: () => void,
  track?: (id: string) => void,
) {
  publishNativeNav(
    {
      items: [
        { id: "menu", label: "المنيو", symbol: "fork.knife", tab: true },
        { id: "cart", label: "السلة", symbol: "bag", tab: true, badge: cartCount > 0 ? cartCount : undefined },
        { id: "track", label: "طلباتي", symbol: "shippingbox", tab: true },
      ],
      active,
      search: Boolean(search),
    },
    {
      open,
      search,
      track,
      theme: (pref) => {
        if (pref === "auto" || pref === "light" || pref === "dark") setThemePref(pref);
      },
      // صفّ «الحساب والإعدادات» في «المزيد» والشريط الجانبي: كان بلا فعل في الصفحات كلها.
      account: () => {
        try {
          window.dispatchEvent(new Event(NATIVE_ACCOUNT_EVENT));
        } catch {}
      },
    },
  );
}

/** تنقّل التبويبات من صفحة ليست المنيو (التتبع، القطيّة، 404). */
export function openOrderTab(navigate: (to: string, opts?: { state?: unknown }) => void, id: string) {
  if (id === "menu") navigate("/");
  else if (id === "cart") navigate("/", { state: { openCart: true } });
  else if (id === "track") navigate("/track");
}

/**
 * طلبٌ من ودجت أو Siri أو Spotlight أو Live Activity يفتح أحد طلبات الشخص: مسار صفحة التتبّع، أو null حين لا يجوز
 * التنقّل الآن. لا يقطع دفعاً أبداً: لا شيء والسلة أو الإتمام مفتوح، ولا في صفحة الدفع المقسوم، ولا في عودةٍ من
 * بوابة الدفع ما زالت تحمل ?payment=، ولا لرقمٍ غير سليم (حروف لاتينية وأرقام و«-» و«_»، حتى 64).
 */
export function trackedOrderPath(
  id: unknown,
  page: { pathname: string; search: string; inCheckout?: boolean },
): string | null {
  const safe = typeof id === "string" ? id.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(safe)) return null;
  if (page.inCheckout) return null;
  if (/^\/split\//.test(page.pathname)) return null;
  if (new URLSearchParams(page.search).has("payment")) return null;
  return `/track?tracked_order=${encodeURIComponent(safe)}`;
}
