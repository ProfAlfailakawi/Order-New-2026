import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  SOFRA_MAX_PLATES,
  SOFRA_MAX_PLATES_NARROW,
  SOFRA_NARROW_QUERY,
  dishesLabel,
  landedKeys,
  sofraPlates,
  type SofraSource,
} from "../lib/saduSofra";

const narrowQuery = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(SOFRA_NARROW_QUERY) : null;

/** الهاتف الضيّق: خمسة أطباق بدل سبعة، فلا يُقصّ طبق «+N». */
function useNarrowSofra(): boolean {
  const [narrow, setNarrow] = useState(() => Boolean(narrowQuery()?.matches));
  useEffect(() => {
    const mq = narrowQuery();
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return narrow;
}

/**
 * سفرة السدو: ما في السلة أطباقٌ على سفرةٍ منسوجة، وكلّ طبقٍ جديد ينزل في مكانه بنابضٍ هادئ.
 * للقراءة فقط وخارج مسار السلة والدفع — لا زرّ هنا ولا سعر ولا كتابة في السلة.
 * تقليل الحركة: الأطباق تظهر في أماكنها بلا نزول.
 */
export const SaduSofra: React.FC<{ items: readonly SofraSource[] }> = ({ items }) => {
  const narrow = useNarrowSofra();
  const { plates, more, dishes } = useMemo(
    () => sofraPlates(items, narrow ? SOFRA_MAX_PLATES_NARROW : SOFRA_MAX_PLATES),
    [items, narrow],
  );
  const seen = useRef<Set<string> | null>(null);
  const [landing, setLanding] = useState<Set<string>>(new Set());

  useEffect(() => {
    // أوّل رسم: ما كان على السفرة يبقى ساكناً (لا ينزل كلّ شيءٍ عند فتح الصفحة).
    if (seen.current === null) { seen.current = new Set(plates.map((p) => p.key)); return; }
    const fresh = landedKeys(seen.current, plates);
    seen.current = new Set(plates.map((p) => p.key));
    if (!fresh.size) return;
    setLanding(fresh);
    const t = window.setTimeout(() => setLanding(new Set()), 900);
    return () => window.clearTimeout(t);
  }, [plates]);

  if (!plates.length) return null;
  const names = plates.map((p) => (p.quantity > 1 ? `${p.name} ×${p.quantity}` : p.name)).join("، ");

  return (
    <section className="sadu-sofra" dir="rtl" aria-label={`سفرتك: ${dishesLabel(dishes)} — ${names}${more ? ` و${more} غيرها` : ""}`}>
      <header className="sadu-sofra-head" aria-hidden="true">
        <strong>سفرتك</strong>
        <span>{dishesLabel(dishes)}</span>
      </header>
      <div className="sadu-sofra-rug" aria-hidden="true">
        <i className="sadu-sofra-band" />
        <ul className="sadu-sofra-plates">
          {plates.map((p, i) => (
            <li key={p.key} className={`sadu-plate${landing.has(p.key) ? " is-landing" : ""}`} style={{ ["--i" as any]: i }}>
              <span className="sadu-plate-dish">
                {p.image ? <img src={p.image} alt="" loading="lazy" decoding="async" /> : <b>{p.initial}</b>}
              </span>
              {p.quantity > 1 ? <em dir="ltr">×{p.quantity}</em> : null}
            </li>
          ))}
          {more ? <li className="sadu-plate sadu-plate--more"><span className="sadu-plate-dish"><b dir="ltr">+{more}</b></span></li> : null}
        </ul>
        <i className="sadu-sofra-band sadu-sofra-band--foot" />
      </div>
    </section>
  );
};
