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

    static func state(for o: OOrder, others: Int, english: Bool) -> OrderLiveState {
        let words = o.status.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let steps = o.status.steps
        let done = steps.filter { $0.state == "done" }.count
        let current = steps.first { $0.state == "current" }?.label ?? ""
        // A delivered order's last word is «تم التوصيل», not the page's payment text (same as the server's end push).
        let headline = o.status.kind == "delivered" || words.isEmpty ? OrderBriefing.fallback(kind: o.status.kind, english: english) : words
        return OrderLiveState(headline: headline,
                              kind: o.status.kind, stepLabel: current.trimmingCharacters(in: .whitespacesAndNewlines),
                              done: done, total: steps.count, others: max(0, others), english: english)
    }
}

/// When to try a Live Activity token registration again. Decided on the real HTTP status, never on an error's text.
enum OrderLiveRetry {
    enum Verdict: Equatable {
        /// The server refused this request (unknown or foreign order, malformed body): the same request will be refused again.
        case rejected
        /// A passing failure (network, 408, 429, 5xx): try again after this many seconds.
        case retry(after: TimeInterval)
        /// Still failing after `maxAttempts`: stop until the next cool-down has passed.
        case exhausted
        /// 429: the server's window is spent. No retry now; wait the whole window out.
        case throttled
        /// 409: the order already has its full set of followers. Asking again cannot succeed: stop for good.
        case capped
    }

    static let maxAttempts = 6
    static let maxDelay: TimeInterval = 60
    /// After giving up, the next sync may try again only this much later.
    static let rejectedCooldown: TimeInterval = 60
    static let exhaustedCooldown: TimeInterval = 5 * 60
    /// The server's rate-limit window (LIVE_ACTIVITY_WINDOW_MS, also its Retry-After). The page bridge hands the app the
    /// status and body only, not the headers, so the window is mirrored here.
    static let throttledCooldown: TimeInterval = 10 * 60

    /// `status` is the HTTP status of the failed answer, or nil when no answer came (offline, timeout).
    /// `attempt` counts the failures so far, from 1.
    static func verdict(status: Int?, attempt: Int) -> Verdict {
        if status == 429 { return .throttled }
        if status == 409 { return .capped }
        if let status, (400..<500).contains(status), status != 408 { return .rejected }
        guard attempt < maxAttempts else { return .exhausted }
        return .retry(after: min(maxDelay, pow(2, Double(max(1, attempt) - 1))))
    }
}
