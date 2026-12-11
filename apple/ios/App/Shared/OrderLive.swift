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
        ["onTheWay": 100, "delivered": 90, "preparing": 75, "paid": 60, "qatya": 50, "payment": 30][stage ?? "payment"] ?? 10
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
