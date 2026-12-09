import { describe, it, expect, beforeEach } from 'vitest';
import { buildNativeData, isNativeRequest, json } from '../native/nativeData';
import { applyAction, canAdd, initialSelection, sanitizeSelection, selectionItem, selectionView } from '../native/productSelection';
import { deriveOrderStatus, orderReference } from '../native/orderStatus';
import { deliveryProblem, routeMenuRequest, routeTrackRequest, slimOrder, type MenuCtx } from '../native/orderNativeRoutes';
import { calculateItemTotalWithAddons } from '../utils/priceCalculation';
import { slimCartForStorage } from '../native/cartPersist';

describe('قائمة السماح للطلبات الأصلية', () => {
  it('تقبل المسارات المعرّفة فقط', () => {
    expect(isNativeRequest('GET', '/native/menu')).toBe(true);
    expect(isNativeRequest('POST', '/native/cart/add')).toBe(true);
    expect(isNativeRequest('POST', '/native/track/live-activity/register')).toBe(true);
    expect(isNativeRequest('POST', '/native/track/live-activity/unregister')).toBe(true);
    expect(isNativeRequest('POST', '/native/menu')).toBe(false);
    expect(isNativeRequest('GET', '/api/orders')).toBe(false);
    expect(isNativeRequest('GET', 'https://evil.example/native/menu')).toBe(false);
    expect(isNativeRequest('GET', '/native/../api/orders')).toBe(false);
    expect(isNativeRequest('GET', '/native//menu')).toBe(false);
    expect(isNativeRequest('DELETE', '/native/cart')).toBe(false);
  });

  it('نص البحث يقبل نفس صيغ الويب (نقاط متتابعة وشرطتان)', () => {
    expect(isNativeRequest('GET', '/native/menu/search?q=' + encodeURIComponent('مجبوس..دجاج'))).toBe(true);
    expect(isNativeRequest('GET', '/native/menu/search?q=a//b')).toBe(true);
    expect(isNativeRequest('GET', '/native/track?phone=55512345&order_id=ORD-1')).toBe(true);
  });

  it('لقطة البيانات: رقم ثماني خانات فقط، ووجهة معروفة فقط', () => {
    expect(buildNativeData({ phone: '+965 5551 2345', path: 'menu' }).account).toBe('55512345');
    expect(buildNativeData({ phone: '123' }).account).toBeNull();
    expect(buildNativeData({ path: 'cart' as any }).path).toBe('cart');
    expect(buildNativeData({ path: 'admin' as any }).path).toBe('');
    expect(buildNativeData({ cartCount: -4 }).cartCount).toBe(0);
  });
});

const product = {
  id: 'p1', name: 'مجبوس دجاج', price: 2.5, options: ['عادي', 'حار'], extras: [{ name: 'لبن', price: 0.25 }],
  addons: [
    { id: 'a-req', name: 'رز إضافي', price: 0.5, isRequired: true, minQuantity: 1 },
    { id: 'a-opt', name: 'سلطة', price: 0.4 },
    { id: 'a-big', name: 'صوص للكميات', price: 0.2, quantityRule: { enabled: true, minProductQty: 3, maxProductQtyPerAddon: 1, mode: 'optional' } },
  ],
};

describe('اختيار المنتج (نفس قواعد ProductModal)', () => {
  it('الحالة الابتدائية: الإضافة الإلزامية مختارة، الخيار الأول', () => {
    const s = initialSelection(product);
    expect(s.option).toBe('عادي');
    expect(s.addonIds).toEqual(['a-req']);
    expect(s.addonQty['a-req']).toBe(1);
  });

  it('المجموع يطابق calculateItemTotalWithAddons حرفيًا', () => {
    let s = initialSelection(product);
    s = applyAction(product, s, { type: 'quantity', value: 3 });
    s = applyAction(product, s, { type: 'extra', name: 'لبن' });
    s = applyAction(product, s, { type: 'addon', id: 'a-opt' });
    const v = selectionView(product, s);
    expect(v.total).toBeCloseTo(calculateItemTotalWithAddons(selectionItem(product, s)), 6);
    expect(v.total).toBeGreaterThan(2.5 * 3);
  });

  it('الإضافة الإلزامية لا تُزال، والاختيارية تُزال بإنقاص كميتها', () => {
    let s = initialSelection(product);
    s = applyAction(product, s, { type: 'addon', id: 'a-req' });
    expect(s.addonIds).toContain('a-req');
    s = applyAction(product, s, { type: 'addon', id: 'a-opt' });
    expect(s.addonIds).toContain('a-opt');
    s = applyAction(product, s, { type: 'addonQty', id: 'a-opt', delta: -1 });
    expect(s.addonIds).not.toContain('a-opt');
  });

  it('إضافة بقاعدة كمية غير متاحة تحت الحد الأدنى ثم تتاح', () => {
    let s = initialSelection(product);
    expect(selectionView(product, s).addons.find((a) => a.key === 'a-big')?.available).toBe(false);
    s = applyAction(product, s, { type: 'addon', id: 'a-big' });
    expect(s.addonIds).not.toContain('a-big');
    s = applyAction(product, s, { type: 'quantity', value: 3 });
    expect(selectionView(product, s).addons.find((a) => a.key === 'a-big')?.available).toBe(true);
    expect(canAdd(product, s)).toBe(true);
  });

  it('الحالة القادمة من الأصلي تُنقّى: خيار وإضافات غير معروفة تُسقط', () => {
    const s = sanitizeSelection({ quantity: 99999, option: 'مجهول', extras: ['x', 'لبن'], addonIds: ['zzz', 'a-opt'], addonQty: { zzz: 5, 'a-opt': 2 } }, product);
    expect(s.quantity).toBe(999);
    expect(s.option).toBe('عادي');
    expect(s.extras).toEqual(['لبن']);
    expect(s.addonIds).toEqual(expect.arrayContaining(['a-opt', 'a-req']));
    expect(s.addonIds).not.toContain('zzz');
  });
});

const baseCtx = (over: Partial<MenuCtx> = {}): MenuCtx => {
  const added: any[] = [];
  const ctx: any = {
    products: [product], topProducts: [], settings: { freeDeliveryThreshold: 10 }, regions: [{ id: 'r1', name: 'السالمية', finalPrice: 1.5 }, { id: 'r2', name: 'قديمة', isActive: false }],
    cart: [], customerPhone: '', customerName: '', generalNotes: '', address: {}, deliveryFee: 0, itemsTotal: 0, discountAmount: 0, total: 0,
    customerPoints: 0, isLocked: false, appliedPromo: null, lastOrderInfo: null, historicalOrdersCount: 0,
    store: { isOpen: true, message: '' },
    categoriesOf: () => ['الولائم'], normalizeCategory: (v: any) => String(v || 'عام'), smartMatches: (l: any[]) => l, cleanAddonLabel: (v: any) => String(v),
    normalizeProduct: (p: any) => p, addToCart: (i: any) => added.push(i), removeFromCart: () => {}, setPhone: () => {}, setName: () => {}, setNotes: () => {},
    setAddressParts: () => {}, setPromo: () => {}, setCheckoutStep: () => {}, sameOrder: async () => {}, fetchJson: async () => ({}),
    ...over,
  };
  ctx.__added = added;
  return ctx;
};
const call = (ctx: MenuCtx, method: string, path: string, body?: any) => routeMenuRequest({ method, path, body: body ? JSON.stringify(body) : null }, ctx);

describe('طرق المنيو والسلة في الصفحة', () => {
  it('المنيو بلا صور، والصورة تُطلب على حدة', async () => {
    const ctx = baseCtx({ products: [{ ...product, image: 'data:image/png;base64,AAAA' }] });
    const menu = JSON.parse((await call(ctx, 'GET', '/native/menu')).text);
    expect(JSON.stringify(menu)).not.toContain('base64');
    expect(menu.products[0].hasImage).toBe(true);
    const img = JSON.parse((await call(ctx, 'GET', '/native/menu/image?id=p1')).text);
    expect(img.src).toContain('base64');
    expect((await call(ctx, 'GET', '/native/menu/image?id=missing')).status).toBe(404);
  });

  it('نفذت الكمية: المنيو يحمل العلامة والإضافة للسلة تُرفض', async () => {
    const ctx = baseCtx({ products: [{ ...product, isOutOfStock: true }, { ...product, id: 'p2', isActive: false }, { ...product, id: 'p3', price: 0 }] });
    const menu = JSON.parse((await call(ctx, 'GET', '/native/menu')).text);
    expect(menu.products.map((p: any) => p.outOfStock)).toEqual([true, true, false]);
    expect(menu.products.map((p: any) => p.marketPrice)).toEqual([false, false, true]);
    const r1 = await call(ctx, 'POST', '/native/cart/add', { productId: 'p1', state: {} });
    expect(r1.status).toBe(409);
    expect(JSON.parse(r1.text).code).toBe('OUT_OF_STOCK');
    expect((await call(ctx, 'POST', '/native/cart/add', { productId: 'p2', state: {} })).status).toBe(409);
    expect((ctx as any).__added).toHaveLength(0);
  });

  it('حالة الدفع: النقاط المتوقعة ومستوى العضوية والسجل التجاري', async () => {
    const ctx = baseCtx({ itemsTotal: 12.75, customerPoints: 600, tierOf: (p: number) => (p >= 500 ? { name: 'الذهبية', minPoints: 500 } : { name: 'البرونزية', minPoints: 0 }) });
    const st = JSON.parse((await call(ctx, 'GET', '/native/checkout/state')).text);
    expect(st.expectedPoints).toBe(12);
    expect(st.tier).toBe('الذهبية');
    const low = JSON.parse((await call(baseCtx({ customerPoints: 5, tierOf: () => ({ name: 'البرونزية', minPoints: 0 }) }), 'GET', '/native/checkout/state')).text);
    expect(low.tier).toBe('');
    const menu = JSON.parse((await call(baseCtx(), 'GET', '/native/menu')).text);
    expect(menu.legal.registration).toBeTruthy();
  });

  it('المناطق: النشطة فقط مع الرسوم', async () => {
    const r = JSON.parse((await call(baseCtx(), 'GET', '/native/regions')).text);
    expect(r.regions).toEqual([{ id: 'r1', name: 'السالمية', fee: 1.5 }]);
  });

  it('الإضافة للسلة: ترفض المتجر المغلق وقواعد الإضافات، وتقبل الصحيح', async () => {
    const closed = baseCtx({ store: { isOpen: false, message: 'مغلق' } });
    expect((await call(closed, 'POST', '/native/cart/add', { productId: 'p1', state: {} })).status).toBe(403);
    const ctx = baseCtx();
    const ok = await call(ctx, 'POST', '/native/cart/add', { productId: 'p1', state: { quantity: 2, option: 'حار' } });
    expect(ok.status).toBe(200);
    const item = (ctx as any).__added[0];
    expect(item.productId).toBe('p1');
    expect(item.quantity).toBe(2);
    expect(item.selectedOption).toBe('حار');
    expect((await call(ctx, 'POST', '/native/cart/add', { productId: 'nope' })).status).toBe(404);
  });

  it('خطوة الدفع: نفس شروط الصفحة بنفس الترتيب', () => {
    const base = { customerPhone: '', deliveryFee: 0, address: {}, customerName: '', store: { isOpen: true, message: '' } };
    expect(deliveryProblem(base)).toBe('اكتب رقم تلفون صحيح من 8 أرقام');
    expect(deliveryProblem({ ...base, customerPhone: '11111111' })).toContain('كويتي');
    expect(deliveryProblem({ ...base, customerPhone: '55512345', deliveryFee: -1 })).toBe('المنطقة غير مدرجة في مناطق التوصيل. اختر منطقة من القائمة.');
    expect(deliveryProblem({ ...base, customerPhone: '55512345', address: { region: 'س' } })).toContain('القطعة');
    expect(deliveryProblem({ ...base, customerPhone: '55512345', address: { region: 'س', block: '1', street: '2', building: '3' } })).toBe('اكتب اسمك');
    expect(deliveryProblem({ customerPhone: '55512345', deliveryFee: 1, address: { region: 'س', block: '1', street: '2', building: '3' }, customerName: 'أحمد', store: { isOpen: false, message: 'مغلق الآن' } })).toBe('مغلق الآن');
    expect(deliveryProblem({ customerPhone: '55512345', deliveryFee: 1, address: { region: 'س', block: '1', street: '2', building: '3' }, customerName: 'أحمد', store: { isOpen: true, message: '' } })).toBeNull();
  });

  it('الانتقال للدفع يرفض الناقص ويقبل الكامل', async () => {
    let step = '';
    const incomplete = baseCtx({ setCheckoutStep: (s) => { step = s; } });
    expect((await call(incomplete, 'POST', '/native/checkout/step', { step: 'payment' })).status).toBe(422);
    expect(step).toBe('');
    const item: any = { id: 'i1', productId: 'p1', name: 'x', quantity: 1, price: 1, selectedExtras: [] };
    const full = baseCtx({
      cart: [item], customerPhone: '55512345', customerName: 'أحمد', deliveryFee: 1.5,
      address: { region: 'السالمية', block: '1', street: '2', building: '3' }, setCheckoutStep: (s) => { step = s; },
    });
    expect((await call(full, 'POST', '/native/checkout/step', { step: 'payment' })).status).toBe(200);
    expect(step).toBe('payment');
  });

  it('الحقول: الجوال أرقام لاتينية فقط وحده ثمانية', async () => {
    let phone = 'unset';
    const ctx = baseCtx({ setPhone: (v) => { phone = v; } });
    await call(ctx, 'POST', '/native/checkout/fields', { phone: '٥٥٥١٢٣٤٥' });
    expect(phone).toBe('55512345');
    phone = 'unset';
    await call(ctx, 'POST', '/native/checkout/fields', { phone: '555123456' });
    expect(phone).toBe('unset');
  });
});

describe('تتبع الطلبات', () => {
  const raw = {
    id: 'ORD-7K2A9', customerName: 'سارة', total: 7.5, deliveryFee: 1.5, status: 'جديد', createdAt: '2026-12-01T10:00:00Z',
    items: [{ name: 'مجبوس', quantity: 2, price: 3, selectedExtras: [], product: { image: 'data:image/png;base64,ZZZ' } }],
    address: { region: 'حولي', block: '3' },
  };
  const text = (o: any) => (o.status === 'جديد' ? 'بانتظار الدفع' : String(o.status));

  it('الطلب الخفيف بلا صور ومجاميعه من دوال الصفحة', () => {
    const slim = slimOrder(raw, text);
    expect(JSON.stringify(slim)).not.toContain('base64');
    expect(slim.items[0].total).toBeCloseTo(6, 6);
    expect(slim.ref).toBe('ORD-K2A9');
    expect(slim.status.needsPayment).toBe(true);
    expect(slim.status.kind).toBe('waiting');
  });

  it('تفاصيل الطلب: الملاحظات والهاتف وتفاصيل العنوان كما تعرضها صفحة التتبع', () => {
    const slim = slimOrder({ ...raw, customerPhone: '+965 5551 2345', notes: 'بدون بصل', address: { region: 'حولي', block: '3', extraDetails: 'الباب الأخضر' } }, text);
    expect(slim.phone).toBe('55512345');
    expect(slim.notes).toBe('بدون بصل');
    expect(slim.addressExtra).toBe('الباب الأخضر');
    expect(slimOrder({ ...raw, address: 'حولي ق3' }, text).addressText).toBe('حولي ق3');
  });

  it('خطوات الحالة: ملغي وفاشل ومدفوع وقطية', () => {
    expect(deriveOrderStatus('ملغي', 'ملغي', []).steps.find((s) => s.key === 'payment')?.state).toBe('returned');
    expect(deriveOrderStatus('فشل في عملية الدفع', '', []).kind).toBe('failed');
    const paid = deriveOrderStatus('تم الدفع بنجاح', 'تم الدفع', []);
    expect(paid.steps.every((s) => s.key === 'delivered' ? s.state === 'pending' : s.state === 'done')).toBe(true);
    expect(paid.canReorder).toBe(true);
    const q = deriveOrderStatus('قيد تجميع القطية', '', [{ status: 'paid' }, { status: 'pending' }]);
    expect(q.steps[1].badge).toBe('1/2');
    expect(q.canReorder).toBe(false);
    expect(deriveOrderStatus('تم التوصيل', 'تم التوصيل', []).steps.at(-1)?.state).toBe('done');
  });

  it('مرجع الطلب ORD-xxxx', () => { expect(orderReference({ id: 'inv-abc12345' })).toBe('ORD-2345'); expect(orderReference({})).toBe('ORD-0000'); });

  it('التتبع يرفض الطلب بلا جوال ولا رقم طلب، ولا يعيد غير ما طُلب', async () => {
    const calls: string[] = [];
    const ctx: any = { statusText: text, fetchJson: async (p: string) => { calls.push(p); return [raw]; }, loyaltyTiers: [], repay: async () => ({ ok: true }), reorder: () => {}, openOnWeb: () => true };
    const none = await routeTrackRequest({ method: 'GET', path: '/native/track' }, ctx);
    expect(JSON.parse(none.text).orders).toEqual([]);
    expect(calls).toEqual([]);
    const some = await routeTrackRequest({ method: 'GET', path: '/native/track?phone=55512345' }, ctx);
    expect(calls[0]).toBe('/api/track-orders?phone=55512345');
    expect(JSON.parse(some.text).orders).toHaveLength(1);
    // الأزرار تعمل على سجلات آخر جواب فقط
    expect((await routeTrackRequest({ method: 'POST', path: '/native/track/repay', body: JSON.stringify({ id: 'ORD-7K2A9' }) }, ctx)).status).toBe(200);
    expect((await routeTrackRequest({ method: 'POST', path: '/native/track/repay', body: JSON.stringify({ id: 'غريب' }) }, ctx)).status).toBe(404);
  });

  it('تسجيل Live Activity يمر عبر POST same-origin المعتمد ويحفظ حالة HTTP', async () => {
    const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
    const ctx: any = {
      statusText: text, fetchJson: async () => [], loyaltyTiers: [], repay: async () => ({ ok: true }), reorder: () => {}, openOnWeb: () => true,
      postJson: async (path: string, body: Record<string, unknown>) => {
        calls.push({ path, body });
        return { status: 201, type: 'application/json', text: '{"ok":true}' };
      },
    };
    const body = { phone: '55512345', orderId: 'ORD-7K2A9', activityId: 'activity-1', token: 'a'.repeat(64), language: 'ar' };
    const registered = await routeTrackRequest({ method: 'POST', path: '/native/track/live-activity/register', body: JSON.stringify(body) }, ctx);
    expect(registered.status).toBe(201);
    expect(calls[0]).toEqual({ path: '/api/order-live-activity/register', body });
    const removed = await routeTrackRequest({ method: 'POST', path: '/native/track/live-activity/unregister', body: JSON.stringify({ activityId: body.activityId, token: body.token }) }, ctx);
    expect(removed.status).toBe(201);
    expect(calls[1].path).toBe('/api/order-live-activity/unregister');

    const storefront = baseCtx({ postJson: async (path: string, input: Record<string, unknown>) => {
      calls.push({ path, body: input });
      return { status: 200, type: 'application/json', text: '{"ok":true}' };
    } } as any);
    const fromHome = await routeMenuRequest({ method: 'POST', path: '/native/track/live-activity/register', body: JSON.stringify(body) }, storefront);
    expect(fromHome.status).toBe(200);
    expect(calls.at(-1)?.path).toBe('/api/order-live-activity/register');
  });

  it('ضغطتان على «ادفع الآن» لا تنشئان إلا رابط دفع واحداً', async () => {
    let repays = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const ctx: any = { statusText: text, fetchJson: async () => [raw], loyaltyTiers: [], repay: async () => { repays += 1; await gate; return { ok: true }; }, reorder: () => {}, openOnWeb: () => true };
    await routeTrackRequest({ method: 'GET', path: '/native/track?phone=55512345' }, ctx);
    const body = JSON.stringify({ id: 'ORD-7K2A9' });
    const first = routeTrackRequest({ method: 'POST', path: '/native/track/repay', body }, ctx);
    const second = await routeTrackRequest({ method: 'POST', path: '/native/track/repay', body }, ctx);
    expect(second.status).toBe(200);
    expect(repays).toBe(1);
    release();
    expect((await first).status).toBe(200);
    // بعد انتهاء الأولى يعود الزر للعمل (فشل الدفع مثلاً)
    await routeTrackRequest({ method: 'POST', path: '/native/track/repay', body }, ctx);
    expect(repays).toBe(2);
  });
});

describe('سلة غلاف Apple', () => {
  beforeEach(() => { /* لا حالة مشتركة */ });
  it('الحفظ بلا صور ثقيلة وبلا مساس بالأصل', () => {
    const big = 'data:image/png;base64,' + 'A'.repeat(2000);
    const cart: any[] = [{ id: 'a', productId: 'p', quantity: 1, image: big, product: { id: 'p', image: big, imageUrl: 'https://x/y.jpg' } }];
    const slim = slimCartForStorage(cart);
    expect(slim[0].image).toBe('');
    expect(slim[0].product.image).toBe('');
    expect(slim[0].product.imageUrl).toBe('https://x/y.jpg');
    expect(cart[0].image).toBe(big);
  });
  it('json() يغلّف الجواب', () => { expect(json(201, { a: 1 })).toEqual({ status: 201, type: 'application/json', text: '{"a":1}' }); });
});
