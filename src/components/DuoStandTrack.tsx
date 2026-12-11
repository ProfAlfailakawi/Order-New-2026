import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/* «وضع الوقفة» لتتبّع الطلب: iPhone Duo نصف مفتوح والمفصل أفقي (html[data-duo-stand] من الغلاف).
   فوق المفصل حالة الطلب تُقرأ من بعيد، وتحته الأصناف وزرّان كبيران. طبقةٌ فوق الصفحة (portal): الخروج
   من الوضعية يزيلها وتبقى الصفحة كما كانت. لا دفع ولا تعديل هنا. */
export function useDuoStand() {
  const [active, setActive] = useState(() => typeof document !== "undefined" && document.documentElement.hasAttribute("data-duo-stand"));
  useEffect(() => {
    const read = () => setActive(document.documentElement.hasAttribute("data-duo-stand"));
    window.addEventListener("duo-stand", read);
    read();
    return () => window.removeEventListener("duo-stand", read);
  }, []);
  return active;
}

export type DuoStandOrder = {
  reference: string;
  status: string;
  line: string;
  items: { name: string; quantity: number }[];
};

export function DuoStandTrack({ order, onRefresh }: { order: DuoStandOrder | null; onRefresh: () => void }) {
  const active = useDuoStand();
  const [hidden, setHidden] = useState(false);
  useEffect(() => { if (!active) setHidden(false); }, [active]);
  if (!active || hidden || !order) return null;
  return createPortal(
    <div className="duo-stand-layer" dir="rtl" role="region" aria-label="حالة طلبك">
      <div className="duo-stand-show" aria-live="polite">
        <p className="duo-stand-ref">طلبك <bdi>{order.reference}</bdi></p>
        <p className="duo-stand-status">{order.status}</p>
        <p className="duo-stand-line">{order.line}</p>
      </div>
      <div className="duo-stand-act">
        <ul className="duo-stand-items">
          {order.items.map((item, i) => (
            <li key={i}><span>{item.name}</span><bdi>×{item.quantity}</bdi></li>
          ))}
        </ul>
        <div className="duo-stand-buttons">
          <button type="button" className="is-primary" onClick={onRefresh}>تحديث الحالة</button>
          <button type="button" onClick={() => setHidden(true)}>الصفحة كاملة</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
