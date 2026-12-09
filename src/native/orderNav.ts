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
  track?: (id: string) => boolean | void,
  extra?: { go?: (path: string) => boolean | void; intent?: (id: string) => boolean | void },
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
      go: extra?.go,
      intent: extra?.intent,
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
/** رقم طلبٍ سليم بعد التشذيب (حروف لاتينية وأرقام و«-» و«_»، حتى 64)، أو null. */
export function safeOrderId(id: unknown): string | null {
  const safe = typeof id === "string" ? id.trim() : "";
  return /^[A-Za-z0-9_-]{1,64}$/.test(safe) ? safe : null;
}

export function trackedOrderPath(
  id: unknown,
  page: { pathname: string; search: string; inCheckout?: boolean },
): string | null {
  const safe = safeOrderId(id);
  if (!safe) return null;
  if (page.inCheckout) return null;
  if (/^\/split\//.test(page.pathname)) return null;
  if (new URLSearchParams(page.search).has("payment")) return null;
  return `/track?tracked_order=${encodeURIComponent(safe)}`;
}

/** الصفحات التي يفتحها رابطٌ عام أو Handoff (public/.well-known/apple-app-site-association). */
const SITE_LINK_PATHS = new Set(["/", "/track"]);

/**
 * رابطٌ عام أو Handoff: المسار الآمن للانتقال، أو null. لا ينتقل والصفحة في دفعٍ أو إتمامٍ أو سلة (busy)، ولا في صفحة الدفع
 * المقسوم، ولا في عودةٍ من البوابة تحمل ?payment=؛ والوجهة مسارٌ من المتجر نفسه («/» أو «/track») بلا payment.
 */
export function guardedSitePath(
  path: unknown,
  page: { pathname: string; search: string; busy?: boolean },
): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.length > 512) return null;
  if (page.busy) return null;
  if (/^\/split\//.test(page.pathname)) return null;
  if (new URLSearchParams(page.search).has("payment")) return null;
  let target: URL;
  try { target = new URL(path, "https://store.invalid"); } catch { return null; }
  if (target.origin !== "https://store.invalid" || !SITE_LINK_PATHS.has(target.pathname)) return null;
  if (target.searchParams.has("payment")) return null;
  return target.pathname + target.search + target.hash;
}
