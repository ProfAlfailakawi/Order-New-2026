import Foundation

// MARK: - What the Live Activity shows (the status the person's own «طلباتي» screen already shows)
//
// Written by the app, or by the server (src/native/orderStatus.ts), and drawn by the widget extension. Foundation only,
// so the unit tests run it. It holds NO amount, name, phone of the customer, address or dish: the order's number, the
// page's own status words, the step it is on and, for a split payment, how many shares are in.

struct OrderLiveState: Codable, Hashable {
    /// The status words for the order («في الطريق»).
    var headline: String
    /// waiting | paid | qatya | delivered | cancelled | failed (the page's own kinds).
    var kind: String
    /// The step the order is on, in the page's words («الدفع»), and how many steps are done of how many.
    var stepLabel: String
    var done: Int
    var total: Int
    /// Other orders still on their way (besides this one).
    var others: Int
    /// The language the words were written in: the widget lays itself out the same way.
    var english: Bool
    /// payment | qatya | paid | preparing | onTheWay | delivered | cancelled | failed. Absent from an older server.
    var stage: String? = nil
    /// The step after the current one.
    var next: String? = nil
    /// Split payment: shares paid of shares. No names, no amounts.
    var sharesPaid: Int? = nil
    var sharesTotal: Int? = nil
    /// The restaurant's own number, only when the store settings hold one.
    var contact: String? = nil
    /// Share collection: when its time ends (seconds since 1970). No amount, no name.
    var endsAt: Int? = nil
    /// near: the last quarter of an hour. over: the time passed and the order has not changed yet.
    var zone: String? = nil
    /// The draw: waiting for people to join, or the result is in (never who lost).
    var lottery: String? = nil
    var joined: Int? = nil
    /// This phone's own share in a split payment: paid | unpaid. Follow only.
    var myShare: String? = nil
    /// The delivery appointment the store set (seconds since 1970) and its day in Kuwait: today | tomorrow.
    var appointmentAt: Int? = nil
    var appointmentDay: String? = nil
    /// The delivered card only, from the server's end push: when the order was marked delivered (seconds since 1970, the push's own
    /// time). The celebration needs it so it never plays for an old delivery; absent for every other state and from an older server.
    var finalAt: Int? = nil

    /// 0...1 for the progress bar; 0 when the page gave no steps.
    var progress: Double {
        guard total > 0 else { return 0 }
        return min(1, max(0, Double(done) / Double(total)))
    }
    var isFinished: Bool { ["delivered", "cancelled", "failed"].contains(kind) }
    /// Seconds a finished card stays on the Lock Screen: 15 minutes after delivery, none after a cancel or a failure.
    /// The server's end push uses the same numbers (src/lib/orderLivePush.ts), so the card leaves at the same moment
    /// whether the app or the server ends it.
    var lingerAfterEnd: TimeInterval { kind == "delivered" ? 15 * 60 : 0 }

    /// Higher wins the Dynamic Island when several cards are up (same table as the server's `liveRelevance`).
    var relevance: Double {
        if stage == "qatya" && zone == "near" { return 95 }
        return ["onTheWay": 100, "delivered": 90, "preparing": 75, "paid": 60, "qatya": 50, "payment": 30][stage ?? "payment"] ?? 10
    }

    /// Which face the card wears: the draw, the share collection's countdown, the delivery appointment, or the plain track.
    enum Moment: String { case lottery, qatya, appointment, track }
    var moment: Moment {
        if lottery != nil { return .lottery }
        if endsAt != nil && kind == "qatya" { return .qatya }
        // On the road the card says so; the appointment is for the wait before it.
        if appointmentAt != nil && !isFinished && stage != "onTheWay" { return .appointment }
        return .track
    }

    /// «دفع 3 من 5», when the order is a split payment still collecting.
    var sharesLine: String? {
        guard let paid = sharesPaid, let all = sharesTotal, all > 0 else { return nil }
        return english ? "\(paid) of \(all) paid" : "دفع \(paid) من \(all)"
    }
    var nextLine: String? {
        guard let next, !next.isEmpty else { return nil }
        return english ? "Next: \(next)" : "التالي: \(next)"
    }
    var staleLine: String { english ? "May be out of date. Open to refresh." : "قد لا تكون محدّثة. افتح للتحديث." }

    /// The whole card as one VoiceOver sentence. The order's number is left out: it is privacy-sensitive.
    func spoken(stale: Bool) -> String {
        LiveSentence.join([
            english ? "Your order" : "طلبك",
            headline,
            total > 0 ? (english ? "step \(done) of \(total)" : "الخطوة \(done) من \(total)") : "",
            sharesLine ?? "",
            nextLine ?? "",
            others > 0 ? (english ? "\(others) more orders on their way" : "و\(others) طلبات أخرى بالطريق") : "",
            stale ? staleLine : "",
        ], english: english)
    }
}

/// The attributes' fixed part; a different number is a different activity.
struct OrderLiveIdentity: Codable, Hashable {
    var ref: String
    /// The order's id, which registering a push token needs (also for a card the server started).
    var orderId: String? = nil
}

/// Kuwait time without a time-zone database: UTC+3 all year, the same arithmetic as the server (`src/native/orderStatus.ts`).
enum OrderLiveClock {
    static let qatyaNear: Double = 15 * 60
    static let appointmentGraceMs: Double = 2 * 60 * 60 * 1000
    static let kuwaitOffset = 3 * 3600

    /// `near` in the last quarter of an hour, `over` once the time passed; nil far from it or when the order has no time.
    static func qatyaZone(endsAt: Int?, now: Date) -> String? {
        guard let endsAt else { return nil }
        let left = Double(endsAt) - now.timeIntervalSince1970
        if left < 1 { return "over" }
        return left <= qatyaNear ? "near" : nil
    }

    private static func day(_ seconds: Int) -> Int { Int((Double(seconds + kuwaitOffset) / 86_400).rounded(.down)) }

    /// The appointment's day in Kuwait, or nil once it passed by more than its grace or when it is after tomorrow.
    static func appointmentDay(_ at: Int?, now: Date) -> String? {
        guard let at else { return nil }
        if now.timeIntervalSince1970 * 1000 - Double(at) * 1000 > appointmentGraceMs { return nil }
        let diff = day(at) - day(Int(now.timeIntervalSince1970.rounded(.down)))
        return diff <= 0 ? "today" : diff == 1 ? "tomorrow" : nil
    }
}

// MARK: - Phase 10: the one celebration, and the switches (charter 4.4)

/// What Order's card does at its one happy ending: «تم التوصيل». Visual only (the kit has no audio or speech). The switches are
/// compile-time kill flags: a widget extension cannot read the app's settings (there are no App Groups), so a per-person switch
/// would need a server-side field; the person's own control is the system's Reduce Motion. Rolling back is one line each.
enum OrderLiveBeauty {
    static let celebrationEnabled = true
    static let seasonsEnabled = true

    /// The widget extension remembers which deliveries already celebrated in its own defaults (the kit's `LiveCelebrationGate`).
    static var store: LiveCalmStore { LiveCalmStore(prefix: "order.live") }

    /// The request for the delivered card, or nil for every other card: a share collection (qatya), the draw, a payment stage,
    /// the road, a cancelled or failed order, a stale card, and a delivered card the server did not time-stamp. The kit then
    /// refuses it again if the delivery is older than 90 seconds or already played (per presentation `slot`).
    static func celebration(for state: OrderLiveState, identity: OrderLiveIdentity, stale: Bool, slot: String = "lock",
                            enabled: Bool = celebrationEnabled) -> LiveCelebrationRequest? {
        guard enabled, state.kind == "delivered", (state.stage ?? "delivered") == "delivered", state.moment == .track,
              let at = state.finalAt else { return nil }
        let id = identity.orderId.flatMap { $0.isEmpty ? nil : $0 } ?? identity.ref
        guard !id.isEmpty else { return nil }
        return LiveCelebrationRequest(ending: .delivered, eventKey: "order.delivered." + id, finalAt: Date(timeIntervalSince1970: Double(at)),
                                      isOld: stale, slot: slot)
    }
}
