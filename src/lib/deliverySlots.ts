import { ARABIC_DAYS_MAP, DAYS_ORDER, checkStoreStatus, formatTime12h } from "./storeAvailability";

// A customer may ask for the order at a set time, today or tomorrow, while the store is open.
// Nothing chosen means "as soon as possible", exactly as before.

export type DeliverySlot = { value: string; day: "today" | "tomorrow"; label: string };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const KUWAIT_OFFSET = 3 * 60 * MINUTE; // no daylight saving
const STEP = 30 * MINUTE;
/** Cooking and the road: the first time offered is at least this far away. */
export const EARLIEST_AFTER = 90 * MINUTE;
/** Someone who chose a time and then filled the form is not refused for being a little late. */
const GRACE = 45 * MINUTE;

const SLOT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):(00|30)$/;

const kuwaitText = (at: number) => new Date(at + KUWAIT_OFFSET).toISOString();
const dayOf = (at: number) => kuwaitText(at).slice(0, 10);

/** Closed by hand is about now, not about tomorrow evening; only the working hours decide a later time. */
const openAt = (storeStatus: any, at: number) =>
  checkStoreStatus(storeStatus ? { ...storeStatus, manualClose: false } : storeStatus, at).isOpen;

export function deliverySlots(storeStatus: any, now: number = Date.now()): DeliverySlot[] {
  const today = dayOf(now);
  const tomorrow = dayOf(now + DAY);
  const slots: DeliverySlot[] = [];
  for (let at = Math.ceil((now + EARLIEST_AFTER) / STEP) * STEP; ; at += STEP) {
    const text = kuwaitText(at);
    const date = text.slice(0, 10);
    if (date > tomorrow) return slots;
    if (!openAt(storeStatus, at)) continue;
    const time = text.slice(11, 16);
    slots.push({ value: `${date}T${time}`, day: date === today ? "today" : "tomorrow", label: formatTime12h(time) });
  }
}

/**
 * The delivery date and time to save on the order. `null`: nothing was asked for.
 * `"unavailable"`: the time has passed or the store is closed then, so the customer picks another.
 */
export function readDeliverySlot(value: unknown, storeStatus: any, now: number = Date.now()): { deliveryDate: string; deliveryTime: string } | null | "unavailable" {
  if (value === undefined || value === null || value === "") return null;
  const parts = SLOT.exec(String(value));
  if (!parts) return "unavailable";
  const at = Date.parse(`${parts[1]}T${parts[2]}:${parts[3]}:00+03:00`);
  if (!Number.isFinite(at) || dayOf(at) !== parts[1]) return "unavailable";
  if (at < now + EARLIEST_AFTER - GRACE || dayOf(at) > dayOf(now + DAY) || !openAt(storeStatus, at)) return "unavailable";
  return { deliveryDate: parts[1], deliveryTime: `${parts[2]}:${parts[3]}` };
}

/** «الثلاثاء 22/12 · 7:30 م» for an order that has a time; empty otherwise. */
export function deliveryTimeText(order: any): string {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(order?.deliveryDate || "").trim());
  const time = /^([01]?\d|2[0-3]):[0-5]\d$/.exec(String(order?.deliveryTime || "").trim());
  if (!date || !time) return "";
  const weekday = new Date(Date.UTC(+date[1], +date[2] - 1, +date[3])).getUTCDay();
  return `${ARABIC_DAYS_MAP[DAYS_ORDER[weekday]]} ${+date[3]}/${+date[2]} · ${formatTime12h(time[0])}`;
}

