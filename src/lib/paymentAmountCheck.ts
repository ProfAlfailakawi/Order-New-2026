// Server-side sanity check for /api/create-payment (2026-12-07, owner-approved).
// The browser sends the amount to charge. When the server already holds a trusted
// stored total for the same order/invoice, a smaller amount is refused so nobody can
// pay 0.001 KWD for a 20 KWD order. Everything else passes through untouched.

export const PAYMENT_AMOUNT_TOLERANCE = 0.001; // KWD, same precision the charge is rounded to
export const PAYMENT_AMOUNT_MISMATCH_MESSAGE =
  "مبلغ الدفع لا يطابق إجمالي الطلب. يرجى تحديث الصفحة والمحاولة مرة أخرى.";

export function shouldRejectPaymentAmount(record: any, amount: unknown): boolean {
  if (!record || typeof record !== "object") return false;

  // Only the stored `total` is a trusted reference.
  const total = Number(record.total);
  if (!Number.isFinite(total) || total <= PAYMENT_AMOUNT_TOLERANCE) return false;

  // Split/group payments and part-paid records legitimately charge a part of the total.
  const hasSplit =
    (Array.isArray(record.splitPayments) && record.splitPayments.length > 0) ||
    (record.splitType && record.splitType !== "none");
  if (hasSplit || Number(record.paidAmount) > 0) return false;

  const requested = parseFloat(String(amount));
  if (!Number.isFinite(requested)) return true;
  const charged = parseFloat(requested.toFixed(3));
  // Only an underpayment is refused. A higher amount can only cost the customer more
  // (e.g. free-delivery re-pay uses the items total) and is left exactly as before.
  return total - charged > PAYMENT_AMOUNT_TOLERANCE + 1e-9;
}
