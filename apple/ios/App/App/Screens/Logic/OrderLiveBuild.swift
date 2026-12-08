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
        return OrderLiveState(headline: words.isEmpty ? OrderBriefing.fallback(kind: o.status.kind, english: english) : words,
                              kind: o.status.kind, stepLabel: current.trimmingCharacters(in: .whitespacesAndNewlines),
                              done: done, total: steps.count, others: max(0, others), english: english)
    }
}
