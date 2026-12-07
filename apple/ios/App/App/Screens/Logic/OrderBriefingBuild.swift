import Foundation

// The app builds the widget's reading from the orders the «طلباتي» screen already loaded (the widget never sees OOrder).
extension OrderBriefing {
    static func make(from orders: [OOrder], english: Bool, now: Date = Date()) -> OrderBriefing? {
        let sorted = OOrders.sorted(orders)
        guard let newest = sorted.first else { return nil }
        let active = sorted.filter(OOrders.isActive)
        let focus = active.first ?? newest
        let ref = focus.ref.isEmpty ? focus.invoiceId : focus.ref
        let words = focus.status.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let headline = words.isEmpty ? Self.fallback(kind: focus.status.kind, english: english) : words
        return OrderBriefing(
            updatedAt: now, headline: headline, ref: String(ref.prefix(24)),
            detail: OOrders.summary(focus, limit: 2), kind: focus.status.kind,
            active: active.count,
            activeLabel: english ? (active.count == 1 ? "order on its way" : "orders on their way") : (active.count == 1 ? "طلب بالطريق" : "طلبات بالطريق"),
            destination: "track", english: english)
    }

    static func fallback(kind: String, english: Bool) -> String {
        switch kind {
        case "delivered": return english ? "Delivered" : "تم التوصيل"
        case "cancelled": return english ? "Cancelled" : "ملغي"
        case "failed": return english ? "Payment did not go through" : "الدفع ما تم"
        case "paid": return english ? "Paid" : "مدفوع"
        case "qatya": return english ? "Waiting for the shares" : "بانتظار الحصص"
        default: return english ? "Being prepared" : "قيد التحضير"
        }
    }
}
