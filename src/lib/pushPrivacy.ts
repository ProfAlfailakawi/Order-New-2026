// Notification text: what a regular (non-Live-Activity) push says on a lock screen.
// Short and detailed: an icon, a short title, one line. Owner payment alerts use the exact wording of the Admin app
// (the web shows the first notification with the shared tag payment-final-state-*, so both copies must read the same).
// Diwaniya alerts to members carry first names and the diwaniya name only: never a phone, an address or typed free text.
// The text is built on the server from the event type plus the few fields passed in; when a field is missing the old
// generic words are used. The full detail also stays in the app (the Diwaniya inbox). Live Activity alerts are a
// separate path (orderLivePush.ts liveAlert).

export type PushText = { title: string; body: string };

const MAX_TITLE = 60;
const MAX_BODY = 140;

function clip(text: string, max: number): string {
  const t = Array.from(text);
  return t.length <= max ? text : t.slice(0, max - 1).join("") + "…";
}

function fit(t: PushText): PushText {
  return { title: clip(t.title, MAX_TITLE), body: clip(t.body, MAX_BODY) };
}

// Free text (a name typed by a person): no links, no ids, no phone-like numbers, no control characters.
export function cleanPushText(value: unknown, max = 40): string {
  return String(value ?? "")
    .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " ")
    .replace(/(?:ORD|INV)-[A-Za-z0-9-]+/gi, " ")
    .replace(/\+?\d[\d\s-]{6,}\d/g, " ")
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function firstName(value: unknown): string {
  return cleanPushText(value, 60).split(" ")[0]?.slice(0, 20) || "";
}

function safeId(value: unknown): string {
  const v = String(value ?? "").trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : "";
}

function amountKd(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n.toFixed(3) : "";
}

export type AdminPushDetail = { id?: unknown; amount?: unknown; people?: unknown };

// Owner (admin) payment alerts, keyed by the alertType the payment worker already uses. Wording only: the payment
// logic, eventId, tag and dedupe are computed from the original alertType/ids before this runs and are not touched here.
const ADMIN_TEXT: Record<string, PushText> = {
  payment_paid: { title: "✅ وصلت دفعة جديدة", body: "افتح اللوحة." },
  invoice_paid: { title: "✅ وصلت دفعة جديدة", body: "افتح اللوحة." },
  qatia_completed: { title: "✅ اكتملت قطية", body: "افتح اللوحة." },
  payment_failed: { title: "❌ تعذّرت عملية دفع", body: "افتح اللوحة." },
  invoice_payment_failed: { title: "❌ تعذّرت عملية دفع", body: "افتح اللوحة." },
};
const ADMIN_FALLBACK: PushText = { title: "تحديث جديد", body: "افتح اللوحة." };

export function adminPushText(alertType: unknown, detail?: AdminPushDetail): PushText {
  const type = String(alertType || "");
  const base = ADMIN_TEXT[type] || ADMIN_FALLBACK;
  const id = safeId(detail?.id);
  if (!ADMIN_TEXT[type] || !id) return { ...base };
  const amount = amountKd(detail?.amount);
  const people = Math.floor(Number(detail?.people));
  switch (type) {
    // Same words as the Admin app's own paid alert (server.ts payment-confirm-instant in Admin-New-2026).
    case "payment_paid":
      return fit({ title: "✅ تم دفع طلب", body: `تم دفع الطلب ${id}${amount ? ` — القيمة ${amount} د.ك` : ""}` });
    case "invoice_paid":
      return fit({ title: "✅ تم دفع فاتورة", body: `تم دفع الفاتورة ${id}${amount ? ` — القيمة ${amount} د.ك` : ""}` });
    case "qatia_completed":
      return fit({
        title: "✅ اكتملت القطية",
        body: `طلب ${id}${amount ? ` · ${amount} د.ك` : ""}${Number.isFinite(people) && people > 0 ? ` · ${people} أشخاص` : ""}`,
      });
    case "payment_failed":
      return fit({ title: "❌ فشل الدفع", body: `طلب ${id}${amount ? ` · ${amount} د.ك` : ""}` });
    case "invoice_payment_failed":
      return fit({ title: "❌ فشل الدفع", body: `فاتورة ${id}${amount ? ` · ${amount} د.ك` : ""}` });
  }
  return { ...base };
}

export type DiwaniyaPushDetail = { name?: unknown; squad?: unknown; people?: unknown };

// Diwaniya alerts to the squad members, keyed by push type.
const DIWANIYA_TEXT: Record<string, { ar: PushText; en: PushText }> = {
  join_request: {
    ar: { title: "طلب انضمام بانتظارك", body: "افتح التطبيق للمراجعة." },
    en: { title: "A join request is waiting", body: "Open the app to review." },
  },
  presence_in: {
    ar: { title: "وصل أحد الربع", body: "افتح الديوانية." },
    en: { title: "Someone has arrived", body: "Open the diwaniya." },
  },
  wobble_alert: {
    ar: { title: "نداء جديد في ديوانيتك", body: "افتح الديوانية." },
    en: { title: "New call in your diwaniya", body: "Open the diwaniya." },
  },
  qatya_request: {
    ar: { title: "قطيتك جاهزة", body: "دش وحدد قطيتك." },
    en: { title: "Your share is ready", body: "Open to choose your share." },
  },
  roulette_result: {
    ar: { title: "ظهرت نتيجة الوهق", body: "افتح الطلب." },
    en: { title: "The roulette result is in", body: "Open the order." },
  },
};
const DIWANIYA_FALLBACK = {
  ar: { title: "لديك تحديث جديد في الديوانية", body: "افتح التطبيق." },
  en: { title: "You have a new update in the diwaniya", body: "Open the app." },
};

function diwaniyaDetailText(type: string, d: DiwaniyaPushDetail, english: boolean): PushText | null {
  const name = firstName(d.name);
  const squad = cleanPushText(d.squad, 30);
  const people = Math.floor(Number(d.people));
  switch (type) {
    case "join_request":
      if (!name) return null;
      return english
        ? { title: "🚪 Join request", body: [name, squad].filter(Boolean).join(" · ") }
        : { title: "🚪 طلب انضمام", body: [name, squad].filter(Boolean).join(" · ") };
    case "presence_in":
      if (!name) return null;
      return english
        ? { title: `☕ ${name} arrived`, body: squad || "Open the diwaniya." }
        : { title: `☕ ${name} وصل`, body: squad || "افتح الديوانية." };
    case "qatya_request":
      if (!squad) return null;
      return english
        ? { title: "💸 Share ready", body: `${squad}${Number.isFinite(people) && people > 0 ? ` · ${people} people` : ""}` }
        : { title: "💸 قطية جاهزة", body: `${squad}${Number.isFinite(people) && people > 0 ? ` · ${people} أشخاص` : ""}` };
    case "roulette_result":
      if (!name) return null;
      return english
        ? { title: `🎰 It landed on ${name}`, body: squad || "Open the order." }
        : { title: `🎰 طاحت على ${name}`, body: squad || "افتح الطلب." };
  }
  return null;
}

// The notification's buttons on the iPhone and the Apple Watch (aps.category), by push type. The app registers the same
// categories with the same buttons (apple/watch/Shared/OrderAlerts.swift); every button only opens a screen.
//   ORDER_JOIN  a join request waits for the host: «راجع الطلب»
//   ORDER_TRACK your share is ready, the draw's result: «تتبّع»
//   ORDER_ALERT everything else, as before: «افتح», «طلباتي»
// An app build older than the categories shows no buttons on ORDER_JOIN / ORDER_TRACK pushes; tapping still opens it.
const PUSH_CATEGORY: Record<string, string> = {
  join_request: "ORDER_JOIN",
  qatya_request: "ORDER_TRACK",
  roulette_result: "ORDER_TRACK",
};

export function pushCategory(type: unknown): string {
  return PUSH_CATEGORY[String(type || "")] || "ORDER_ALERT";
}

export function diwaniyaPushText(type: unknown, english = false, detail?: DiwaniyaPushDetail): PushText {
  const key = String(type || "");
  if (detail) {
    const t = diwaniyaDetailText(key, detail, english);
    if (t) return fit(t);
  }
  const entry = DIWANIYA_TEXT[key] || DIWANIYA_FALLBACK;
  return english ? entry.en : entry.ar;
}
