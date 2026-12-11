import Foundation

// The app builds the Live Activity's reading from the orders the «طلباتي» screen already loaded.
// Pure Foundation: the unit tests in apple/NativeTests run this very file.
enum OrderLiveBuild {
    /// An order is worth a Live Activity only while it is on its way (not delivered, cancelled or failed).
    static func active(_ orders: [OOrder], english: Bool) -> (id: String, ref: String, state: OrderLiveState)? {
        let sorted = OOrders.sorted(orders)
        let active = sorted.filter(OOrders.isActive)
        guard let focus = active.first else { return nil }
        return (focus.id, reference(focus), state(for: focus, others: active.count - 1, english: english))
    }

    /// The last word on an order that was being followed (delivered, cancelled or failed); nil while it is still on its way or unknown.
    static func finished(ref: String, in orders: [OOrder], english: Bool) -> OrderLiveState? {
        guard let o = orders.first(where: { reference($0) == ref }), !OOrders.isActive(o) else { return nil }
        return state(for: o, others: 0, english: english)
    }

    static func reference(_ o: OOrder) -> String { String((o.ref.isEmpty ? o.invoiceId : o.ref).prefix(24)) }

    /// Mirrors `orderLiveState` in src/native/orderStatus.ts; the contract test keeps the two identical.
    static func state(for o: OOrder, others: Int, english: Bool) -> OrderLiveState {
        let words = o.status.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let steps = o.status.steps
        let done = steps.filter { $0.state == "done" }.count
        let currentIndex = steps.firstIndex { $0.state == "current" }
        let current = currentIndex.map { steps[$0] }
        let next = currentIndex.flatMap { i in steps[(i + 1)...].first { $0.state == "pending" } }?.label ?? ""
        let kind = o.status.kind
        let stage = stage(kind: kind, currentKey: current?.key)
        let fallback = OrderBriefing.fallback(kind: kind, english: english)
        // A delivered order's last word is «تم التوصيل», not the page's payment text; preparing and on the way say so.
        let headline: String
        switch stage {
        case "delivered": headline = OrderBriefing.fallback(kind: "delivered", english: english)
        case "onTheWay": headline = english ? "On the way" : "في الطريق"
        case "preparing": headline = english ? "Being prepared" : "قيد التجهيز"
        default: headline = OrderLiveWords.say(words, english: english, fallback: fallback)
        }
        var state = OrderLiveState(headline: headline, kind: kind,
                                   stepLabel: OrderLiveWords.say(current?.label.trimmingCharacters(in: .whitespacesAndNewlines) ?? "", english: english, fallback: ""),
                                   done: done, total: steps.count, others: max(0, others), english: english, stage: stage)
        if !next.isEmpty { state.next = OrderLiveWords.say(next, english: english, fallback: "") }
        if kind == "qatya", !o.splits.isEmpty {
            state.sharesPaid = o.splits.filter { $0.status == "paid" }.count
            state.sharesTotal = o.splits.count
        }
        return state
    }

    static func stage(kind: String, currentKey: String?) -> String {
        if ["cancelled", "failed", "delivered"].contains(kind) { return kind }
        if currentKey == "on-the-way" { return "onTheWay" }
        if currentKey == "preparing" { return "preparing" }
        if kind == "paid" || kind == "qatya" { return kind }
        return "payment"
    }
}

/// The page's own words in the card's language (mirrors `LIVE_ENGLISH_WORDS`). An Arabic word with no translation
/// falls back, so an English card never shows Arabic.
enum OrderLiveWords {
    static let english: [String: String] = [
        "بانتظار الدفع": "Waiting for payment",
        "فشل في عملية الدفع": "Payment did not go through",
        "تم الدفع بنجاح": "Payment received",
        "قيد تجميع القطية": "Collecting the shares",
        "ملغي": "Cancelled",
        "ملغي - انتهى وقت القطية": "Cancelled: share time ran out",
        "مرفوض": "Declined",
        "تم التوصيل": "Delivered",
        "قيد التجهيز": "Being prepared",
        "قيد الانتظار": "Waiting",
        "بانتظار التحضير": "Waiting to be prepared",
        "تم إنشاء الطلب": "Order placed",
        "الدفع": "Payment",
        "التجهيز": "Preparing",
        "في الطريق": "On the way",
    ]

    static func say(_ words: String, english isEnglish: Bool, fallback: String) -> String {
        if words.isEmpty { return fallback }
        if !isEnglish { return words }
        if let known = english[words] { return known }
        return words.unicodeScalars.contains { (0x0600...0x06FF).contains($0.value) } ? fallback : words
    }
}
