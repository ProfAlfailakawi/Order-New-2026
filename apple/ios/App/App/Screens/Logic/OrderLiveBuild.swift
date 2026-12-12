import Foundation

// The app builds the Live Activity's reading from the orders the «طلباتي» screen already loaded.
// Pure Foundation: the unit tests in apple/NativeTests run this very file.
enum OrderLiveBuild {
    /// An order is worth a Live Activity only while it is on its way (not delivered, cancelled or failed).
    /// The calm charter picks ONE card among the person's moments (see `OrderLiveMoments.choose`); this is that pick with no
    /// hidden memory and nothing switched off.
    static func active(_ orders: [OOrder], english: Bool, now: Date = Date()) -> (id: String, ref: String, state: OrderLiveState)? {
        guard let choice = OrderLiveMoments.choose(orders, english: english, now: now) else { return nil }
        return (choice.id, choice.ref, choice.state)
    }

    /// The last word on an order that was being followed (delivered, cancelled or failed); nil while it is still on its way or unknown.
    /// The order's id names it when the card knows it: the short number (`ref`) is only its last four characters and two orders can share it.
    static func finished(ref: String, orderId: String? = nil, in orders: [OOrder], english: Bool) -> OrderLiveState? {
        let found: OOrder?
        if let orderId, !orderId.isEmpty { found = orders.first { $0.id == orderId } }
        else { found = orders.first { reference($0) == ref } }
        guard let o = found, !OOrders.isActive(o) else { return nil }
        return state(for: o, others: 0, english: english)
    }

    /// What tells one card from another: the order's id (the short number can repeat between two orders), else the short number.
    static func key(_ identity: OrderLiveIdentity) -> String {
        if let id = identity.orderId, !id.isEmpty { return id }
        return identity.ref
    }

    /// Only a fresh, non-empty reading of the person's own orders may move the card. An empty list is how a failed or partial
    /// answer looks, and a reading from the offline cache can be older than the push the card already holds.
    static func canSync(orders: [OOrder], fresh: Bool) -> Bool { fresh && !orders.isEmpty }

    /// When the system should call the card «possibly old»: 45 minutes from now, and for a share collection also a few seconds after
    /// its time, so a card nobody refreshed never sits on a frozen 0:00 (the server's push uses the same numbers).
    static func staleDate(for state: OrderLiveState, now: Date) -> Date {
        let normal = now.addingTimeInterval(45 * 60)
        guard let endsAt = state.endsAt else { return normal }
        let at = Date(timeIntervalSince1970: Double(endsAt) + 10)
        return at > now ? min(normal, at) : normal
    }

    static func reference(_ o: OOrder) -> String { String((o.ref.isEmpty ? o.invoiceId : o.ref).prefix(24)) }

    /// Mirrors `orderLiveState` in src/native/orderStatus.ts; the contract test keeps the two identical.
    static func state(for o: OOrder, others: Int, english: Bool, now: Date = Date()) -> OrderLiveState {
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
        if let live = o.live {
            if let endsAt = live.endsAt {
                state.endsAt = endsAt
                state.zone = OrderLiveClock.qatyaZone(endsAt: endsAt, now: now)
            }
            if let lottery = live.lottery { state.lottery = lottery; state.joined = max(0, live.joined ?? 0) }
            if let mine = live.myShare { state.myShare = mine }
            if let at = live.appointmentAt, let day = OrderLiveClock.appointmentDay(at, now: now) {
                state.appointmentAt = at
                state.appointmentDay = day
            }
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
