// Notification privacy: what a regular (non-Live-Activity) push may say on a lock screen.
// Words only: no member, squad or loser names, no free text typed by anyone, no amounts, no order or invoice numbers.
// The full detail stays inside the app (the Diwaniya inbox and the order screens), fetched after the person opens it.
// The Live Activity alert text is a separate path (orderLivePush.ts liveAlert) and is already generic.

export type PushText = { title: string; body: string };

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

export function adminPushText(alertType: unknown): PushText {
  return ADMIN_TEXT[String(alertType || "")] || ADMIN_FALLBACK;
}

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

export function diwaniyaPushText(type: unknown, english = false): PushText {
  const entry = DIWANIYA_TEXT[String(type || "")] || DIWANIYA_FALLBACK;
  return english ? entry.en : entry.ar;
}
