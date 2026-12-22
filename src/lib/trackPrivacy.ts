// What /api/track-orders may say about an order to someone who has not given its phone number.
//
// With the order's phone (the customer's, or a qatya participant's) the record is complete, as
// before. Without it the record says how the order is doing, and nothing about who ordered or
// where it goes. Dishes and amounts are added only where the page needs them: an order opened
// by its complete reference (a link the shop itself gave out), or one still to be paid.

import { WindowBudget } from "./orderLivePush";

const COMPLETE_REFERENCE = /^[A-Z]+-\d{12,14}-[A-Z0-9]{2,}$/;

const STATUS_FIELDS = [
  "id", "invoiceId", "linkedInvoiceId", "displayId", "isInvoice", "status", "paymentStatus", "fulfillmentStage",
  "createdAt", "date", "updatedAt", "paidAt", "preparedAt", "deliveredAt", "deliveryDate", "deliveryTime",
  "splitType", "splitOrigin", "qatiaType", "qatyaType", "qatiaOrigin",
] as const;

const AMOUNT_FIELDS = [
  "total", "totalAmount", "subtotal", "discount", "deliveryFee", "isFreeDelivery", "deliveryType",
  "rouletteLoser", "rouletteSpunAt", "squadName", "squadTier",
] as const;

/** Free text a customer writes on a dish: it can hold a name, a number or an address. */
const ITEM_FREE_TEXT = ["itemNotes", "notes", "note", "generalNotes", "specialInstructions", "giftMessage"];

const SHARE_FIELDS = ["id", "name", "amount", "status", "source", "createdAt", "paidAt"];

const pick = (source: any, fields: readonly string[]) => {
  const out: Record<string, unknown> = {};
  for (const field of fields) if (source?.[field] !== undefined) out[field] = source[field];
  return out;
};

const listOf = (value: any): any[] => (Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value) : []);

/** True when `query` is the whole reference of this order, and long enough that it cannot be counted up to. */
export function openedByCompleteReference(order: any, query: unknown): boolean {
  const asked = String(query ?? "").trim().replace(/^#/, "").toUpperCase().split("-S-")[0];
  if (!COMPLETE_REFERENCE.test(asked)) return false;
  return [order?.id, order?.invoiceId, order?.linkedInvoiceId].some((id) => String(id ?? "").toUpperCase() === asked);
}

export function isAwaitingPayment(order: any): boolean {
  const payment = String(order?.paymentStatus || "").toLowerCase();
  const status = String(order?.status || "").toLowerCase();
  if (payment === "paid" || order?.paid === true || /تم الدفع|توصيل|تجهيز|ملغي|مرفوض|cancel|deliver|reject|^paid$/.test(status)) return false;
  return payment === "" || /pending|failed|partial|unpaid|await/.test(payment) || /بانتظار|فشل|قطية|جديد/.test(status);
}

const firstName = (name: unknown) => String(name ?? "").trim().split(/\s+/)[0] || "";

function areaOf(order: any): string {
  const area = order?.address && typeof order.address === "object" ? order.address.region : "";
  return String(area || order?.deliveryInfo?.zoneName || "").trim();
}

/** The record for someone who did not give the order's phone. Built from a list of allowed fields, never by removing. */
export function limitTrackedOrder(order: any, query: unknown): any {
  const limited: any = { ...pick(order, STATUS_FIELDS), limitedView: true, items: [] };
  const complete = openedByCompleteReference(order, query);
  if (!complete && !isAwaitingPayment(order)) return limited;

  Object.assign(limited, pick(order, AMOUNT_FIELDS));
  limited.items = listOf(order?.items).map((item) => {
    const copy = { ...item };
    for (const field of ITEM_FREE_TEXT) delete copy[field];
    return copy;
  });
  // The payment page names the payer; a first name is enough there.
  limited.customerName = firstName(order?.customerName);

  // A qatya link is shared among friends: they need to see who is in and how much is left.
  if (complete) {
    limited.address = areaOf(order);
    if (order?.splitPayments !== undefined) limited.splitPayments = listOf(order.splitPayments).map((share) => pick(share, SHARE_FIELDS));
    if (order?.splitParticipants !== undefined) limited.splitParticipants = listOf(order.splitParticipants).map((share) => pick(share, SHARE_FIELDS));
  } else {
    // Amounts already collected, so "the rest" is right.
    if (order?.splitPayments !== undefined) limited.splitPayments = listOf(order.splitPayments).map((share) => pick(share, ["id", "amount", "status"]));
  }
  return limited;
}

/**
 * How many different phones or orders one visitor may ask about in a window. The tracking and
 * qatya pages ask about the same order every few seconds, so a repeated question is free.
 */
export class TrackLookupBudget {
  private readonly asked = new WindowBudget(1);
  private readonly byVisitor: WindowBudget;
  private readonly byAddress: WindowBudget;

  /** The address is shared by many customers behind Hosting, so its share is ten times larger. */
  constructor(perVisitor = 60, perAddress = 600) {
    this.byVisitor = new WindowBudget(perVisitor);
    this.byAddress = new WindowBudget(perAddress);
  }

  allows(caller: { address: string; pair: string }, question: string): boolean {
    const known = `${caller.pair}|${question.slice(0, 120)}`;
    if (this.asked.exhausted(known)) return true;
    if (this.byVisitor.exhausted(caller.pair) || this.byAddress.exhausted(caller.address)) return false;
    this.asked.spend(known);
    this.byVisitor.spend(caller.pair);
    this.byAddress.spend(caller.address);
    return true;
  }
}
