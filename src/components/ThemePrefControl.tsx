import { useEffect, useRef, useState } from "react";
import { Moon, Sun, SunMoon } from "lucide-react";
import { THEME_PREF_EVENT, readThemePref, setThemePref, type ThemePref } from "../lib/themePref";

const OPTIONS: { pref: ThemePref; label: string }[] = [
  { pref: "auto", label: "تلقائي" },
  { pref: "light", label: "نهاري" },
  { pref: "dark", label: "ليلي" },
];

function PrefIcon({ pref, className = "w-3.5 h-3.5" }: { pref: ThemePref; className?: string }) {
  if (pref === "dark") return <Moon className={className} strokeWidth={1.8} aria-hidden="true" />;
  if (pref === "light") return <Sun className={className} strokeWidth={1.8} aria-hidden="true" />;
  return <SunMoon className={className} strokeWidth={1.8} aria-hidden="true" />;
}

/** «المظهر»: زر صغير في سطر الحالة بالترويسة يفتح الخيارات الثلاثة (تلقائي / نهاري / ليلي). */
export function ThemePrefControl({ className = "" }: { className?: string }) {
  const [pref, setPref] = useState<ThemePref>(() => readThemePref());
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => setPref(readThemePref());
    window.addEventListener(THEME_PREF_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_PREF_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = OPTIONS.find((o) => o.pref === pref) ?? OPTIONS[0];
  return (
    <div ref={wrap} className={`theme-pref relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`المظهر: ${current.label}`}
        title={`المظهر: ${current.label}`}
        className="theme-pref-trigger relative inline-flex items-center justify-center w-6 h-6 text-stone-500 after:absolute after:-inset-2.5 after:content-['']"
      >
        <PrefIcon pref={pref} className="w-4 h-4" />
      </button>
      {open && (
        <div className="theme-pref-panel absolute top-full mt-2 end-0 z-50 w-40 rounded-2xl border border-stone-200 bg-white p-2 shadow-xl">
          <p id="theme-pref-title" className="px-1.5 pb-1.5 text-xs font-extrabold text-stone-700">المظهر</p>
          <div role="radiogroup" aria-labelledby="theme-pref-title" className="flex flex-col gap-1">
          {OPTIONS.map((o) => (
            <button
              key={o.pref}
              type="button"
              role="radio"
              aria-checked={o.pref === pref}
              onClick={() => {
                setThemePref(o.pref);
                setPref(o.pref);
                setOpen(false);
              }}
              className={`flex min-h-11 w-full items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-bold ${
                o.pref === pref ? "bg-brand text-white" : "text-stone-700 hover:bg-stone-100"
              }`}
            >
              <PrefIcon pref={o.pref} className="w-4 h-4" />
              {o.label}
            </button>
          ))}
          </div>
        </div>
      )}
    </div>
  );
}
