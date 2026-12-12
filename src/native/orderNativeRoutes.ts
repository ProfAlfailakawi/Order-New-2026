/**
 * منفّذ الطلبات الأصلية داخل الصفحة. كل ما يخص السعر والسلة وساعات العمل وقواعد العنوان يُنفَّذ هنا بدوال الصفحة نفسها،
 * والشاشة الأصلية تعرض الجواب فقط. أي مسار خارج `nativeData.ts::ALLOWED` يُرفض قبل أن يصل إلى هنا.
 */
import type { OrderItem } from '../types';
import { calculateItemTotalWithAddons, getVisibleAddons } from '../utils/priceCalculation';
import { getMissingAddressFields, isValidKuwaitPhone, REQUIRED_ADDRESS_FIELDS } from '../utils/kuwaitAddress';
import { json, type NativeRequestInput, type NativeRequestResult } from './nativeData';
import { applyAction, sanitizeSelection, selectionItem, selectionView, initialSelection, type SelectionAction } from './productSelection';
import { deriveOrderStatus, orderLiveMoment, orderReference, safeSplits } from './orderStatus';
import { COMMERCIAL_REGISTRATION_NUMBER, LEGAL_TRADE_NAME_AR } from '../lib/legalIdentity';

const KUWAIT_PHONE_ERROR = 'رقم التلفون لازم يكون كويتي: 8 أرقام يبدأ بـ 2 أو 4 أو 5 أو 6 أو 9';
const clip = (v: unknown, n: number) => String(v ?? '').slice(0, n);
const bad = (code: string, status = 400) => json(status, { error: code, code });
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const imageOf = (p: any): string => String(p?.imageUrl || p?.image || p?.photo || '');

// MARK: - المنيو والسلة والدفع (CustomerSite)

export type MenuCtx = {
  products: any[];
  topProducts: any[];
  settings: any;
  regions: any[];
  cart: OrderItem[];
  customerPhone: string;
  customerName: string;
  generalNotes: string;
  address: any;
  deliveryFee: number;
  itemsTotal: number;
  discountAmount: number;
  total: number;
  customerPoints: number;
  isLocked: boolean;
  appliedPromo: any;
  lastOrderInfo: any;
  historicalOrdersCount: number;
  store: { isOpen: boolean; message: string };
  categoriesOf: (list: any[]) => string[];
  normalizeCategory: (v: any) => string;
  smartMatches: (list: any[], query: string) => any[];
  cleanAddonLabel: (v: any) => string;
  normalizeProduct: (p: any) => any;
  addToCart: (item: any) => void;
  removeFromCart: (id: string) => void;
  setPhone: (v: string) => void;
  setName: (v: string) => void;
  setNotes: (v: string) => void;
  setAddressParts: (parts: Record<string, string>) => void;
  setPromo: (p: any) => void;
  setCheckoutStep: (s: 'cart' | 'delivery' | 'payment') => void;
  sameOrder: () => Promise<void>;
  fetchJson: (path: string, init?: RequestInit) => Promise<any>;
  /** Same-origin page fetch for the APNs token lifecycle API. */
  postJson?: (path: string, body: Record<string, unknown>) => Promise<NativeRequestResult>;
  /** مستوى العضوية كما تحسبه الصفحة (`getLoyaltyTier`). */
  tierOf?: (points: number) => any;
};

/** نفس شرط الويب: منتج «نفذت الكمية» أو موقوف لا يُضاف للسلة. */
export const isUnavailable = (p: any): boolean => !p || !!p.isOutOfStock || p.isActive === false;
/** نفس شرط الويب: السعر صفر يعني «حسب سعر السوق». */
export const isMarketPrice = (p: any): boolean => !(Number(p?.price) > 0);

const findProduct = (ctx: MenuCtx, id: string) => ctx.products.find((p: any) => String(p?.id) === id) || ctx.topProducts.find((p: any) => String(p?.id) === id);

function menuProduct(p: any) {
  return {
    id: String(p.id),
    name: String(p.name || ''),
    nameEn: String(p.nameEn || ''),
    price: Number(p.price) || 0,
    category: String(p.category || ''),
    options: Array.isArray(p.options) ? p.options.map(String) : [],
    extras: (Array.isArray(p.extras) ? p.extras : []).map((e: any) => ({ name: String(e?.name || ''), price: Number(e?.price) || 0 })),
    hasAddons: Array.isArray(p.addons) ? p.addons.length > 0 : !!p.addons && Object.keys(p.addons).length > 0,
    minOrderQty: Math.max(1, Number(p.minOrderQty) || 1),
    isNew: !!p.isNewProduct,
    featured: p.isMenuFeatured === true || p.featuredInMenu === true,
    prep: clip(p.preparationInstructions, 200),
    hasImage: !!imageOf(p),
    outOfStock: isUnavailable(p),
    marketPrice: isMarketPrice(p),
  };
}

function cartLine(item: any) {
  return {
    id: String(item.id),
    productId: String(item.productId || ''),
    name: String(item.name || ''),
    qty: Number(item.quantity) || 1,
    total: calculateItemTotalWithAddons(item),
    option: String(item.selectedOption || ''),
    extras: (item.selectedExtras || []).map((e: any) => String(e?.name || '')).filter(Boolean),
    addons: getVisibleAddons(item).map((a: any) => ({ name: String(a?.name || ''), qty: Number(a?.quantity) || 0 })),
    note: String(item.note || ''),
  };
}

function checkoutState(ctx: MenuCtx) {
  const a = ctx.address || {};
  const last = ctx.lastOrderInfo;
  const lastCount = Array.isArray(last?.items) ? last.items.length : 0;
  return {
    phone: String(ctx.customerPhone || ''),
    name: String(ctx.customerName || ''),
    notes: String(ctx.generalNotes || ''),
    address: {
      region: String(a.region || ''), block: String(a.block || ''), street: String(a.street || ''), avenue: String(a.avenue || ''),
      building: String(a.building || ''), floor: String(a.floor || ''), apartment: String(a.apartment || ''),
    },
    hasPin: !!(a.location || (a.lat && a.lng)),
    deliveryFee: Number(ctx.deliveryFee),
    itemsTotal: ctx.itemsTotal,
    discount: ctx.discountAmount,
    total: ctx.total,
    points: Number(ctx.customerPoints) || 0,
    // نفس سطر الصفحة «النقاط المتوقعة من هذا الطلب» ومستوى «رصيد نقاطك».
    expectedPoints: Math.max(0, Math.floor(Number(ctx.itemsTotal) || 0)),
    tier: tierName(ctx),
    locked: !!ctx.isLocked,
    promo: ctx.appliedPromo ? { code: String(ctx.appliedPromo.code || ''), type: String(ctx.appliedPromo.type || ''), value: Number(ctx.appliedPromo.value) || 0 } : null,
    store: ctx.store,
    freeDeliveryThreshold: Number(ctx.settings?.freeDeliveryThreshold || ctx.settings?.freeDeliveryLimit || 0),
    lastOrder: ctx.historicalOrdersCount > 1 && lastCount > 0 ? { count: lastCount, total: Number(last?.total || last?.amount || 0) } : null,
  };
}

function tierName(ctx: MenuCtx): string {
  if (!ctx.tierOf) return '';
  try {
    const t = ctx.tierOf(Number(ctx.customerPoints) || 0);
    return Number(t?.minPoints) > 0 ? clip(t?.name, 40) : '';
  } catch { return ''; }
}

/** نفس شروط زر «ادفع الآن» في خطوة العنوان، بنفس ترتيبها ونصوصها. */
export function deliveryProblem(ctx: Pick<MenuCtx, 'customerPhone' | 'deliveryFee' | 'address' | 'customerName' | 'store'>): string | null {
  const phone = String(ctx.customerPhone || '');
  const missing = getMissingAddressFields(ctx.address);
  if (phone.length < 8) return 'اكتب رقم تلفون صحيح من 8 أرقام';
  if (!isValidKuwaitPhone(phone)) return KUWAIT_PHONE_ERROR;
  if (ctx.deliveryFee === -1) return 'المنطقة غير مدرجة في مناطق التوصيل. اختر منطقة من القائمة.';
  if (missing.length > 0) return `كمل العنوان: ${missing.map((f) => f.label).join('، ')}`;
  if (!String(ctx.customerName || '').trim()) return 'اكتب اسمك';
  if (!ctx.store.isOpen) return ctx.store.message || 'المطعم مغلق حالياً';
  return null;
}

export async function routeMenuRequest(input: NativeRequestInput, ctx: MenuCtx): Promise<NativeRequestResult> {
  const url = new URL(input.path, 'http://native.invalid');
  const path = url.pathname;
  const method = input.method.toUpperCase();
  let body: any = {};
  if (input.body) {
    try { body = JSON.parse(input.body); } catch { return bad('BAD_JSON'); }
  }

  // The storefront and tracking page mount different native bridges; support the token lifecycle on either route.
  if (method === 'POST' && (path === '/native/track/live-activity/register' || path === '/native/track/live-activity/unregister')) {
    if (!ctx.postJson) return bad('LIVE_ACTIVITY_BRIDGE_UNAVAILABLE', 503);
    const endpoint = path.endsWith('/register')
      ? '/api/order-live-activity/register'
      : '/api/order-live-activity/unregister';
    return ctx.postJson(endpoint, body);
  }

  if (method === 'GET') {
    if (path === '/native/menu') {
      const list = ctx.products;
      const names = ctx.categoriesOf(list);
      const categories = names
        .map((name) => ({ name, count: list.filter((p: any) => ctx.normalizeCategory(p?.category) === name).length }))
        .filter((c) => c.count > 0);
      return json(200, {
        store: ctx.store,
        company: String(ctx.settings?.companyName || ctx.settings?.name || ''),
        categories,
        products: list.map(menuProduct),
        top: ctx.topProducts.map((p: any) => String(p?.id)).filter(Boolean),
        freeDeliveryThreshold: Number(ctx.settings?.freeDeliveryThreshold || 0),
        legal: { tradeName: LEGAL_TRADE_NAME_AR, registration: COMMERCIAL_REGISTRATION_NUMBER },
      });
    }
    if (path === '/native/menu/search') {
      const q = clip(url.searchParams.get('q'), 200).trim();
      if (!q) return json(200, { ids: [] });
      return json(200, { ids: ctx.smartMatches(ctx.products, q).map((p: any) => String(p?.id)).filter(Boolean) });
    }
    if (path === '/native/menu/image') {
      const id = clip(url.searchParams.get('id'), 160);
      const p = findProduct(ctx, id);
      if (!p) return bad('NOT_FOUND', 404);
      return json(200, { src: imageOf(p) });
    }
    if (path === '/native/cart') {
      return json(200, {
        items: ctx.cart.map(cartLine),
        count: ctx.cart.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
        itemsTotal: ctx.itemsTotal,
        discount: ctx.discountAmount,
        promo: ctx.appliedPromo ? { code: String(ctx.appliedPromo.code || ''), type: String(ctx.appliedPromo.type || ''), value: Number(ctx.appliedPromo.value) || 0 } : null,
        store: ctx.store,
        freeDeliveryThreshold: Number(ctx.settings?.freeDeliveryThreshold || 0),
      });
    }
    if (path === '/native/checkout/state') return json(200, checkoutState(ctx));
    if (path === '/native/regions') {
      const active = (Array.isArray(ctx.regions) ? ctx.regions : []).filter((r: any) => r?.isActive !== false);
      return json(200, {
        regions: active.map((r: any) => ({
          id: String(r.id ?? r.name),
          name: String(r.name || ''),
          fee: Number(r.finalPrice ?? r.deliveryPrice ?? r.cost ?? r.price ?? r.deliveryFee ?? 0) || 0,
        })).filter((r: any) => r.name),
        freeDelivery: ctx.settings?.isFreeDelivery === true,
      });
    }
  }

  if (method === 'POST') {
    if (path === '/native/product/quote') {
      const product = findProduct(ctx, clip(body.productId, 160));
      if (!product) return bad('NOT_FOUND', 404);
      const full = ctx.normalizeProduct(product);
      let state = body.state ? sanitizeSelection(body.state, full) : initialSelection(full);
      if (body.action && typeof body.action === 'object') state = applyAction(full, state, body.action as SelectionAction);
      return json(200, selectionView(full, state, ctx.cleanAddonLabel));
    }
    if (path === '/native/cart/add') {
      const product = findProduct(ctx, clip(body.productId, 160));
      if (!product) return bad('NOT_FOUND', 404);
      if (isUnavailable(product)) return json(409, { error: 'نفذت الكمية', code: 'OUT_OF_STOCK' });
      if (!ctx.store.isOpen) return json(403, { error: ctx.store.message || 'المطعم مغلق حالياً', code: 'STORE_CLOSED' });
      const full = ctx.normalizeProduct(product);
      const state = sanitizeSelection(body.state, full);
      const view = selectionView(full, state, ctx.cleanAddonLabel);
      if (!view.canAdd) return bad('ADDON_RULES', 422);
      const base = selectionItem(full, state) as any;
      ctx.addToCart({
        ...base,
        supplierId: product.supplierId,
        supplierName: product.supplierName || product.supplier,
        image: imageOf(product),
        preparationInstructions: product.preparationInstructions,
        product: ctx.normalizeProduct(product),
      });
      return json(200, { ok: true });
    }
    if (path === '/native/cart/remove') {
      const id = clip(body.id, 80);
      if (!ctx.cart.some((i) => i.id === id)) return bad('NOT_FOUND', 404);
      ctx.removeFromCart(id);
      return json(200, { ok: true });
    }
    if (path === '/native/cart/promo') {
      const code = clip(body.code, 60).trim();
      if (!code) return bad('EMPTY_CODE');
      try {
        const data = await ctx.fetchJson('/api/validate-promo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
        if (data?.success) { ctx.setPromo(data.promo); return json(200, { ok: true }); }
        return json(422, { error: data?.error || 'الكوبون مو صحيح', code: 'PROMO_INVALID' });
      } catch {
        return json(502, { error: 'ما قدرنا نتحقق من الكوبون', code: 'PROMO_UNREACHABLE' });
      }
    }
    if (path === '/native/cart/promo/clear') { ctx.setPromo(null); return json(200, { ok: true }); }
    if (path === '/native/checkout/fields') {
      if (typeof body.phone === 'string') {
        // نفس تنقية الصفحة: أرقام لاتينية فقط وحدّها ثمانية.
        const d = digits(body.phone.replace(/[٠-٩]/g, (c: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))));
        if (d.length <= 8) ctx.setPhone(d);
      }
      if (typeof body.name === 'string') ctx.setName(clip(body.name, 80));
      if (typeof body.notes === 'string') ctx.setNotes(clip(body.notes, 500));
      if (body.address && typeof body.address === 'object') {
        const keys = ['region', 'block', 'street', 'avenue', 'building', 'floor', 'apartment'];
        const parts: Record<string, string> = {};
        keys.forEach((k) => { if (typeof body.address[k] === 'string') parts[k] = clip(body.address[k], k === 'region' ? 80 : 40); });
        ctx.setAddressParts(parts);
      }
      return json(200, { ok: true });
    }
    if (path === '/native/checkout/step') {
      const step = String(body.step);
      if (step === 'cart' || step === 'delivery') { ctx.setCheckoutStep(step); return json(200, { ok: true }); }
      if (step === 'payment') {
        const problem = deliveryProblem(ctx);
        if (problem) return json(422, { error: problem, code: 'CHECKOUT_INCOMPLETE' });
        if (ctx.cart.length === 0) return json(422, { error: 'سلتك فاضية', code: 'EMPTY_CART' });
        ctx.setCheckoutStep('payment');
        return json(200, { ok: true });
      }
      return bad('BAD_STEP');
    }
    if (path === '/native/checkout/same-order') {
      await ctx.sameOrder();
      return json(200, { ok: true });
    }
  }
  return bad('NOT_FOUND', 404);
}

// MARK: - تتبع الطلبات (OrderPage)

export type TrackCtx = {
  statusText: (order: any) => string;
  fetchJson: (path: string) => Promise<any>;
  loyaltyTiers: any[];
  repay: (order: any) => Promise<{ ok: boolean; error?: string }>;
  reorder: (id: string) => void;
  openOnWeb: (order: any) => boolean;
  /** Same-origin page fetch for the small APNs token lifecycle API. */
  postJson?: (path: string, body: Record<string, unknown>) => Promise<NativeRequestResult>;
};

/** آخر جواب تتبع (الخام): أزرار الدفع وإعادة الطلب تعمل على سجلاته لا على ما يرسله الأصلي. */
let lastRaw: any[] = [];
/** طلبات «ادفع الآن» الجارية: ضغطة ثانية على الطلب نفسه لا تنشئ رابط دفع ثانياً. */
const repaying = new Set<string>();

/** الطلب كما يحتاجه الأصلي: بلا صور ولا حقول ثقيلة. المجاميع من دوال الصفحة. */
export function slimOrder(order: any, statusText: (o: any) => string, viewer?: (phone: string) => boolean) {
  const items: any[] = Array.isArray(order?.items) ? order.items : [];
  const text = statusText(order);
  const splits = safeSplits(order);
  const status = deriveOrderStatus(text, String(order?.status || ''), splits);
  const free = order?.deliveryType === 'free' || order?.isFreeDelivery === true || Number(order?.deliveryFee) === 0;
  const itemsTotal = items.reduce((s, i) => s + calculateItemTotalWithAddons(i), 0);
  const addr = order?.address && typeof order.address === 'object' ? order.address : {};
  // What the Live Activity follows (qatya time, the draw, the delivery appointment): read-only facts, no name or amount.
  const live = orderLiveMoment(order, status, viewer);
  return {
    id: String(order?.id || ''),
    ref: orderReference(order),
    invoiceId: String(order?.invoiceId || ''),
    createdAt: String(order?.createdAt || order?.date || ''),
    name: String(order?.customerName || ''),
    phone: digits(order?.customerPhone || order?.phone).slice(-8),
    notes: clip(order?.notes || order?.generalNotes, 500),
    status,
    total: order?.deliveryType === 'free' ? itemsTotal : Number(order?.total) || 0,
    itemsTotal,
    deliveryFee: free ? 0 : Number(order?.deliveryFee) || 0,
    paid: String(order?.paymentStatus || '') === 'paid',
    address: {
      region: String(addr.region || ''), block: String(addr.block || ''), street: String(addr.street || ''), avenue: String(addr.avenue || ''),
      building: String(addr.building || ''), floor: String(addr.floor || ''), apartment: String(addr.apartment || ''),
    },
    addressExtra: clip(addr.extraDetails, 300),
    addressText: typeof order?.address === 'string' ? clip(order.address, 300) : '',
    items: items.map((i: any) => ({
      name: String(i?.name || i?.productName || i?.product?.name || ''),
      qty: Math.max(1, Number(i?.quantity) || 1),
      total: calculateItemTotalWithAddons(i),
      option: String(i?.selectedOption || ''),
      note: String(i?.note || i?.itemNotes || ''),
      extras: [...(i?.selectedExtras || [])].map((e: any) => String(e?.name || '')).filter(Boolean),
      addons: getVisibleAddons(i).map((a: any) => ({ name: String(a?.name || ''), qty: Number(a?.quantity) || 0 })),
    })),
    splits: splits.map((sp: any) => ({ name: String(sp?.name || ''), amount: Number(sp?.amount) || 0, status: String(sp?.status || '') })),
    ...(Object.keys(live).length ? { live } : {}),
  };
}

export async function routeTrackRequest(input: NativeRequestInput, ctx: TrackCtx): Promise<NativeRequestResult> {
  const url = new URL(input.path, 'http://native.invalid');
  const path = url.pathname;
  const method = input.method.toUpperCase();
  let body: any = {};
  if (input.body) {
    try { body = JSON.parse(input.body); } catch { return bad('BAD_JSON'); }
  }

  if (method === 'GET') {
    if (path === '/native/track') {
      const phone = digits(url.searchParams.get('phone')).slice(-8);
      const orderId = clip(url.searchParams.get('order_id'), 80).trim();
      if (phone.length < 8 && !orderId) return json(200, { orders: [] });
      const q = new URLSearchParams();
      if (phone.length === 8) q.set('phone', phone);
      if (orderId) q.set('order_id', orderId);
      const data = await ctx.fetchJson(`/api/track-orders?${q.toString()}`);
      if (!Array.isArray(data)) return json(502, { error: 'BAD_TRACK_ANSWER', code: 'BAD_TRACK_ANSWER' });
      lastRaw = data;
      const viewer = phone.length === 8 ? (candidate: string) => digits(candidate).slice(-8) === phone : undefined;
      return json(200, { orders: data.map((o) => slimOrder(o, ctx.statusText, viewer)) });
    }
    if (path === '/native/track/profile') {
      const phone = digits(url.searchParams.get('phone')).slice(-8);
      if (phone.length < 8) return json(200, { points: null, tiers: ctx.loyaltyTiers, squad: null });
      let points: number | null = null;
      try {
        const data = await ctx.fetchJson(`/api/customers?phone=${encodeURIComponent(phone)}`);
        if (Array.isArray(data) && data.length > 0) {
          const best = [...data].sort((a: any, b: any) => String(b.lastUpdated || '').localeCompare(String(a.lastUpdated || '')))[0];
          points = Math.round(best.loyaltyPoints !== undefined ? best.loyaltyPoints : (best.points || 0));
        } else points = 0;
      } catch { points = null; }
      let squad: any = null;
      try {
        const g = await ctx.fetchJson(`/api/squad-gamification?phone=${encodeURIComponent(phone)}`);
        if (g?.mySquad) squad = { name: String(g.mySquad.name || ''), rank: Number(g.myRank) || 0 };
      } catch { squad = null; }
      return json(200, { points, tiers: ctx.loyaltyTiers, squad });
    }
  }

  if (method === 'POST') {
    if (path === '/native/track/live-activity/register' || path === '/native/track/live-activity/unregister') {
      if (!ctx.postJson) return bad('LIVE_ACTIVITY_BRIDGE_UNAVAILABLE', 503);
      const endpoint = path.endsWith('/register')
        ? '/api/order-live-activity/register'
        : '/api/order-live-activity/unregister';
      return ctx.postJson(endpoint, body);
    }
    const id = clip(body.id, 80);
    const order = lastRaw.find((o: any) => String(o?.id) === id || String(o?.invoiceId) === id);
    if (path === '/native/track/repay') {
      if (!order) return bad('NOT_FOUND', 404);
      const key = String(order.id || order.invoiceId || id);
      if (repaying.has(key)) return json(200, { ok: true });
      repaying.add(key);
      try {
        const r = await ctx.repay(order);
        return r.ok ? json(200, { ok: true }) : json(422, { error: r.error || 'ما قدرنا ننشئ رابط دفع جديد.', code: 'REPAY_FAILED' });
      } finally {
        repaying.delete(key);
      }
    }
    if (path === '/native/track/reorder') {
      if (!order) return bad('NOT_FOUND', 404);
      ctx.reorder(String(order.invoiceId || order.id));
      return json(200, { ok: true });
    }
    if (path === '/native/track/open-web') {
      if (!order) return bad('NOT_FOUND', 404);
      return json(200, { ok: ctx.openOnWeb(order) });
    }
  }
  return bad('NOT_FOUND', 404);
}

export { REQUIRED_ADDRESS_FIELDS };
