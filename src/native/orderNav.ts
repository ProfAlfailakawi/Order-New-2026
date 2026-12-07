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
