import XCTest
@testable import WatchLogic

/// The wrist's reading for التراث (level ج): what crosses, what the face says, when the Smart Stack wants it, when it taps,
/// and the notification buttons' table. These run the very files the watch app, its widgets and the iPhone compile.
final class OrderWristTests: XCTestCase {
    private let zone = TimeZone(identifier: "Asia/Kuwait")!
    private let now = Date(timeIntervalSince1970: 1_765_600_000) // a fixed moment

    private func reading(_ f: OrderWristFacts?, readAt: Date? = nil) -> WatchSnapshot {
        OrderWristBuilder.snapshot(facts: f, readAt: readAt ?? now, now: now, zone: zone)
    }

    // MARK: What crosses

    func testTheFactsCrossAsShortCodesAndComeBackTheSame() throws {
        let f = OrderWristFacts(stage: "qatya", moment: "qatya", stepsDone: 1, stepsTotal: 4, others: 2, sharesPaid: 3, sharesTotal: 5,
                                endsAt: 1_765_602_400, myShare: "unpaid", lottery: nil, key: OrderWristFacts.token(for: "ORD-1"))
        let term = try XCTUnwrap(f.term)
        XCTAssertTrue(term.hasPrefix("o1;s=q;m=q;"))
        XCTAssertEqual(OrderWristFacts(term: term), f)
        // Through the kit's wire format too.
        let s = reading(f)
        let back = try JSONDecoder().decode(WatchSnapshot.self, from: try JSONEncoder().encode(s))
        XCTAssertEqual(OrderWrist.facts(of: back), f)
    }

    func testTheLongestTermFitsTheKitsSixtyCharacters() throws {
        let f = OrderWristFacts(stage: "qatya", moment: "qatya", stepsDone: 20, stepsTotal: 20, others: 9, sharesPaid: 99, sharesTotal: 99,
                                endsAt: 3_999_999_999, myShare: "unpaid", lottery: "waiting", key: "0123abcd")
        let term = try XCTUnwrap(f.term)
        XCTAssertLessThanOrEqual(term.count, 60)
        XCTAssertEqual(OrderWristFacts(term: reading(f).term), f, "the kit's clip never cuts it")
    }

    func testValuesAreClampedAndUnknownWordsDropped() throws {
        let f = OrderWristFacts(stage: "onTheWay", moment: "something", stepsDone: 50, stepsTotal: 40, others: 30, sharesPaid: 9, sharesTotal: 4,
                                myShare: "maybe", lottery: "lost", key: "not-hex")
        let back = try XCTUnwrap(OrderWristFacts(term: try XCTUnwrap(f.term)))
        XCTAssertEqual(back.moment, "track")
        XCTAssertEqual(back.stepsTotal, 20)
        XCTAssertEqual(back.stepsDone, 20)
        XCTAssertEqual(back.others, 9)
        XCTAssertEqual(back.sharesPaid, 4, "never more in than there are")
        XCTAssertNil(back.myShare)
        XCTAssertNil(back.lottery)
        XCTAssertEqual(back.key, "")
    }

    func testCancelledFailedAndUnknownStagesAreNotFollowed() {
        for s in ["cancelled", "failed", "payment", "", "قيد التجهيز"] { XCTAssertNil(OrderWristFacts(stage: s).term, s) }
        XCTAssertNil(OrderWristFacts(term: "o1;s=z"))
        XCTAssertNil(OrderWristFacts(term: "w1;s=w"), "another app's term is not an order")
        XCTAssertNil(OrderWristFacts(term: "o1"), "«no order»")
    }

    func testNothingButCodesAndCountsCrosses() throws {
        let s = reading(OrderWristFacts(stage: "onTheWay", stepsDone: 3, stepsTotal: 4, key: OrderWristFacts.token(for: "ORD-1765-AAAA")))
        XCTAssertTrue(s.items.isEmpty, "no item, so no title, code or place can cross")
        XCTAssertEqual(s.total, 0)
        XCTAssertNil(s.badge)
        let wire = String(decoding: try JSONEncoder().encode(s), as: UTF8.self)
        XCTAssertFalse(wire.contains("ORD"), "the order's id never crosses, only its hash")
        XCTAssertFalse(wire.contains("1765-AAAA"))
    }

    func testTheKeyIsOpaqueStableAndPerOrder() {
        let a = OrderWristFacts.token(for: "ORD-1")
        XCTAssertEqual(a, OrderWristFacts.token(for: "ORD-1"))
        XCTAssertNotEqual(a, OrderWristFacts.token(for: "ORD-2"))
        XCTAssertNotNil(OrderWristFacts.safeKey(a))
        XCTAssertEqual(a.count, 8)
    }

    // MARK: The seven states and the face (section 11's scenarios)

    func testFirstLaunchSignOutNoOrderAndAnOldReading() {
        XCTAssertEqual(OrderWrist.face(nil, at: now), .state(.waiting), "first launch: no reading yet")
        XCTAssertEqual(OrderWrist.face(.signedOut(at: now, zone: zone), at: now), .state(.signedOut))
        XCTAssertEqual(OrderWrist.face(reading(nil), at: now), .state(.empty), "no order: the face is quiet")
        let yesterday = reading(OrderWristFacts(stage: "preparing"), readAt: now.addingTimeInterval(-26 * 3600))
        XCTAssertEqual(OrderWrist.face(yesterday, at: now), .state(.stale(yesterday.readAt)), "never shown as now")
    }

    func testTheStageIsTheFace() {
        let f = OrderWristFacts(stage: "onTheWay", stepsDone: 3, stepsTotal: 4)
        XCTAssertEqual(OrderWrist.face(reading(f), at: now), .order(f))
        // An hour later it still says the stage, and the reading knows its age («آخر تحديث»).
        let s = reading(f)
        XCTAssertFalse(OrderWrist.isFresh(s, at: now.addingTimeInterval(3600)))
        XCTAssertEqual(OrderWrist.face(s, at: now.addingTimeInterval(3600)), .order(f))
    }

    func testDeliveredLingersFifteenMinutesThenNothing() {
        let s = reading(OrderWristFacts(stage: "delivered", key: "0123abcd"))
        XCTAssertEqual(OrderWrist.face(s, at: now.addingTimeInterval(14 * 60)), .delivered)
        XCTAssertEqual(OrderWrist.face(s, at: now.addingTimeInterval(16 * 60)), .state(.empty))
    }

    func testAShareCollectionCountsDownThenSaysSoThenIsThePlainOrder() {
        let end = now.addingTimeInterval(40 * 60)
        let f = OrderWristFacts(stage: "qatya", moment: "qatya", sharesPaid: 3, sharesTotal: 5, endsAt: Int(end.timeIntervalSince1970), myShare: "unpaid")
        let s = reading(f)
        XCTAssertEqual(OrderWrist.face(s, at: now), .qatya(f, endsAt: end))
        XCTAssertEqual(OrderWrist.face(s, at: end.addingTimeInterval(5 * 60)), .qatya(f, endsAt: end), "«انتهى وقت القطّية», never 0:00")
        XCTAssertEqual(OrderWrist.face(s, at: end.addingTimeInterval(11 * 60)), .order(f))
    }

    // MARK: Smart Stack

    func testRelevanceRisesForTheShareCollectionAndTheRoadOnly() {
        let end = now.addingTimeInterval(40 * 60)
        let q = reading(OrderWristFacts(stage: "qatya", moment: "qatya", sharesPaid: 1, sharesTotal: 4, endsAt: Int(end.timeIntervalSince1970)))
        XCTAssertEqual(OrderWrist.relevance(q, at: now), 0.8)
        XCTAssertEqual(OrderWrist.relevance(q, at: end.addingTimeInterval(-10 * 60)), 1, "the last quarter of an hour")
        XCTAssertEqual(OrderWrist.relevance(reading(OrderWristFacts(stage: "onTheWay")), at: now), 0.9)
        XCTAssertLessThan(OrderWrist.relevance(reading(OrderWristFacts(stage: "pending")), at: now), 0.5)
        XCTAssertEqual(OrderWrist.relevance(reading(nil), at: now), 0, "no order: never on top without a reason")
        XCTAssertEqual(OrderWrist.relevance(nil, at: now), 0)
        XCTAssertTrue(OrderWrist.relevantSpans(reading(nil), from: now).isEmpty)
        let span = OrderWrist.relevantSpans(q, from: now)
        XCTAssertEqual(span.count, 1)
        XCTAssertEqual(span.first?.end, end.addingTimeInterval(OrderWrist.qatyaAfter))
    }

    func testTheTimelineHasTheMomentsTheMeaningChanges() {
        let end = now.addingTimeInterval(40 * 60)
        let q = reading(OrderWristFacts(stage: "qatya", moment: "qatya", endsAt: Int(end.timeIntervalSince1970)))
        let dates = OrderWrist.timelineDates(q, from: now)
        XCTAssertEqual(dates.first, now)
        for d in [end.addingTimeInterval(-15 * 60), end, end.addingTimeInterval(10 * 60)] { XCTAssertTrue(dates.contains(d)) }
        XCTAssertEqual(dates, dates.sorted())
    }

    // MARK: The two taps

    func testArrivalCallsOnceAndOnlyWhenFresh() {
        let s = reading(OrderWristFacts(stage: "delivered", key: "0123abcd"))
        let cues = OrderWristCues.cues(s)
        XCTAssertEqual(cues.map(\.kind), [.call])
        let r = OrderWristCues.resume(cues, at: now.addingTimeInterval(30), taken: [])
        XCTAssertEqual(r.play?.id, "ord.arrived.0123abcd")
        XCTAssertNil(OrderWristCues.resume(cues, at: now.addingTimeInterval(30), taken: Set(r.consume.map(\.id))).play, "once")
        let late = OrderWristCues.resume(cues, at: now.addingTimeInterval(10 * 60), taken: [])
        XCTAssertNil(late.play, "learned late: shown, never tapped")
        XCTAssertEqual(late.consume.count, 1)
    }

    func testTheShareReminderIsTheLastQuarterAndOnlyWhileMyShareIsNotIn() {
        let end = now.addingTimeInterval(40 * 60)
        let unpaid = reading(OrderWristFacts(stage: "qatya", moment: "qatya", endsAt: Int(end.timeIntervalSince1970), myShare: "unpaid", key: "0123abcd"))
        let cues = OrderWristCues.cues(unpaid)
        XCTAssertEqual(cues.map(\.kind), [.reminder])
        XCTAssertEqual(cues.first?.at, end.addingTimeInterval(-15 * 60))
        XCTAssertEqual(OrderWristCues.nextWake(cues, after: now, taken: []), end.addingTimeInterval(-15 * 60))
        XCTAssertNotNil(OrderWristCues.resume(cues, at: end.addingTimeInterval(-15 * 60 + 10), taken: []).play)
        XCTAssertNil(OrderWristCues.resume(cues, at: end.addingTimeInterval(-15 * 60 + 60), taken: []).play, "a minute late: consumed")
        let paid = reading(OrderWristFacts(stage: "qatya", moment: "qatya", endsAt: Int(end.timeIntervalSince1970), myShare: "paid", key: "0123abcd"))
        XCTAssertTrue(OrderWristCues.cues(paid).isEmpty)
    }

    func testNothingElseTaps() {
        for stage in ["pending", "paid", "preparing", "onTheWay"] {
            XCTAssertTrue(OrderWristCues.cues(reading(OrderWristFacts(stage: stage, key: "0123abcd"))).isEmpty, stage)
        }
        XCTAssertTrue(OrderWristCues.cues(reading(OrderWristFacts(stage: "delivered"))).isEmpty, "no key: no tap (the gallery's picture)")
        XCTAssertTrue(OrderWristCues.cues(nil).isEmpty)
    }

    // MARK: Words

    func testTheWristSaysItsOwnFixedWords() {
        let ar = OrderWristText(arabic: true), en = OrderWristText(arabic: false)
        XCTAssertEqual(ar.stage("preparing"), "يُجهَّز")
        XCTAssertEqual(ar.stage("onTheWay"), "في الطريق")
        XCTAssertEqual(en.stage("onTheWay"), "On the way")
        XCTAssertEqual(ar.paid(3, of: 5), "دفع 3 من 5")
        XCTAssertEqual(en.paid(3, of: 5), "3 of 5 paid")
        XCTAssertEqual(ar.stage("كلمة الصفحة"), "طلبك", "a word the wrist does not know is never shown")
        let q = OrderWristFacts(stage: "qatya", moment: "qatya", sharesPaid: 3, sharesTotal: 5, endsAt: Int(now.addingTimeInterval(40 * 60).timeIntervalSince1970))
        let said = ar.whereIsMyOrder(.qatya(q, endsAt: now.addingTimeInterval(40 * 60)), now: now)
        XCTAssertTrue(said.contains("دفع 3 من 5"))
        XCTAssertFalse(said.contains(where: { ("٠"..."٩").contains($0) }), "Latin digits")
    }

    // MARK: The notification's buttons

    func testEveryButtonOnlyOpensAScreen() {
        XCTAssertEqual(OrderAlerts.buttons(OrderAlerts.track).map(\.arabic), ["تتبّع"])
        XCTAssertEqual(OrderAlerts.buttons(OrderAlerts.done).map(\.arabic), ["تتبّع", "اطلب مرة أخرى"])
        XCTAssertEqual(OrderAlerts.buttons(OrderAlerts.join).map(\.arabic), ["راجع الطلب"])
        XCTAssertEqual(OrderAlerts.buttons(OrderAlerts.alert).map(\.id), ["open", "destination"], "unchanged for older pushes")
        XCTAssertEqual(OrderAlerts.route(category: OrderAlerts.done, action: "reorder"), .reorder)
        XCTAssertEqual(OrderAlerts.route(category: OrderAlerts.join, action: nil), .diwaniya)
        XCTAssertEqual(OrderAlerts.route(category: OrderAlerts.track, action: "track"), .track)
        XCTAssertNil(OrderAlerts.route(category: OrderAlerts.alert, action: nil), "a plain tap stays the app's own")
        for r in [OrderAlerts.Route.track, .reorder, .diwaniya, .open] {
            let name = OrderAlerts.handoff(r)
            XCTAssertEqual(WatchHandoff.route(name), name)
            XCTAssertTrue(OrderAlerts.handoffRoutes.contains(name))
        }
    }
}
