import Foundation

// MARK: - The notification's buttons, on the iPhone and on the wrist (one table, both ends)
//
// The server names a category by the push's type (src/lib/pushPrivacy.ts `pushCategory`); the iPhone app and the watch app
// register the same categories with the same buttons. Every button only OPENS a screen: none pays, orders, accepts,
// changes the cart or answers anyone, so nothing can happen twice or without the person.
//   ORDER_ALERT  every other push (as before):         «افتح», «طلباتي»
//   ORDER_TRACK  your share is ready, the draw's result: «تتبّع»
//   ORDER_DONE   an order that arrived:                  «تتبّع», «اطلب مرة أخرى» (no sender yet: the arrival is the Live Activity's
//                                                        own alert, which carries no buttons by Apple's design)
//   ORDER_JOIN   a join request waits for the host:      «راجع الطلب»
// On the wrist a button opens the watch app on one fixed card with «افتح على الآيفون» (the watch cannot open the iPhone app
// by itself). A push older than this build shows no buttons for the new categories; tapping it still opens the app.

enum OrderAlerts {
    static let alert = "ORDER_ALERT"
    static let track = "ORDER_TRACK"
    static let done = "ORDER_DONE"
    static let join = "ORDER_JOIN"

    // Button ids («open» and «destination» are the ones ORDER_ALERT always had).
    static let open = "open"
    static let myOrders = "destination"
    static let follow = "track"
    static let again = "reorder"
    static let review = "review"

    struct Button: Equatable {
        let id: String
        let arabic: String
        let english: String
        func title(arabic isArabic: Bool) -> String { isArabic ? arabic : english }
    }

    static func buttons(_ category: String) -> [Button] {
        switch category {
        case track: return [Button(id: follow, arabic: "تتبّع", english: "Track")]
        case done: return [Button(id: follow, arabic: "تتبّع", english: "Track"), Button(id: again, arabic: "اطلب مرة أخرى", english: "Order again")]
        case join: return [Button(id: review, arabic: "راجع الطلب", english: "Review")]
        case alert: return [Button(id: open, arabic: "افتح", english: "Open"), Button(id: myOrders, arabic: "طلباتي", english: "My orders")]
        default: return []
        }
    }

    static let all = [alert, track, done, join]

    /// What the lock screen says instead of a hidden preview.
    static func placeholder(arabic: Bool) -> String { arabic ? "تنبيه جديد" : "New alert" }

    /// Where a button (or the notification itself) leads: a screen name, never a record.
    enum Route: String, Equatable { case track, reorder, diwaniya, open }

    /// `action` is the button's id, or nil for a tap on the notification itself. Nil: the app's own default handling.
    static func route(category: String, action: String?) -> Route? {
        switch (category, action) {
        case (_, follow?), (_, myOrders?): return .track
        case (_, again?): return .reorder
        case (_, review?): return .diwaniya
        case (join, nil): return .diwaniya
        case (track, nil), (done, nil): return .track
        default: return nil
        }
    }

    /// The handoff route the watch hands to the iPhone for a route (`WatchHandoff.route` only accepts a-z 0-9 - _ /).
    static func handoff(_ route: Route) -> String {
        switch route {
        case .track, .reorder: return "track"
        case .diwaniya: return "diwaniya"
        case .open: return "track"
        }
    }

    /// The only handoff routes the iPhone accepts from its watch.
    static let handoffRoutes: Set<String> = ["track", "diwaniya"]
}
