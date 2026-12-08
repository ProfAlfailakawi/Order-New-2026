import { useEffect, useRef, useState } from 'react';
import { isAppleNativeShell } from '../lib/appleNativeShell';
import { buildNativeData, clearNativeData, publishNativeData, registerNativeRequest, type NativeRequestResult } from './nativeData';
import { routeMenuRequest, routeTrackRequest, type MenuCtx, type TrackCtx } from './orderNativeRoutes';

/** كل قراءة تذهب من الصفحة نفسها إلى `/api/*` (نفس الأصل)، بلا رموز ولا ترويسات تخرج إلى Swift. */
export const pageFetchJson = async (path: string, init?: RequestInit) => {
  const res = await fetch(path, { cache: 'no-store', ...init });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`NOT_JSON_${res.status}`); }
};

/** Same-origin API write executed by the page so cookies and browser security context stay attached. */
export const pagePostJson = async (path: string, body: Record<string, unknown>): Promise<NativeRequestResult> => {
  const res = await fetch(path, {
    method: 'POST', cache: 'no-store', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, type: res.headers.get('content-type') || 'application/json', text: await res.text() };
};

const pageLocale = () => {
  try { return (document.documentElement.lang || 'ar').toLowerCase().slice(0, 2); } catch { return 'ar'; }
};

type PublishInput = { phone: string; path: 'menu' | 'cart' | 'track' | ''; cartCount: number; storeOpen: boolean; cartRev: number };

function usePublish(enabled: boolean, p: PublishInput) {
  useEffect(() => {
    if (!enabled) return;
    publishNativeData(buildNativeData({ phone: p.phone, locale: pageLocale(), path: p.path, cartCount: p.cartCount, cartRev: p.cartRev, storeOpen: p.storeOpen }));
  }, [enabled, p.phone, p.path, p.cartCount, p.cartRev, p.storeOpen]);
  useEffect(() => () => { if (enabled) clearNativeData(); }, [enabled]);
}

/** المنيو والسلة والعنوان: يُركَّب مرة واحدة داخل CustomerSite. خارج غلاف Apple لا يفعل شيئًا. */
export function useMenuNativeBridge(input: Omit<MenuCtx, 'fetchJson'> & { blocked: boolean; isCheckout: boolean }) {
  const enabled = isAppleNativeShell();
  const ctx = useRef<MenuCtx>({} as MenuCtx);
  ctx.current = { ...input, fetchJson: pageFetchJson, postJson: pagePostJson };
  const [rev, setRev] = useState(0);
  useEffect(() => { setRev((n) => n + 1); }, [input.cart]);

  useEffect(() => {
    if (!enabled) return;
    return registerNativeRequest((i) => routeMenuRequest(i, ctx.current));
  }, [enabled]);

  usePublish(enabled, {
    phone: input.customerPhone,
    path: input.blocked ? '' : input.isCheckout ? 'cart' : 'menu',
    cartCount: input.cart.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
    storeOpen: input.store.isOpen,
    cartRev: rev,
  });
}

/** تتبع الطلبات: يُركَّب مرة واحدة داخل OrderPage. */
export function useTrackNativeBridge(input: Omit<TrackCtx, 'fetchJson'> & { blocked: boolean; phone: string }) {
  const enabled = isAppleNativeShell();
  const ctx = useRef<TrackCtx>({} as TrackCtx);
  ctx.current = { ...input, fetchJson: pageFetchJson, postJson: pagePostJson };

  useEffect(() => {
    if (!enabled) return;
    return registerNativeRequest((i) => routeTrackRequest(i, ctx.current));
  }, [enabled]);

  usePublish(enabled, { phone: input.phone, path: input.blocked ? '' : 'track', cartCount: 0, storeOpen: true, cartRev: 0 });
}
