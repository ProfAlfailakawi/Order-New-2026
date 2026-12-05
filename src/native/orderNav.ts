import { publishNativeNav } from "./nativeNav";

/** وجهات الغلاف الأصلي لتطبيق Apple: المنيو، السلة، تتبع الطلبات. */
export function publishOrderNav(
  active: "menu" | "cart" | "track",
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
    { open, search },
  );
}
