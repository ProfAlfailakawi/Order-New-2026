import { useEffect, useState } from "react";
import { Moon, Sun, SunMoon, X } from "lucide-react";
import { NATIVE_ACCOUNT_EVENT } from "../native/orderNav";
import { THEME_PREF_EVENT, readThemePref, setThemePref, type ThemePref } from "../lib/themePref";

const OPTIONS: { pref: ThemePref; label: string; Icon: typeof Sun }[] = [
  { pref: "auto", label: "تلقائي", Icon: SunMoon },
  { pref: "light", label: "نهاري", Icon: Sun },
  { pref: "dark", label: "ليلي", Icon: Moon },
];

/** «الحساب والإعدادات» من الغلاف الأصلي: المظهر (تلقائي / نهاري / ليلي) في أي صفحة، لا في المنيو وحدها. */
export function NativeAccountSheet() {
  const [open, setOpen] = useState(false);
  const [pref, setPref] = useState<ThemePref>(() => readThemePref());

  useEffect(() => {
    const show = () => {
      setPref(readThemePref());
      setOpen(true);
    };
    const sync = () => setPref(readThemePref());
    window.addEventListener(NATIVE_ACCOUNT_EVENT, show);
    window.addEventListener(THEME_PREF_EVENT, sync);
    return () => {
      window.removeEventListener(NATIVE_ACCOUNT_EVENT, show);
      window.removeEventListener(THEME_PREF_EVENT, sync);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return (
    <div
      dir="rtl"
      className="native-account-sheet fixed inset-0 z-[300] flex items-end justify-center sm:items-center bg-black/45 p-3"
      onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="native-account-title"
        className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-4 shadow-2xl"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mb-2 flex items-center justify-between">
          <h2 id="native-account-title" className="text-base font-extrabold text-stone-800">
            الحساب والإعدادات
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="إغلاق"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-stone-600"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p id="native-account-theme" className="px-1 pb-1.5 text-sm font-bold text-stone-700">
          المظهر
        </p>
        <div role="radiogroup" aria-labelledby="native-account-theme" className="flex flex-col gap-1">
          {OPTIONS.map(({ pref: p, label, Icon }) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={p === pref}
              onClick={() => {
                setThemePref(p);
                setPref(p);
              }}
              className={`flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-sm font-bold ${
                p === pref ? "bg-brand text-white" : "text-stone-700 hover:bg-stone-100"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
