import Foundation

// MARK: - What التراث says on the wrist (the reading, both ends)
//
// Level ج of the watch charter: the order's notification and its buttons, the Live Activity (which reaches the wrist by
// itself through the Smart Stack), and ONE face. The iPhone hands over one `WatchSnapshot` (the shared kit's wire format)
// with no items at all: everything rides in `term` as `o1;s=w;d=2/4;o=1;k=…` (one-letter codes, at most 60 characters).
//
// What crosses is a handful of fixed codes and small numbers, never free text:
//   • the stage of the person's one followed order (the same pick as the Live Activity), from a closed list;
//   • for a share collection (قطّية): when its time ends, how many shares are in of how many, and whether this phone's
//     own share is in (paid / not yet). Counts only;
//   • steps done of steps, and how many other orders are on their way;
//   • an opaque key of the order (a hash, never its number or id) so a tap is made once per order.
// Never on the wrist: the order number, an amount, a name, a phone, an address, a dish, the page's own status text.
// The watch turns the codes into its own fixed words (`OrderWristText`). Foundation only, so the unit tests run it.

struct OrderWristFacts: Equatable {
    /// pending (before it is settled) | qatya | paid | preparing | onTheWay | delivered. Anything else is dropped (cancelled and failed orders are not followed).
    var stage: String
    /// track | qatya | lottery | appointment (the Live Activity's moment).
    var moment: String = "track"
    var stepsDone = 0
    var stepsTotal = 0
    /// Other orders on their way besides this one.
    var others = 0
    /// Share collection: shares in of shares, the end of its time (seconds since 1970), this phone's own share.
    var sharesPaid: Int?
    var sharesTotal: Int?
    var endsAt: Int?
    /// paid | unpaid | nil (not part of the collection, or unknown).
    var myShare: String?
    /// The draw: waiting | ready. Never who lost.
    var lottery: String?
    /// An opaque key of the order (`OrderWristFacts.token(for:)`), for once-per-order taps only.
    var key = ""

    static let tag = "o1"
    static let stages: Set<String> = ["pending", "qatya", "paid", "preparing", "onTheWay", "delivered"]
    static let moments: Set<String> = ["track", "qatya", "lottery", "appointment"]

    init(stage: String, moment: String = "track", stepsDone: Int = 0, stepsTotal: Int = 0, others: Int = 0,
         sharesPaid: Int? = nil, sharesTotal: Int? = nil, endsAt: Int? = nil, myShare: String? = nil, lottery: String? = nil, key: String = "") {
        self.stage = stage; self.moment = moment; self.stepsDone = stepsDone; self.stepsTotal = stepsTotal; self.others = others
        self.sharesPaid = sharesPaid; self.sharesTotal = sharesTotal; self.endsAt = endsAt; self.myShare = myShare
        self.lottery = lottery; self.key = key
    }

    private static func clip(_ n: Int, _ hi: Int) -> Int { min(max(n, 0), hi) }

    // One letter each on the wire: the kit keeps at most 60 characters of `term` (the longest term is 59, a test checks it).
    static let stageCodes = ["pending": "a", "qatya": "q", "paid": "p", "preparing": "r", "onTheWay": "w", "delivered": "v"]
    static let momentCodes = ["track": "t", "qatya": "q", "lottery": "l", "appointment": "a"]
    private static func decode(_ code: String?, _ table: [String: String]) -> String? {
        guard let code else { return nil }
        return table.first { $0.value == code }?.key
    }

    /// The facts as they cross, every value clamped and every word from a closed list. Nil for a stage that is not followed.
    var term: String? {
        guard let s = Self.stageCodes[stage] else { return nil }
        var p = [Self.tag, "s=\(s)"]
        if let m = Self.momentCodes[moment], m != "t" { p.append("m=\(m)") }
        if stepsTotal > 0 { p.append("d=\(Self.clip(min(stepsDone, stepsTotal), 20))/\(Self.clip(stepsTotal, 20))") }
        if others > 0 { p.append("o=\(Self.clip(others, 9))") }
        if let a = sharesPaid, let b = sharesTotal, b > 0 { p.append("p=\(Self.clip(min(a, b), 99))/\(Self.clip(b, 99))") }
        if let e = endsAt, e > 0, Int64(e) < 4_000_000_000 { p.append("e=" + String(e, radix: 36)) }
        if let y = myShare, y == "paid" || y == "unpaid" { p.append("y=\(y == "paid" ? "p" : "u")") }
        if let l = lottery, l == "waiting" || l == "ready" { p.append("l=\(l == "ready" ? "r" : "w")") }
        if let k = Self.safeKey(key) { p.append("k=\(k)") }
        return p.joined(separator: ";")
    }

    /// Anything that is not this version's term reads as «no order», never as a guess.
    init?(term: String) {
        let parts = term.split(separator: ";").map(String.init)
        guard parts.first == Self.tag else { return nil }
        var kv: [String: String] = [:]
        for p in parts.dropFirst() {
            let pair = p.split(separator: "=", maxSplits: 1).map(String.init)
            if pair.count == 2 { kv[pair[0]] = pair[1] }
        }
        guard let stage = Self.decode(kv["s"], Self.stageCodes) else { return nil }
        func pair(_ k: String) -> (Int, Int)? {
            let ab = (kv[k] ?? "").split(separator: "/").compactMap { Int($0) }
            guard ab.count == 2, ab[1] > 0 else { return nil }
            return (Self.clip(min(ab[0], ab[1]), 99), Self.clip(ab[1], 99))
        }
        self.init(stage: stage, moment: Self.decode(kv["m"], Self.momentCodes) ?? "track",
                  others: kv["o"].flatMap { Int($0) }.map { Self.clip($0, 9) } ?? 0)
        if let d = pair("d") { stepsDone = min(d.0, 20); stepsTotal = min(d.1, 20) }
        if let sh = pair("p") { sharesPaid = sh.0; sharesTotal = sh.1 }
        if let e = kv["e"].flatMap({ Int($0, radix: 36) }), e > 0 { endsAt = e }
        if let y = kv["y"] { myShare = y == "p" ? "paid" : (y == "u" ? "unpaid" : nil) }
        if let l = kv["l"] { lottery = l == "r" ? "ready" : (l == "w" ? "waiting" : nil) }
        key = kv["k"].flatMap(Self.safeKey) ?? ""
    }

    /// 8 lower-case hex digits, nothing else.
    static func safeKey(_ raw: String) -> String? {
        guard raw.count == 8, raw.unicodeScalars.allSatisfy({ ($0.value >= 48 && $0.value <= 57) || ($0.value >= 97 && $0.value <= 102) }) else { return nil }
        return raw
    }

    /// An opaque, stable key of an order's id (32-bit FNV-1a, 8 hex digits). The id itself never crosses; the key only tells
    /// one order's tap from another's.
    static func token(for orderID: String) -> String {
        var h: UInt32 = 0x811c9dc5
        for b in Array("alturath.watch.\(orderID)".utf8) { h ^= UInt32(b); h = h &* 0x01000193 }
        let hex = String(h, radix: 16)
        return String(repeating: "0", count: 8 - hex.count) + hex
    }
}

// MARK: - The iPhone side

enum OrderWristBuilder {
    /// A signed-in reading: the followed order's facts, or none (no order on its way). No items cross.
    static func snapshot(facts: OrderWristFacts?, readAt: Date, now: Date, zone: TimeZone) -> WatchSnapshot {
        .make(readAt: min(readAt, now), sentAt: now, zone: zone, term: facts?.term ?? OrderWristFacts.tag, weekend: false, all: [], badge: nil)
    }
}

// MARK: - The wrist side

/// The one thing the face, the Smart Stack card and the app say.
enum OrderFace: Equatable {
    /// An order on its way, by stage.
    case order(OrderWristFacts)
    /// A share collection whose time is running (or just ran out).
    case qatya(OrderWristFacts, endsAt: Date)
    /// The order was delivered a moment ago (it stays `deliveredLinger`).
    case delivered
    /// Nothing to follow: no order, signed out, waiting for the first reading, or a reading too old to say anything.
    case state(WatchDay)
}

enum OrderWrist {
    /// «وصل» stays this long after the iPhone saw it, as the Live Activity's delivered card does (15 minutes).
    static let deliveredLinger: TimeInterval = 15 * 60
    /// The Live Activity calls itself «possibly old» after 45 minutes; the wrist says when it last heard from the iPhone after that.
    static let freshFor: TimeInterval = 45 * 60
    /// A reading older than this says nothing about an order (it is surely over or moved on).
    static let trustFor: TimeInterval = 12 * 3600
    /// A share collection whose time passed shows «انتهى وقت القطّية» this long, then the plain order again (as on the iPhone).
    static let qatyaAfter: TimeInterval = 10 * 60
    /// The last quarter of an hour of a share collection.
    static let qatyaNear: TimeInterval = 15 * 60

    static func facts(of s: WatchSnapshot?) -> OrderWristFacts? {
        guard let s, s.status == .signedIn else { return nil }
        return OrderWristFacts(term: s.term)
    }

    static func isFresh(_ s: WatchSnapshot, at now: Date) -> Bool { max(now.timeIntervalSince(s.readAt), 0) <= freshFor }

    static func face(_ s: WatchSnapshot?, at now: Date) -> OrderFace {
        guard let s else { return .state(.waiting) }
        if s.status == .signedOut { return .state(.signedOut) }
        let age = max(now.timeIntervalSince(s.readAt), 0)
        guard let f = OrderWristFacts(term: s.term) else { return .state(.empty) }
        if age > trustFor { return .state(.stale(s.readAt)) }
        if f.stage == "delivered" { return age <= deliveredLinger ? .delivered : .state(.empty) }
        if f.moment == "qatya", let e = f.endsAt {
            let end = Date(timeIntervalSince1970: Double(e))
            if now.timeIntervalSince(end) <= qatyaAfter { return .qatya(f, endsAt: end) }
        }
        return .order(f)
    }

    /// When the face's meaning changes: the share collection's last quarter, its end and the end of «انتهى», the delivered
    /// linger, the «possibly old» line, the trust limit. Nothing redraws each second (the count is the system's).
    static func timelineDates(_ s: WatchSnapshot?, from now: Date, limit: Int = 30) -> [Date] {
        guard let s, s.status == .signedIn else { return [now] }
        var dates: Set<Date> = [s.readAt.addingTimeInterval(deliveredLinger), s.readAt.addingTimeInterval(freshFor),
                                s.readAt.addingTimeInterval(trustFor)]
        if let e = facts(of: s)?.endsAt {
            let end = Date(timeIntervalSince1970: Double(e))
            dates.formUnion([end.addingTimeInterval(-qatyaNear), end, end.addingTimeInterval(qatyaAfter)])
        }
        return [now] + dates.filter { $0 > now }.sorted().prefix(max(limit - 1, 0))
    }

    /// How much the Smart Stack wants the card: the share collection's last quarter and the road first, the kitchen less,
    /// payment and a plain wait low, nothing when there is no order.
    static func relevance(_ s: WatchSnapshot?, at now: Date) -> Float {
        switch face(s, at: now) {
        case .qatya(_, let end):
            let left = end.timeIntervalSince(now)
            return left <= 0 ? 0.3 : (left <= qatyaNear ? 1 : 0.8)
        case .order(let f):
            if f.lottery == "ready" { return 0.8 }
            switch f.stage {
            case "onTheWay": return s.map { isFresh($0, at: now) } == true ? 0.9 : 0.5
            case "preparing": return 0.6
            default: return 0.3
            }
        case .delivered: return 0.5
        case .state: return 0
        }
    }

    /// The span the Smart Stack should consider: while a share collection runs (until its «انتهى»), else three hours from the
    /// reading of an order on its way. Nothing when there is no order.
    static func relevantSpans(_ s: WatchSnapshot?, from now: Date) -> [DateInterval] {
        guard let s, let f = facts(of: s), f.stage != "delivered" else { return [] }
        let end: Date
        if f.moment == "qatya", let e = f.endsAt { end = Date(timeIntervalSince1970: Double(e)).addingTimeInterval(qatyaAfter) }
        else { end = s.readAt.addingTimeInterval(3 * 3600) }
        guard end > now else { return [] }
        return [DateInterval(start: max(s.readAt, now.addingTimeInterval(-60)), end: end)]
    }
}

// MARK: - The two taps (pure rules; the tap itself is the kit's `WatchKitHaptic.play`)
//
// Exactly the moments section 6.11 names, nothing else:
//   • «نداء» when the order arrives, only if the wrist hears of it within `arrivalFreshFor` of the iPhone seeing it (a delivery
//     learned an hour later is shown, never tapped);
//   • «تذكير» at the start of a share collection's last quarter of an hour, only when this phone's own share is not in (the same
//     rule as the server's «باقي ربع ساعة» alert), and only within the kit's 30 seconds of its moment.
// One event id per order (the opaque key), so a reading that arrives twice taps once. Quiet hours are the kit's.

struct OrderWristCue: Equatable {
    let id: String
    let at: Date
    let kind: WatchHapticKind
}

enum OrderWristCues {
    static let arrivalFreshFor: TimeInterval = 90
    static let staleAfter: TimeInterval = WatchTimerCues.staleAfter

    static func cues(_ s: WatchSnapshot?) -> [OrderWristCue] {
        guard let s, let f = OrderWrist.facts(of: s), !f.key.isEmpty else { return [] }
        if f.stage == "delivered" { return [OrderWristCue(id: "ord.arrived.\(f.key)", at: s.readAt, kind: .call)] }
        if f.moment == "qatya", let e = f.endsAt, f.myShare != "paid" {
            let at = Date(timeIntervalSince1970: Double(e)).addingTimeInterval(-OrderWrist.qatyaNear)
            return [OrderWristCue(id: "ord.qatya15.\(f.key).\(e)", at: at, kind: .reminder)]
        }
        return []
    }

    /// `play`: the cue to tap now, if it is due and still fresh. `consume`: every due cue, so none is played late.
    static func resume(_ cues: [OrderWristCue], at now: Date, taken: Set<String>) -> (play: OrderWristCue?, consume: [OrderWristCue]) {
        let due = cues.filter { $0.at <= now && !taken.contains($0.id) }
        let current = due.last.flatMap { c -> OrderWristCue? in
            let late = now.timeIntervalSince(c.at)
            return late <= (c.kind == .call ? arrivalFreshFor : staleAfter) ? c : nil
        }
        return (current, due)
    }

    static func nextWake(_ cues: [OrderWristCue], after now: Date, taken: Set<String>) -> Date? {
        cues.filter { $0.at > now && !taken.contains($0.id) }.map(\.at).min()
    }
}
