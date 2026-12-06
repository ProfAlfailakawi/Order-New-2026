/**
 * «المظهر»: تلقائي (يتبع الجهاز، وهو الأصل) أو نهاري أو ليلي.
 * public/theme-boot.js يطبّقه قبل أول رسم على html[data-theme]، وهذا الملف يغيّره من الواجهة
 * ويعلنه للغلاف الأصلي (themePref في src/native/nativeNav.ts).
 */
import { publishThemePref } from "../native/nativeNav";

export type ThemePref = "auto" | "light" | "dark";
const KEY = "alturath.theme";
export const THEME_PREF_EVENT = "theme-pref-changed";

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark") return v;
  } catch {
    /* تخزين غير متاح */
  }
  return "auto";
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* يبقى للجلسة */
  }
  (window as unknown as { __applyThemePref?: () => void }).__applyThemePref?.();
  publishThemePref(pref);
  window.dispatchEvent(new Event(THEME_PREF_EVENT));
}

/** يعلن التفضيل الحالي للغلاف عند الإقلاع وكلما تغيّر (ومنه تغيّر مظهر الجهاز). */
export function installThemePref() {
  if (typeof window === "undefined") return;
  publishThemePref(readThemePref());
  window.addEventListener(THEME_PREF_EVENT, () => publishThemePref(readThemePref()));
}
