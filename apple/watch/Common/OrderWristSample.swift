import Foundation

// MARK: - The widget gallery's picture and the simulator's review readings (never shown as a real order)
//
// `placeholder` is what the system draws while it loads a face or shows the gallery (WidgetKit's redacted placeholder).
// The named samples exist only in DEBUG builds, behind the launch argument `-OrderWristSample <name>`.

enum OrderWristSample {
    /// The gallery: an order on its way, no key (so nothing can tap).
    static func placeholder(at now: Date) -> WatchSnapshot {
        OrderWristBuilder.snapshot(facts: OrderWristFacts(stage: "onTheWay", stepsDone: 3, stepsTotal: 4), readAt: now, now: now, zone: .current)
    }

    #if DEBUG
    /// `onTheWay | preparing | qatya | qatyaNear | draw | delivered | none | waiting | stale | signedout`
    static func snapshot(_ name: String, at now: Date) -> WatchSnapshot? {
        let zone = TimeZone.current
        func make(_ f: OrderWristFacts?, read: Date = now) -> WatchSnapshot { OrderWristBuilder.snapshot(facts: f, readAt: read, now: now, zone: zone) }
        let end = Int(now.timeIntervalSince1970)
        switch name {
        case "onTheWay": return make(OrderWristFacts(stage: "onTheWay", stepsDone: 3, stepsTotal: 4, others: 1))
        case "preparing": return make(OrderWristFacts(stage: "preparing", stepsDone: 2, stepsTotal: 4))
        case "qatya": return make(OrderWristFacts(stage: "qatya", moment: "qatya", sharesPaid: 3, sharesTotal: 5, endsAt: end + 40 * 60, myShare: "unpaid"))
        case "qatyaNear": return make(OrderWristFacts(stage: "qatya", moment: "qatya", sharesPaid: 4, sharesTotal: 5, endsAt: end + 12 * 60, myShare: "paid"))
        case "draw": return make(OrderWristFacts(stage: "paid", moment: "lottery", lottery: "ready"))
        case "delivered": return make(OrderWristFacts(stage: "delivered"))
        case "none": return make(nil)
        case "stale": return make(OrderWristFacts(stage: "preparing"), read: now.addingTimeInterval(-13 * 3600))
        case "signedout": return .signedOut(at: now, zone: zone)
        default: return nil
        }
    }
    #endif
}
