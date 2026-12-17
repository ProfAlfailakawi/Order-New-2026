import UIKit
#if canImport(ActivityKit)
import ActivityKit
#endif

/// The order's Live Activity: which order it follows and what it says. Starting, updating, ending, orphan cleanup, push
/// tokens and retries are LiveActivityKit's. It starts only while one of the person's OWN orders is on its way (here, or
/// from the server once a payment is confirmed) and never carries an amount, a name or an address. No audio, no speech.
@MainActor
final class OrderLive {
    static let shared = OrderLive()
    /// An order's status only refreshes when the app loads it or a push arrives; past this it is marked as possibly old.
    private static let staleAfter: TimeInterval = 45 * 60
    private enum Key {
        static let hidden = "order.live.hiddenRef"
        static let phone = "order.live.phone"
        static let orderID = "order.live.orderId"
        static let english = "order.live.english"
        static let device = "order.live.deviceId"
    }
    private var defaults: UserDefaults { .standard }
    private var hostBox: AnyObject?

    #if canImport(ActivityKit)
    @available(iOS 16.2, *)
    private var host: OrderLiveHost {
        if let h = hostBox as? OrderLiveHost { return h }
        let h = OrderLiveHost()
        hostBox = h
        return h
    }
    #endif

    /// A random id for this install: the server opens at most one card per device and order.
    private var deviceID: String {
        if let id = defaults.string(forKey: Key.device) { return id }
        let id = UUID().uuidString
        defaults.set(id, forKey: Key.device)
        return id
    }

    /// What the server checks before it gives the widgets a key: the phone and one of its own orders, as for a card.
    func widgetProof(orders: [OOrder], english: Bool) -> [String: String]? {
        guard let phone = OrderNative.shared.phone, phone.count == 8, let order = OOrders.sorted(orders).first?.id, !order.isEmpty else { return nil }
        var proof = ["phone": phone, "orderId": order, "deviceId": deviceID, "language": english ? "en" : "ar"]
        if let device = GlanceSilent.deviceToken { proof["device"] = device }
        return proof
    }

    /// From `didFinishLaunching`: cleans up after a forced quit, and receives tokens of cards the server started.
    func start() {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        defaults.removeObject(forKey: "order.live.tokens")   // the old token list
        host.kit.start()
        // Switched off stays off after a relaunch, and a card the server had already sent on its way ends on arrival.
        if !OrderLiveCalm().isOn { stopEverywhere() }
        Task {
            for await card in Activity<OrderLiveAttributes>.activityUpdates where !OrderLiveCalm().isOn { host.kit.end(card) }
        }
        #if DEBUG
        startDemo()
        #endif
        #endif
    }

    #if DEBUG && canImport(ActivityKit)
    /// Simulator screenshots only (`-LiveDemo onTheWay [-LiveDemoStale YES] [-LiveDemoEnglish YES]`): a local card with
    /// made-up values, no push token, no server. Compiled out of release builds.
    @available(iOS 16.2, *)
    private func startDemo() {
        guard let stage = defaults.string(forKey: "LiveDemo") else { return }
        let english = defaults.bool(forKey: "LiveDemoEnglish")
        let collecting = stage == "qatya" || stage.hasPrefix("lottery")
        let splits = stage == "qatya" ? [["status": "paid"], ["status": "paid"], ["status": "paid"], ["status": "pending"], ["status": "pending"]] : []
        let steps: [(String, String)] = collecting
            ? [("created", "تم إنشاء الطلب"), ("payment", "الدفع"), ("paid", "تم الدفع بنجاح"), ("delivered", "تم التوصيل")]
            : [("created", "تم إنشاء الطلب"), ("payment", "الدفع"), ("paid", "تم الدفع بنجاح"), (stage == "preparing" ? "preparing" : "on-the-way", stage == "preparing" ? "التجهيز" : "في الطريق"), ("delivered", "تم التوصيل")]
        let current = collecting ? 1 : 3
        var order: [String: Any] = ["id": "demo", "ref": "ORD-1042",
            "status": ["text": collecting ? "قيد تجميع القطية" : "تم الدفع بنجاح", "kind": collecting ? "qatya" : "paid",
                       "steps": steps.enumerated().map { ["key": $0.element.0, "label": $0.element.1, "state": $0.offset < current ? "done" : $0.offset == current ? "current" : "pending"] }],
            "splits": splits]
        // Made-up moments for the screenshots: the share countdown, the draw, the delivery appointment.
        let nowSeconds = Int(Date().timeIntervalSince1970)
        switch stage {
        case "qatya": order["live"] = ["endsAt": nowSeconds + 40 * 60, "myShare": "unpaid"]
        case "lottery": order["live"] = ["lottery": "waiting", "joined": 4]
        case "lotteryReady": order["live"] = ["lottery": "ready", "joined": 4]
        case "appointment": order["live"] = ["appointmentAt": nowSeconds + 90 * 60]
        default: break
        }
        guard let data = try? JSONSerialization.data(withJSONObject: order), let o = try? JSONDecoder().decode(OOrder.self, from: data) else { return }
        var state = OrderLiveBuild.state(for: o, others: 1, english: english)
        state.contact = "+96500000000"
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(defaults.bool(forKey: "LiveDemoStale") ? 2 : Self.staleAfter), relevanceScore: state.relevance)
        let kit = host.kit
        Task {
            for a in kit.activities { await a.end(nil, dismissalPolicy: .immediate) }
            do { _ = try Activity.request(attributes: OrderLiveAttributes(identity: OrderLiveIdentity(ref: "ORD-1042", orderId: "demo")), content: content, pushType: nil) }
            catch { NSLog("[OrderLive] demo failed: %@", String(describing: error)) }
        }
    }
    #endif

    /// `orders` are the person's OWN orders (the caller guarantees it).
    func sync(orders: [OOrder], english: Bool) {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        // An empty list never clears the card or its registration (see OrderLiveBuild.canSync).
        guard !orders.isEmpty else { return }
        let kit = host.kit
        guard kit.enabled else { kit.endAll(); return }
        let phone = OrderNative.shared.phone ?? ""
        let known = defaults.string(forKey: Key.phone)
        // A different person: nothing of the last one stays.
        if let known, phone != known { forget() }
        // Switched off: the phone and the newest order are still noted, so switching on again works at once.
        if !OrderLiveCalm().isOn {
            if phone.count == 8 {
                defaults.set(phone, forKey: Key.phone)
                defaults.set(english, forKey: Key.english)
                if let newest = OOrders.sorted(orders).first?.id { defaults.set(newest, forKey: Key.orderID) }
            }
            kit.endAll()
            return
        }
        var choice: OrderLiveChoice?   // the card's key is the order's id: `ref` is only its last four characters
        if phone.count == 8 {
            defaults.set(phone, forKey: Key.phone)
            defaults.set(english, forKey: Key.english)
            if let newest = OOrders.sorted(orders).first?.id { defaults.set(newest, forKey: Key.orderID) }
            // The calm charter chooses ONE moment (the share countdown, the draw, the appointment, the road) and counts the rest
            // into «و2 غيرها». What the person hid stays hidden for the same event only; a device that pressed «إخفاء» before this
            // version keeps that order hidden (the old key is still read).
            let legacyHidden = defaults.string(forKey: Key.hidden)
            let calm = OrderLiveCalm()
            choice = OrderLiveMoments.choose(orders, english: english, now: Date(), hide: calm.hide, settings: calm.settings,
                                             allowing: { !LiveHide.isHidden(key: $0.id, stored: legacyHidden) })
        }

        let plan = LiveReconcile.plan(kit.cards(), desired: choice?.id)
        for id in plan.forget { kit.unregister(id) }
        for id in plan.end {
            let card = kit.activity(id)
            let last = card.flatMap { OrderLiveBuild.finished(ref: $0.attributes.identity.ref, orderId: $0.attributes.identity.orderId, in: orders, english: english) }
            kit.end(card, final: last, linger: last?.lingerAfterEnd ?? 0)
        }
        if let choice {
            let current = kit.activity(plan.keep)
            var state = choice.state
            // The restaurant's number arrives with server pushes only: a local update keeps it.
            state.contact = current?.content.state.contact
            let content = ActivityContent(state: state, staleDate: OrderLiveBuild.staleDate(for: state, now: Date()), relevanceScore: state.relevance)
            if let current { kit.update(current, content: content) }
            else {
                kit.request(OrderLiveAttributes(identity: OrderLiveIdentity(ref: choice.ref, orderId: choice.id)), content: content)
                OrderLiveCalm().record(.shown, kind: choice.kind)
            }
        }
        kit.refreshStartRegistration()
        #endif
    }

    /// The «شاشة القفل» switch.
    func setOn(_ on: Bool) {
        OrderLiveCalm().isOn = on
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        guard on else { stopEverywhere(); return }
        host.kit.refreshStartRegistration()
        // The card of an order already on its way comes back now, not at the next reading.
        if let phone = OrderNative.shared.phone, phone.count == 8 { Task { await OrderData.shared.loadTrack(phone: phone) } }
        #endif
    }

    /// Whether a card is up right now.
    var hasCard: Bool {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return false }
        return host.kit.activities.contains { $0.activityState == .active || $0.activityState == .stale }
        #else
        return false
        #endif
    }

    /// «إخفاء بطاقة اليوم فقط»: the same as the card's own «إخفاء».
    func hideAll() async {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        for ref in Set(host.kit.activities.map { $0.attributes.identity.ref }) { await hide(ref: ref) }
        #endif
    }

    #if canImport(ActivityKit)
    /// Ends every card and takes back the token the server would start the next one with.
    @available(iOS 16.2, *)
    private func stopEverywhere() {
        host.kit.endAll()
        host.kit.removeStartRegistration(extra: ["deviceId": deviceID])
    }
    #endif

    /// Another person, or nobody: nothing of the last person stays on the Lock Screen or at the server.
    func forget() {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        host.kit.endAll()
        if defaults.string(forKey: Key.phone) != nil { host.kit.removeStartRegistration(extra: ["deviceId": deviceID]) }
        // A «إخفاء» belongs to the person who pressed it: the next person starts with a clean slate.
        for key in [Key.hidden, Key.phone, Key.orderID] { defaults.removeObject(forKey: key) }
        OrderLiveCalm().forget()
        #endif
    }

    /// The Live Activity's «إخفاء» button: ends that order's card on this device and unregisters its push token.
    /// Nothing about the order itself changes. Waits for the server, since the app may be running only for this.
    func hide(ref: String) async {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        let kit = host.kit
        let cards = kit.activities.filter { $0.attributes.identity.ref == ref }
        // Remembered by the order's id and the moment shown, so another order that shares the short number is not hidden with it
        // and the delivery that follows a share collection is a new event.
        if let card = cards.first { rememberHidden(card) } else { defaults.set(ref, forKey: Key.hidden) }
        var waits: [Task<Void, Never>] = []
        for card in cards {
            if let wait = kit.end(card) { waits.append(wait) }
        }
        for wait in waits { await wait.value }
        #endif
    }

    /// The restaurant's number carried by the card, for «اتصل».
    var contactNumber: String? {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return nil }
        return host.kit.activities.compactMap { $0.content.state.contact }.first { !$0.isEmpty }
        #else
        return nil
        #endif
    }

    #if canImport(ActivityKit)
    fileprivate func registrationBody(ref: String, orderID: String?, activityID: String, token: String, english: Bool) -> [String: String]? {
        guard OrderLiveCalm().isOn, let phone = defaults.string(forKey: Key.phone), let order = orderID ?? defaults.string(forKey: Key.orderID) else { return nil }
        return ["phone": phone, "orderId": order, "activityId": activityID, "token": token,
                "language": english ? "en" : "ar", "deviceId": deviceID]
    }

    fileprivate func startBody(token: String) -> [String: String]? {
        guard OrderLiveCalm().isOn, let phone = defaults.string(forKey: Key.phone), let order = defaults.string(forKey: Key.orderID) else { return nil }
        return ["phone": phone, "orderId": order, "token": token, "deviceId": deviceID,
                "language": defaults.bool(forKey: Key.english) ? "en" : "ar",
                "os": String(ProcessInfo.processInfo.operatingSystemVersion.majorVersion)]
    }

    /// The person swiped the card away: that moment of that order is hidden.
    fileprivate func swiped(key: String) {
        if #available(iOS 16.2, *), let card = host.kit.activities.first(where: { OrderLiveBuild.key($0.attributes.identity) == key }) {
            rememberHidden(card)
        } else {
            OrderLiveCalm().hideCard(moment: .track, orderId: key)
        }
    }

    @available(iOS 16.2, *)
    private func rememberHidden(_ card: Activity<OrderLiveAttributes>) {
        OrderLiveCalm().hideCard(moment: card.content.state.moment, orderId: OrderLiveBuild.key(card.attributes.identity))
    }
    #endif
}

#if canImport(ActivityKit)
/// This app's side of LiveActivityKit: the order's key and the bodies its server takes.
@available(iOS 16.2, *)
@MainActor
final class OrderLiveHost: LiveHost {
    typealias Attributes = OrderLiveAttributes

    private(set) lazy var kit = LiveCoordinator(
        host: self,
        paths: LivePaths(register: "/api/order-live-activity/register", unregister: "/api/order-live-activity/unregister",
                         registerStart: "/api/order-live-activity/start-token", removeStart: "/api/order-live-activity/start-token/remove",
                         prefix: "order.live"),
        transport: LiveTransport(baseURL: OrderConfig.baseURL))

    func liveKey(_ attributes: OrderLiveAttributes) -> String { OrderLiveBuild.key(attributes.identity) }

    func registration(_ activity: Activity<OrderLiveAttributes>, token: String) -> [String: String]? {
        OrderLive.shared.registrationBody(ref: activity.attributes.identity.ref, orderID: activity.attributes.identity.orderId,
                                          activityID: activity.id, token: token, english: activity.content.state.english)
    }

    func startRegistration(token: String) -> [String: String]? { OrderLive.shared.startBody(token: token) }

    func dismissedByPerson(key: String) { OrderLive.shared.swiped(key: key) }
}
#endif
