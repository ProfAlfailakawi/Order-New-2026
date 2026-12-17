import Foundation

// The Live Activity's moments (qatya countdown, the draw, the delivery appointment, the plain track) and the calm charter's
// choice between them. Pure Foundation plus the kit's calm rules: the unit tests in apple/NativeTests run this very file.
//
// Everything here FOLLOWS an order the person already has. No amount, no name, no address, no payment action: a share
// collection shows how long it has left and how many shares are in; the app never pays, links to a payment or touches the
// cart. Which stage an order is in is the store's data (who sets «قيد التجهيز» and «في الطريق» is the owner's decision).

/// The calm charter's labels for this app's cards: static category names, never an id (see `LiveMetrics.cleanKind`).
enum OrderLiveKinds {
    static let qatya = "order.qatya"
    static let lottery = "order.lottery"
    static let track = "order.track"
    static let all: Set<String> = [qatya, lottery, track]

    static func kind(of moment: OrderLiveState.Moment) -> String {
        switch moment {
        case .qatya: return qatya
        case .lottery: return lottery
        case .appointment, .track: return track
        }
    }
    /// What «إخفاء» remembers: the moment of THIS order. Hiding the share countdown never hides the delivery that follows it.
    static func eventKey(moment: OrderLiveState.Moment, orderId: String) -> String {
        "\(moment == .appointment ? OrderLiveState.Moment.track.rawValue : moment.rawValue):\(orderId)"
    }
}

/// One order as a possible card: its candidate for the priority engine, and the state it would show.
struct OrderLiveCandidate: Equatable {
    var candidate: LiveCandidate
    var order: OOrder
    var state: OrderLiveState
}

/// What the person's single card is, once the calm rules chose.
struct OrderLiveChoice: Equatable {
    var id: String
    var ref: String
    var eventKey: String
    var kind: String
    var state: OrderLiveState
    var pick: LivePick
}

enum OrderLiveMoments {
    /// The written order (charter section 6.4): what ends soonest (a share collection), then what needs the person (the
    /// draw's result), then what they only follow, the earliest appointment first, then the road before the kitchen before payment.
    static func priority(of state: OrderLiveState) -> (LivePriorityClass, rank: Int, endsAt: Date?) {
        switch state.moment {
        case .qatya:
            return (.endsSoonest, 0, state.endsAt.map { Date(timeIntervalSince1970: Double($0)) })
        case .lottery:
            return state.lottery == "ready" ? (.needsYou, 0, nil) : (.followOnly, 1, nil)
        case .appointment:
            return (.followOnly, 2, state.appointmentAt.map { Date(timeIntervalSince1970: Double($0)) })
        case .track:
            let road = ["onTheWay": 0, "preparing": 1, "paid": 2, "payment": 3][state.stage ?? "payment"] ?? 4
            return (.followOnly, 3 + road, nil)
        }
    }

    static func candidates(_ orders: [OOrder], english: Bool, now: Date) -> [OrderLiveCandidate] {
        OOrders.sorted(orders).enumerated().compactMap { index, order in
            guard OOrders.isActive(order), !order.id.isEmpty else { return nil }
            var state = OrderLiveBuild.state(for: order, others: 0, english: english, now: now)
            // A share collection ended more than ten minutes ago is the plain order card again (the server ends its countdown card).
            if let endsAt = state.endsAt, now.timeIntervalSince1970 > Double(endsAt) + 600 { state.endsAt = nil; state.zone = nil }
            let p = priority(of: state)
            let moment = state.moment
            return OrderLiveCandidate(
                candidate: LiveCandidate(key: order.id, kind: OrderLiveKinds.kind(of: moment), priority: p.0, endsAt: p.endsAt, rank: p.rank,
                                         tiebreak: String(format: "%05d", index), eventKey: OrderLiveKinds.eventKey(moment: moment, orderId: order.id)),
                order: order, state: state)
        }
    }

    /// One card for the person: the best moment that is not hidden and not switched off; the others are the number «و2 غيرها».
    /// `allowing` adds a rule on top of the memory and the settings (the Phase 1 «hidden order» a device may still hold).
    static func choose(_ orders: [OOrder], english: Bool, now: Date, hide: LiveHideMemory = LiveHideMemory(),
                       settings: LiveCalmSettings = LiveCalmSettings(), allowing: (OOrder) -> Bool = { _ in true }) -> OrderLiveChoice? {
        let all = candidates(orders, english: english, now: now)
        let byKey = Dictionary(all.map { ($0.candidate.key, $0) }, uniquingKeysWith: { first, _ in first })
        let pick = LivePriorityEngine.pick(all.map(\.candidate)) { candidate in
            hide.allows(eventKey: candidate.eventKey, kind: candidate.kind) && settings.cardAllowed(kind: candidate.kind)
                && (byKey[candidate.key].map { allowing($0.order) } ?? false)
        }
        guard let primary = pick.primary, let found = byKey[primary.key] else { return nil }
        var state = found.state
        state.others = pick.othersCount
        return OrderLiveChoice(id: found.order.id, ref: OrderLiveBuild.reference(found.order), eventKey: primary.eventKey, kind: primary.kind,
                               state: state, pick: pick)
    }
}

/// The charter's memory for this app: hidden events, the person's switches and the counters, in `UserDefaults` under
/// `order.live.calm.*`. Nothing leaves the device, and nothing here asks for a permission: iOS asks the one question that
/// matters («Allow Live Activities?») by itself at the first card, never at launch.
struct OrderLiveCalm {
    let store: LiveCalmStore

    init(defaults: UserDefaults = .standard) { store = LiveCalmStore(prefix: "order.live", defaults: defaults) }

    var hide: LiveHideMemory {
        get { store.load("hide", default: LiveHideMemory()) }
        nonmutating set { store.save(newValue, "hide") }
    }
    var settings: LiveCalmSettings {
        get { store.load("settings", default: LiveCalmSettings()) }
        nonmutating set { store.save(newValue, "settings") }
    }
    /// The person's «شاشة القفل» switch. Off means no card starts anywhere and the server holds no start token for this phone.
    var isOn: Bool {
        get { !settings.allOff }
        nonmutating set { var s = settings; s.allOff = !newValue; settings = s }
    }
    var metrics: LiveMetrics {
        get { store.load("metrics", default: LiveMetrics()) }
        nonmutating set { store.save(newValue, "metrics") }
    }

    @discardableResult
    func record(_ event: LiveMetrics.Event, kind: String) -> Bool {
        var m = metrics
        guard m.record(event, kind: kind, allowed: OrderLiveKinds.all) else { return false }
        metrics = m
        return true
    }

    /// «إخفاء» pressed for the card of this moment.
    @discardableResult
    func hideCard(moment: OrderLiveState.Moment, orderId: String, now: Date = Date()) -> LiveHideOutcome {
        var memory = hide
        let kind = OrderLiveKinds.kind(of: moment)
        let outcome = memory.hide(eventKey: OrderLiveKinds.eventKey(moment: moment, orderId: orderId), kind: kind, now: now)
        hide = memory
        switch outcome {
        case .hidden, .askToStop: record(.hidden, kind: kind)
        case .alreadyHidden, .ignored: break
        }
        return outcome
    }

    /// A «hide» belongs to the person who pressed it: someone else on this phone starts clean. The switches are the device's
    /// and the counters hold no person, so they stay.
    func forget() { store.remove("hide") }
}
