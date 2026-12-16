import Foundation

// The app's own reading for the widgets, from the orders «طلباتي» already loaded. Mirrors `orderGlanceReading` on the server.
extension OrderGlance {
    static func make(from orders: [OOrder], english: Bool) -> OrderGlance? {
        guard !orders.isEmpty else { return nil }
        let sorted = OOrders.sorted(orders).filter { !$0.id.isEmpty }
        let ordered = sorted.filter(OOrders.isActive) + sorted.filter { !OOrders.isActive($0) }
        let items = ordered.prefix(3).map { o -> OrderGlanceItem in
            let s = OrderLiveBuild.state(for: o, others: 0, english: english)
            return OrderGlanceItem(id: String(o.id.prefix(80)), ref: OrderLiveBuild.reference(o), headline: s.headline, kind: s.kind, active: OOrders.isActive(o),
                                   stage: s.stage, step: s.stepLabel.isEmpty ? nil : s.stepLabel, next: s.next, done: s.done, total: s.total,
                                   sharesPaid: s.sharesPaid, sharesTotal: s.sharesTotal, endsAt: s.endsAt, appointmentAt: o.live?.appointmentAt)
        }
        guard !items.isEmpty else { return nil }
        return OrderGlance(english: english, active: sorted.filter(OOrders.isActive).count, orders: Array(items))
    }
}
