import Foundation

// MARK: - What the Live Activity shows (the status the person's own «طلباتي» screen already shows)
//
// Written by the app and drawn by the widget extension. Foundation only, so the unit tests run it.
// It holds NO amount, name, phone, address or dish: the order's number, the page's own status words and the step it is on.
// The activity state has no amount, name, phone, address or dish. APNs updates carry only these same fields.

struct OrderLiveState: Codable, Hashable {
    /// The page's own status words for the order («قيد التحضير»).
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

    /// 0...1 for the progress bar; 0 when the page gave no steps.
    var progress: Double {
        guard total > 0 else { return 0 }
        return min(1, max(0, Double(done) / Double(total)))
    }
    var isFinished: Bool { ["delivered", "cancelled", "failed"].contains(kind) }
    /// Seconds a finished card stays on the Lock Screen: 15 minutes after delivery, none after a cancel or a failure.
    /// The server's end push uses the same numbers (server.ts sendActivityKitPush, "dismissal-date"), so the card
    /// leaves at the same moment whether the app or the server ends it.
    var lingerAfterEnd: TimeInterval { kind == "delivered" ? 15 * 60 : 0 }
}

/// «إخفاء» on the Live Activity: the person hides the card for THIS order number only; another order shows again.
enum OrderLiveHide {
    static let defaultsKey = "order.live.hiddenRef"
    static func isHidden(ref: String, stored: String?) -> Bool { !ref.isEmpty && ref == stored }
}

/// The attributes' fixed part (the order's number); a different number is a different activity.
struct OrderLiveIdentity: Codable, Hashable {
    var ref: String
}
