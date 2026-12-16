import Foundation

// MARK: - What the Home Screen widgets show
//
// The server's answer (src/lib/orderWidget.ts) and the app's own reading have this one shape, in the Live Activity card's words.
// No amount, dish, name, phone or address. Foundation only, so the unit tests run it.

struct OrderGlanceItem: Codable, Equatable, Hashable, Sendable {
    var id: String
    var ref: String
    var headline: String
    var kind: String
    var active: Bool
    var stage: String? = nil
    var step: String? = nil
    var next: String? = nil
    var done: Int
    var total: Int
    var sharesPaid: Int? = nil
    var sharesTotal: Int? = nil
    var endsAt: Int? = nil
    var appointmentAt: Int? = nil
}

struct OrderGlance: Codable, Equatable, Sendable {
    var english: Bool
    var active: Int
    var orders: [OrderGlanceItem]

    static let limits = GlanceLimits(oldMinutes: 45, expiredMinutes: 180)
    var focus: OrderGlanceItem? { orders.first }

    /// A finished order does not change, so it never looks old.
    func age(checkedAt: Date, now: Date) -> GlanceAge {
        active > 0 ? Self.limits.age(of: checkedAt, at: now) : .fresh
    }

    /// The instants at which the words change by the clock alone: a share's last quarter and end, the appointment's day and end.
    func moments(now: Date) -> [Date] {
        guard let focus, focus.active else { return [] }
        var all: [Date] = []
        if let end = focus.endsAt {
            let at = Date(timeIntervalSince1970: Double(end))
            all += [at.addingTimeInterval(-OrderLiveClock.qatyaNear), at]
        }
        if let appointment = focus.appointmentAt {
            let seconds = now.timeIntervalSince1970 + Double(OrderLiveClock.kuwaitOffset)
            let midnight = (seconds / 86_400).rounded(.down) * 86_400 + 86_400 - Double(OrderLiveClock.kuwaitOffset)
            all += [Date(timeIntervalSince1970: midnight), Date(timeIntervalSince1970: Double(appointment) + OrderLiveClock.appointmentGraceMs / 1000 + 1)]
        }
        return all
    }

    /// The supporting line under the stage: the shares, the appointment, or the next step.
    static func support(_ o: OrderGlanceItem, english: Bool, now: Date) -> String {
        guard o.active else { return english ? "Ready for your next order" : "جاهزين لطلبك الجاي" }
        if o.kind == "qatya", let paid = o.sharesPaid, let all = o.sharesTotal, all > 0 {
            return english ? "\(paid) of \(all) paid" : "دفع \(paid) من \(all)"
        }
        if o.stage != "onTheWay", let at = o.appointmentAt, let day = OrderLiveClock.appointmentDay(at, now: now) {
            let clock = time(at, english: english)
            return day == "today" ? (english ? "Today at \(clock)" : "اليوم الساعة \(clock)") : (english ? "Tomorrow at \(clock)" : "باچر الساعة \(clock)")
        }
        if let next = o.next, !next.isEmpty { return english ? "Next: \(next)" : "التالي: \(next)" }
        return ""
    }

    /// Kuwait time, the same arithmetic as the card (no time-zone database).
    static func time(_ at: Int, english: Bool) -> String {
        let minutes = (((at + OrderLiveClock.kuwaitOffset) % 86_400) + 86_400) % 86_400 / 60
        let hour = minutes / 60, twelve = hour % 12 == 0 ? 12 : hour % 12
        let minute = minutes % 60 < 10 ? "0\(minutes % 60)" : "\(minutes % 60)"
        return "\(twelve):\(minute) " + (english ? (hour < 12 ? "AM" : "PM") : (hour < 12 ? "ص" : "م"))
    }
}

extension OrderGlance {
    /// A phone updated from the version that saved only the older reading, until the app or the server gives a new one.
    init?(briefing b: OrderBriefing?) {
        guard let b else { return nil }
        let recent = b.recent ?? []
        let first = recent.first { $0.id == b.orderID }
        let focus = OrderGlanceItem(id: b.orderID ?? "", ref: b.ref, headline: b.headline, kind: b.kind, active: first?.active ?? (b.active > 0),
                                    step: b.stepLabel, done: b.stepsDone ?? 0, total: b.stepsTotal ?? 0)
        let rest = recent.filter { $0.id != b.orderID }.prefix(2).map {
            OrderGlanceItem(id: $0.id, ref: $0.ref, headline: $0.headline, kind: $0.kind, active: $0.active, done: 0, total: 0)
        }
        self.init(english: b.english, active: b.active, orders: [focus] + rest)
    }
}
