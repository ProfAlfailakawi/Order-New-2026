import XCTest
@testable import OrderLogic

/// Phase 7 (Order): the calm charter's choice between an order's moments, and the mandatory scenarios of section 10.
final class OrderLiveMomentsTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func at(_ s: Double) -> Int { Int(now.timeIntervalSince1970 + s) }

    private func orders(_ json: [String]) throws -> [OOrder] {
        try JSONDecoder().decode(OTrackPayload.self, from: Data(("{\"orders\":[" + json.joined(separator: ",") + "]}").utf8)).orders
    }
    private func orders(_ json: String) throws -> [OOrder] { try orders([json]) }
    private func order(_ id: String, kind: String = "paid", text: String = "تم الدفع بنجاح", created: String = "2026-12-02T10:00:00Z",
                       steps: String? = nil, live: String? = nil) -> String {
        let stepsJSON = steps.map { ",\"steps\":\($0)" } ?? ""
        return "{\"id\":\"\(id)\",\"ref\":\"ORD-\(id)\",\"createdAt\":\"\(created)\",\"status\":{\"text\":\"\(text)\",\"kind\":\"\(kind)\"\(stepsJSON)}" + (live.map { ",\"live\":\($0)" } ?? "") + "}"
    }
    private let road = "[{\"key\":\"c\",\"label\":\"تم إنشاء الطلب\",\"state\":\"done\"},{\"key\":\"p\",\"label\":\"الدفع\",\"state\":\"done\"},{\"key\":\"k\",\"label\":\"التجهيز\",\"state\":\"current\"},{\"key\":\"d\",\"label\":\"التوصيل\",\"state\":\"pending\"}]"

    func testStaleReadingDoesNotPresentAnUnconfirmedDeliveryOrCountdown() throws {
        let list = try orders(order("A", kind: "qatya", text: "قيد تجميع القطية", live: "{\"endsAt\":\(at(600))}"))
        let state = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now)).state
        let summary = OrderLiveFace.summary(for: state, now: now, stale: true)
        XCTAssertTrue(summary.isOld)
        XCTAssertEqual(summary.hero, "افتح للتحديث")
        XCTAssertNil(summary.progress.resolvedFraction)
        XCTAssertEqual(summary.compactValue, "")
    }

    // MARK: priority

    func testQatyaEndsSoonestBeatsTheDrawResultBeatsTheRoad() throws {
        let list = try orders([
            order("A", steps: road),
            order("B", kind: "qatya", text: "قيد تجميع القطية", created: "2026-12-01T10:00:00Z", live: "{\"endsAt\":\(at(1800))}"),
            order("C", kind: "qatya", text: "القرعة", created: "2026-12-01T09:00:00Z", live: "{\"lottery\":\"ready\",\"joined\":4}")])
        let choice = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now))
        XCTAssertEqual(choice.id, "B")
        XCTAssertEqual(choice.state.moment, .qatya)
        XCTAssertEqual(choice.state.others, 2)
        XCTAssertEqual(choice.pick.chip(english: false), "و2 غيرها")
        // Without the share collection the draw's result is next, then the road.
        let two = try XCTUnwrap(OrderLiveMoments.choose([list[0], list[2]], english: true, now: now))
        XCTAssertEqual(two.id, "C"); XCTAssertEqual(two.pick.chip(english: true), "+1 more")
    }

    func testTwoShareCollectionsTheOneEndingFirstWins() throws {
        let list = try orders([
            order("A", kind: "qatya", text: "قيد تجميع القطية", created: "2026-12-02T10:00:00Z", live: "{\"endsAt\":\(at(3000))}"),
            order("B", kind: "qatya", text: "قيد تجميع القطية", created: "2026-12-01T10:00:00Z", live: "{\"endsAt\":\(at(600))}")])
        XCTAssertEqual(OrderLiveMoments.choose(list, english: false, now: now)?.id, "B")
        XCTAssertEqual(OrderLiveMoments.choose(list.reversed(), english: false, now: now)?.id, "B", "the same answer in any input order")
    }

    func testAppointmentBeatsPlainTrackButNotOnTheRoad() throws {
        let list = try orders([
            order("A", steps: road),
            order("B", steps: road, live: "{\"appointmentAt\":\(at(5400))}")])
        let choice = try XCTUnwrap(OrderLiveMoments.choose(list, english: true, now: now))
        XCTAssertEqual(choice.id, "B"); XCTAssertEqual(choice.state.moment, .appointment); XCTAssertEqual(choice.state.appointmentDay, "today")
        let onTheWay = try orders([order("A", kind: "waiting", text: "في الطريق",
                                         steps: "[{\"key\":\"p\",\"label\":\"الدفع\",\"state\":\"done\"},{\"key\":\"on-the-way\",\"label\":\"في الطريق\",\"state\":\"current\"}]",
                                         live: "{\"appointmentAt\":\(at(5400))}")])
        XCTAssertEqual(try XCTUnwrap(OrderLiveMoments.choose(onTheWay, english: true, now: now)).state.moment, .track)
    }

    // MARK: the mandatory scenarios (charter section 10)

    /// Two moments at once: one card, the other is a number, and the card changes when the better one ends.
    func testTwoSimultaneousMomentsGiveOneCardAndANumber() throws {
        let share = order("B", kind: "qatya", text: "قيد تجميع القطية", live: "{\"endsAt\":\(at(900))}")
        let list = try orders([order("A", steps: road), share])
        let first = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now))
        XCTAssertEqual(first.id, "B"); XCTAssertEqual(first.state.others, 1)
        let plan = LiveReconcile.plan([], desired: first.id)
        XCTAssertEqual(plan.keep, nil); XCTAssertTrue(plan.end.isEmpty)
        // The share collection is paid for and gone: the road is the card now, with nothing else beside it.
        let later = try XCTUnwrap(OrderLiveMoments.choose([list[0]], english: false, now: now))
        XCTAssertEqual(later.id, "A"); XCTAssertEqual(later.state.others, 0)
    }

    /// Offline: no change in the orders, so the same card; the last known state stays as it was and is flagged old by its stale date.
    func testOfflineKeepsTheLastCardAndItGoesOldNeverFresh() throws {
        let list = try orders([order("B", kind: "qatya", text: "قيد تجميع القطية", live: "{\"endsAt\":\(at(1200))}")])
        let state = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now)).state
        let stale = OrderLiveBuild.staleDate(for: state, now: now)
        XCTAssertLessThanOrEqual(stale, now.addingTimeInterval(45 * 60))
        // An hour offline, past the share time: the stale card is drawn as old, in words, without a clock.
        let later = now.addingTimeInterval(3600)
        XCTAssertTrue(later > stale)
        let summary = OrderLiveFace.summary(for: state, now: later, stale: true)
        XCTAssertTrue(summary.isOld)
        XCTAssertNil(OrderLiveFace.timer(for: state, now: later))
        XCTAssertNil(OrderLiveFace.summary(for: state, now: later, stale: false).hero.range(of: "(^|[^0-9])0:00", options: .regularExpression))
    }

    /// Relaunch: choosing again from the same orders and the same memory gives the same card (nothing lives in memory only).
    func testRelaunchGivesTheSameCardFromTheSameMemory() throws {
        let suite = "order.live.test.relaunch"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite)); defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let list = try orders([order("A", steps: road), order("B", kind: "qatya", text: "قيد تجميع القطية", live: "{\"endsAt\":\(at(900))}")])
        OrderLiveCalm(defaults: defaults).hideCard(moment: .qatya, orderId: "B", now: now)
        let before = OrderLiveCalm(defaults: defaults)
        let afterRelaunch = OrderLiveCalm(defaults: defaults)   // a new process reads the same defaults
        XCTAssertEqual(OrderLiveMoments.choose(list, english: false, now: now, hide: before.hide)?.id, "A")
        XCTAssertEqual(OrderLiveMoments.choose(list, english: false, now: now, hide: afterRelaunch.hide)?.id, "A")
    }

    /// A card left for two hours never shows 0:00: past the time it says so in words, and the system timer is not on screen.
    func testTwoHoursStaticNeverShowsZeroZeroZero() throws {
        let list = try orders([order("B", kind: "qatya", text: "قيد تجميع القطية", live: "{\"endsAt\":\(at(60))}")])
        let state = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now)).state
        for minutes in [0.0, 1, 2, 5, 30, 119, 121] {
            let t = now.addingTimeInterval(minutes * 60 + 60)
            let summary = OrderLiveFace.summary(for: state, now: t, stale: minutes > 0)
            let words = [summary.hero, summary.title ?? "", summary.footnote ?? "", summary.compactValue].joined(separator: " ")
            XCTAssertNil(words.range(of: "(^|[^0-9])0:00", options: .regularExpression), "after \(minutes) min: \(words)")
            if minutes >= 0 { XCTAssertNil(OrderLiveFace.timer(for: state, now: t), "no running timer once the time passed") }
        }
        // And the system is told to mark the card old a few seconds after the time, not 45 minutes later.
        XCTAssertEqual(OrderLiveBuild.staleDate(for: state, now: now).timeIntervalSince1970, Double(at(60) + 10))
    }

    /// «شاشة القفل» off: nothing is chosen for any order, it stays off after a relaunch and another person's sign-in, and on restores it.
    func testMainSwitchOffShowsNothingAndPersists() throws {
        let suite = "order.live.test.off"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite)); defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let list = try orders([order("A", steps: road)])
        let calm = OrderLiveCalm(defaults: defaults)
        XCTAssertTrue(calm.isOn, "on until the person says otherwise")
        calm.isOn = false
        calm.forget()
        let relaunched = OrderLiveCalm(defaults: defaults)
        XCTAssertFalse(relaunched.isOn)
        XCTAssertNil(OrderLiveMoments.choose(list, english: false, now: now, settings: relaunched.settings))
        relaunched.isOn = true
        XCTAssertEqual(OrderLiveMoments.choose(list, english: false, now: now, settings: relaunched.settings)?.id, "A")
    }

    /// Hide, then a new event: hiding the share countdown does not hide the delivery that follows it.
    func testHideThenANewEventShowsAgain() throws {
        let suite = "order.live.test.hide"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite)); defaults.removePersistentDomain(forName: suite)
        defer { defaults.removePersistentDomain(forName: suite) }
        let calm = OrderLiveCalm(defaults: defaults)
        let share = try orders([order("B", kind: "qatya", text: "قيد تجميع القطية", live: "{\"endsAt\":\(at(900))}")])
        XCTAssertEqual(calm.hideCard(moment: .qatya, orderId: "B", now: now), .hidden)
        XCTAssertNil(OrderLiveMoments.choose(share, english: false, now: now, hide: calm.hide), "the same event stays hidden")
        // The order is paid and now travels: a new event of the same order.
        let paid = try orders([order("B", steps: road)])
        XCTAssertEqual(OrderLiveMoments.choose(paid, english: false, now: now, hide: calm.hide)?.id, "B")
        XCTAssertEqual(calm.hideCard(moment: .qatya, orderId: "B", now: now), .alreadyHidden)
        XCTAssertEqual(calm.metrics.kinds["order.qatya"]?.hidden, 1, "a repeated hide counts once")
        // And someone else on this phone starts clean.
        calm.forget()
        XCTAssertEqual(OrderLiveMoments.choose(share, english: false, now: now, hide: calm.hide)?.id, "B")
    }

    // MARK: no regression for a device that already has the Phase 1 card

    func testALegacyHiddenOrderStaysHiddenAndOthersShow() throws {
        let list = try orders([order("A", steps: road), order("B", created: "2026-12-03T10:00:00Z", steps: road)])
        let legacy: String? = "B"   // what `order.live.hiddenRef` held before this version
        let choice = OrderLiveMoments.choose(list, english: false, now: now, allowing: { !LiveHide.isHidden(key: $0.id, stored: legacy) })
        XCTAssertEqual(choice?.id, "A")
        XCTAssertNil(OrderLiveMoments.choose([list[1]], english: false, now: now, allowing: { !LiveHide.isHidden(key: $0.id, stored: legacy) }))
    }

    func testAPhaseOneOrderWithoutTheNewFieldsLooksAsItDid() throws {
        let list = try orders([order("B", steps: road)])
        let choice = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now))
        XCTAssertEqual(choice.state.moment, .track)
        XCTAssertEqual(choice.state.headline, "تم الدفع بنجاح")
        XCTAssertEqual(choice.state, OrderLiveBuild.state(for: list[0], others: 0, english: false, now: now))
        XCTAssertNil(choice.state.endsAt); XCTAssertNil(choice.state.zone); XCTAssertNil(choice.state.lottery)
        // A Phase 1 state on the wire (no new key) still decodes.
        let json = #"{"headline":"x","kind":"paid","stepLabel":"","done":1,"total":4,"others":0,"english":false}"#
        XCTAssertNoThrow(try JSONDecoder().decode(OrderLiveState.self, from: Data(json.utf8)))
    }

    func testNothingIsChosenWhenEverythingIsOverOrOff() throws {
        let list = try orders([order("A", kind: "delivered", text: "تم التوصيل")])
        XCTAssertNil(OrderLiveMoments.choose(list, english: false, now: now))
        let active = try orders([order("B", steps: road)])
        var off = LiveCalmSettings(); off.disabledCards = ["order.track"]
        XCTAssertNil(OrderLiveMoments.choose(active, english: false, now: now, settings: off))
        XCTAssertNil(OrderLiveMoments.choose([], english: false, now: now))
    }

    // MARK: the zone and the clock

    func testQatyaZoneAndAppointmentDayMirrorTheServer() {
        let end = at(900)
        XCTAssertNil(OrderLiveClock.qatyaZone(endsAt: end, now: now.addingTimeInterval(-1)))
        XCTAssertEqual(OrderLiveClock.qatyaZone(endsAt: end, now: now), "near")
        XCTAssertEqual(OrderLiveClock.qatyaZone(endsAt: end, now: now.addingTimeInterval(899)), "near")
        XCTAssertEqual(OrderLiveClock.qatyaZone(endsAt: end, now: now.addingTimeInterval(900)), "over")
        XCTAssertNil(OrderLiveClock.qatyaZone(endsAt: nil, now: now))
        // 2027-01-15 08:00 UTC is 11:00 in Kuwait.
        XCTAssertEqual(OrderLiveClock.appointmentDay(at(3600), now: now), "today")
        XCTAssertEqual(OrderLiveClock.appointmentDay(at(86_400), now: now), "tomorrow")
        XCTAssertNil(OrderLiveClock.appointmentDay(at(3 * 86_400), now: now))
        XCTAssertEqual(OrderLiveClock.appointmentDay(at(-3600), now: now), "today", "within the two hours of grace")
        XCTAssertNil(OrderLiveClock.appointmentDay(at(-3 * 3600), now: now), "long past")
    }

    func testRelevanceAndCountdownBoundaries() throws {
        let list = try orders([order("B", kind: "qatya", text: "قيد تجميع القطية", live: "{\"endsAt\":\(at(600))}")])
        let state = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now)).state
        XCTAssertEqual(state.zone, "near"); XCTAssertEqual(state.relevance, 95)
        XCTAssertEqual(OrderLiveFace.timer(for: state, now: now), .countdown(since: Date(timeIntervalSince1970: Double(at(600)) - 5400), until: Date(timeIntervalSince1970: Double(at(600)))))
    }

    // MARK: privacy

    func testNoNameAmountOrAddressReachesTheStateOrTheFaces() throws {
        let raw = "{\"id\":\"B\",\"ref\":\"ORD-9\",\"createdAt\":\"2026-12-02T10:00:00Z\",\"name\":\"سارة\",\"total\":9.75,\"address\":{\"area\":\"السالمية\"},\"items\":[{\"name\":\"دقوس\",\"qty\":2}],\"status\":{\"text\":\"قيد تجميع القطية\",\"kind\":\"qatya\"},\"splits\":[{\"status\":\"paid\",\"name\":\"فهد\",\"amount\":3.25},{\"status\":\"pending\"}],\"live\":{\"endsAt\":\(at(900)),\"myShare\":\"unpaid\"}}"
        let list = try orders(raw)
        let state = try XCTUnwrap(OrderLiveMoments.choose(list, english: false, now: now)).state
        let json = String(decoding: try JSONEncoder().encode(state), as: UTF8.self)
        let summary = OrderLiveFace.summary(for: state, now: now, stale: false)
        let shown = [summary.hero, summary.title ?? "", summary.footnote ?? "", summary.compactValue, summary.chip ?? "", summary.spoken(english: false)].joined(separator: " | ")
        for secret in ["سارة", "السالمية", "9.75", "دقوس", "فهد", "3.25", "phone", "address", "amount", "KD", "د.ك"] {
            XCTAssertFalse(json.contains(secret), "wire: \(secret)")
            XCTAssertFalse(shown.contains(secret), "screen: \(secret)")
        }
    }
}

/// Review follow-ups: the card never claims a state that is behind it.
final class OrderLiveFollowUpTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)   // 11:00 in Kuwait
    private func state(_ extra: [String: Any], kind: String = "paid") throws -> OrderLiveState {
        var order: [String: Any] = ["id": "A", "ref": "1", "status": ["text": "قيد التجهيز", "kind": kind]]
        order["live"] = extra
        let o = try JSONDecoder().decode(OOrder.self, from: JSONSerialization.data(withJSONObject: order))
        return OrderLiveBuild.state(for: o, others: 0, english: true, now: now)
    }

    func testAppointmentNeverSaysArrivesTodayAboutAPastTime() throws {
        let at = Int(now.timeIntervalSince1970)
        let ahead = try state(["appointmentAt": at + 3600])
        XCTAssertEqual(OrderLiveFace.summary(for: ahead, now: now, stale: false).title, "Arrives today")
        // An hour after it: neutral wording. Past midnight (Kuwait) with a far appointment day: neutral again.
        let later = now.addingTimeInterval(2 * 3600)
        XCTAssertEqual(OrderLiveFace.summary(for: ahead, now: later, stale: false).title, "Delivery time")
        XCTAssertEqual(OrderLiveFace.summary(for: ahead, now: now.addingTimeInterval(86_400 * 3), stale: false).title, "Delivery time")
    }

    func testCompactAppointmentValueIsTwentyFourHour() throws {
        // 1_800_000_000 + 8.5 h = 19:30 in Kuwait
        let s = try state(["appointmentAt": 1_800_000_000 + 30_600])
        XCTAssertEqual(OrderLiveFace.summary(for: s, now: now, stale: false).compactValue, "19:30")
        XCTAssertEqual(OrderLiveFace.clock24(1_800_000_000 + 30_600 + 43_200), "07:30")
    }

    func testOverCopyIsSoftAndALongOverCardBecomesThePlainOrderCard() throws {
        let over = try state(["endsAt": Int(now.timeIntervalSince1970) - 60], kind: "qatya")
        XCTAssertEqual(OrderLiveFace.summary(for: over, now: now, stale: false).footnote, "Checking the order")
        let order = try JSONDecoder().decode(OOrder.self, from: Data("{\"id\":\"Q\",\"ref\":\"2\",\"createdAt\":\"2027-01-15T07:00:00Z\",\"status\":{\"text\":\"قيد تجميع القطية\",\"kind\":\"qatya\"},\"live\":{\"endsAt\":\(Int(now.timeIntervalSince1970) - 1200)}}".utf8))
        XCTAssertEqual(OrderLiveMoments.choose([order], english: true, now: now)?.state.moment, .track)
    }
}
