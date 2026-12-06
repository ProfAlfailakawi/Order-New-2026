/**
 * سلة الزبون داخل غلاف Apple فقط: تبقى عند الانتقال بين «المنيو» و«طلباتي» (الصفحة تُركَّب من جديد مع كل مسار).
 * تُحفَظ بلا الصور (ميغابايتات base64) وتُرجَع صورها من قائمة المنتجات. لا أثر في المتصفح ولا في أندرويد.
 */
import type { OrderItem } from '../types';
import { isAppleNativeShell } from '../lib/appleNativeShell';

export const NATIVE_CART_KEY = 'alturath_native_cart_v1';
const IMAGE_FIELDS = ['image', 'imageUrl', 'photo'] as const;

const strip = (o: any) => {
  if (!o || typeof o !== 'object') return o;
  const c = { ...o };
  IMAGE_FIELDS.forEach((f) => { if (typeof c[f] === 'string' && c[f].length > 512) c[f] = ''; });
  return c;
};

export function slimCartForStorage(cart: OrderItem[]): any[] {
  return (Array.isArray(cart) ? cart : []).map((item: any) => ({ ...strip(item), product: strip(item?.product) }));
}

export function readPersistedCart(): OrderItem[] {
  if (!isAppleNativeShell()) return [];
  try {
    const raw = sessionStorage.getItem(NATIVE_CART_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((i: any) => i && typeof i === 'object' && i.productId && Number(i.quantity) > 0) : [];
  } catch { return []; }
}

export function persistCart(cart: OrderItem[]) {
  if (!isAppleNativeShell()) return;
  try {
    if (!cart.length) sessionStorage.removeItem(NATIVE_CART_KEY);
    else sessionStorage.setItem(NATIVE_CART_KEY, JSON.stringify(slimCartForStorage(cart)));
  } catch { /* الحصة ممتلئة: السلة تبقى في الذاكرة فقط */ }
}

export function persistedCartCount(): number {
  return readPersistedCart().reduce((s, i: any) => s + (Number(i.quantity) || 0), 0);
}

/** يعيد صور السلة المسترجعة من المنتجات الحالية؛ يرجع المصفوفة نفسها إن لم يتغيّر شيء (لا إعادة رسم). */
export function hydrateCartImages(cart: OrderItem[], products: any[]): OrderItem[] {
  let changed = false;
  const next = cart.map((item: any) => {
    if (item?.image) return item;
    const p = products.find((x: any) => String(x?.id) === String(item?.productId));
    const src = p?.imageUrl || p?.image || p?.photo || '';
    if (!src) return item;
    changed = true;
    return { ...item, image: src };
  });
  return changed ? (next as OrderItem[]) : cart;
}
