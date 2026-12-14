import Foundation

// MARK: - The Apple Watch: what the iPhone tells it (level ج)
//
// What crosses (a `WatchSnapshot` with no items, built by `OrderWristBuilder`): the stage of the person's one followed order
// (the same pick as the Live Activity, `OrderLiveMoments.choose`), steps done of steps, how many other orders are on their way,
// and for a share collection its end, shares in of shares and whether this phone's own share is in. An opaque key of the
// order (a hash) lets the watch tap once per order. Never: the order number or id, an amount, a name, a phone, an address,
// a dish, the page's own words, an account, a cookie or a token.
// How it crosses is the kit's `WatchKitPhoneLink` (application context, complication transfer, answer to the watch's request).
// The watch makes no network calls. See apple/watch/README.md.

@MainActor
final class OrderWatchLink {
    static let shared = OrderWatchLink()
    static let handoffType = WatchHandoff.activityType(bundleID: "com.dralfailakawi.alturath")

    private static let termKey = "order.watch.term"
    private static let readAtKey = "order.watch.readAt"
    private static let forgottenKey = "order.watch.forgotten"
    /// The order last followed (its server id, kept on this phone only) and when this phone first saw it delivered.
    private static let followedKey = "order.watch.followed"
    private static let deliveredAtKey = "order.watch.deliveredAt"

    private init() {
        WatchKitPhoneLink.shared.source = { [unowned self] now in self.snapshot(at: now) }
    }

    /// At launch, before anything else: the app may have been started in the background only to answer the watch.
    func activate() { WatchKitPhoneLink.shared.activate() }

    // MARK: What the app tells it

    /// A fresh reading of the person's own orders («طلباتي»). A cached or empty list never moves the wrist, as for the Live Activity.
    func update(orders: [OOrder], english: Bool, fresh: Bool, now: Date = Date()) {
        guard OrderLiveBuild.canSync(orders: orders, fresh: fresh) else { return }
        let d = UserDefaults.standard
        let facts: OrderWristFacts?
        if let choice = OrderLiveMoments.choose(orders, english: english, now: now) {
            d.set(choice.id, forKey: Self.followedKey)
            d.removeObject(forKey: Self.deliveredAtKey)
            facts = Self.facts(choice.state, key: OrderWristFacts.token(for: choice.id))
        } else if let followed = d.string(forKey: Self.followedKey), let o = orders.first(where: { $0.id == followed }),
                  o.status.kind == "delivered" {
            // The order the wrist was following arrived: «وصل» once, from the moment this phone first saw it.
            if d.double(forKey: Self.deliveredAtKey) <= 0 { d.set(now.timeIntervalSince1970, forKey: Self.deliveredAtKey) }
            facts = OrderWristFacts(stage: "delivered", key: OrderWristFacts.token(for: followed))
        } else {
            d.removeObject(forKey: Self.followedKey)
            d.removeObject(forKey: Self.deliveredAtKey)
            facts = nil
        }
        d.removeObject(forKey: Self.forgottenKey)
        d.set(facts?.term ?? OrderWristFacts.tag, forKey: Self.termKey)
        let delivered = d.double(forKey: Self.deliveredAtKey)
        d.set(facts?.stage == "delivered" && delivered > 0 ? delivered : now.timeIntervalSince1970, forKey: Self.readAtKey)
        WatchKitPhoneLink.shared.schedulePush()
    }

    /// Signed out, or another phone number: nothing of the last person stays on the watch either.
    func signedOut() {
        let d = UserDefaults.standard
        for k in [Self.termKey, Self.readAtKey, Self.followedKey, Self.deliveredAtKey] { d.removeObject(forKey: k) }
        d.set(true, forKey: Self.forgottenKey)
        WatchKitPhoneLink.shared.schedulePush()
    }

    /// The Live Activity's state in the wrist's codes. Words are not carried: the watch has its own.
    static func facts(_ s: OrderLiveState, key: String) -> OrderWristFacts? {
        // The Live Activity's «payment» stage (an order not settled yet) is «pending» on the wrist: no money words cross.
        let raw = s.stage ?? (s.kind == "qatya" ? "qatya" : "payment")
        let stage = raw == "payment" ? "pending" : raw
        guard OrderWristFacts.stages.contains(stage) else { return nil }
        return OrderWristFacts(stage: stage, moment: s.moment.rawValue, stepsDone: s.done, stepsTotal: s.total, others: s.others,
                               sharesPaid: s.sharesPaid, sharesTotal: s.sharesTotal, endsAt: s.endsAt, myShare: s.myShare,
                               lottery: s.lottery, key: key)
    }

    // MARK: Building the snapshot

    func snapshot(at now: Date) -> WatchSnapshot? {
        let d = UserDefaults.standard
        let zone = TimeZone.current
        guard let term = d.string(forKey: Self.termKey) else {
            return WatchSnapshot.outgoing(reading: nil, forgotten: d.bool(forKey: Self.forgottenKey), at: now, zone: zone)
        }
        let stored = d.double(forKey: Self.readAtKey)
        let readAt = stored > 0 ? Date(timeIntervalSince1970: stored) : now
        return OrderWristBuilder.snapshot(facts: OrderWristFacts(term: term), readAt: readAt, now: now, zone: zone)
    }

    // MARK: «افتح على الآيفون»

    /// The watch's handoff: a screen name (`track`, `diwaniya`), never a record. Anything else is ignored.
    static func open(activity: NSUserActivity) -> Bool {
        guard activity.activityType == handoffType else { return false }
        let route = (activity.userInfo?[WatchHandoff.routeKey] as? String) ?? ""
        guard OrderAlerts.handoffRoutes.contains(route) else { return true }
        open(route: route)
        return true
    }

    /// Opens a screen by name: «طلباتي», or the diwaniya list (through the page's guarded `go`, as a universal link does).
    static func open(route: String) {
        switch route {
        case "track": OrderCompanion.shared.open("track")
        case "diwaniya":
            if let url = URL(string: "/?showSquads=true", relativeTo: KitConfig.current.baseURL)?.absoluteURL {
                ShellModel.shared.whenSignedIn { ShellModel.shared.openSitePath(url) }
            }
        default: break
        }
    }
}
