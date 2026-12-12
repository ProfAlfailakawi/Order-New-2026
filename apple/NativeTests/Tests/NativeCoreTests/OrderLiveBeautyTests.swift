import SwiftUI
import XCTest
@testable import OrderLogic

/// Phase 10 (Order): the one celebration is «تم التوصيل» on the delivered card, once, never for old news, never on a payment or
/// share-collection card; the kill flags; and the finished card no longer holds «تتبّع».
final class OrderLiveBeautyTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let identity = OrderLiveIdentity(ref: "1042", orderId: "ORDER-ID-1042")

    private func state(kind: String = "delivered", stage: String? = "delivered", finalAt: Int? = 1_800_000_000 - 5, mutate: (inout OrderLiveState) -> Void = { _ in }) -> OrderLiveState {
        var s = OrderLiveState(headline: "تم التوصيل", kind: kind, stepLabel: "", done: 4, total: 4, others: 0, english: false, stage: stage)
        s.finalAt = finalAt
        mutate(&s)
        return s
    }
    private func store(_ name: String = UUID().uuidString) -> LiveCalmStore {
        let d = UserDefaults(suiteName: name)!
        d.removePersistentDomain(forName: name)
        return LiveCalmStore(prefix: "t", defaults: d)
    }

    func testOnlyTheDeliveredCardAsksToCelebrate() throws {
        let req = try XCTUnwrap(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false))
        XCTAssertEqual(req.ending, .delivered)
        XCTAssertEqual(req.ending.word(english: false), "تم التوصيل")
        XCTAssertEqual(req.eventKey, "order.delivered.ORDER-ID-1042")
        XCTAssertEqual(req.slot, "lock")
        XCTAssertEqual(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false, slot: "expanded")?.slot, "expanded")
        // Every other card stays still: the road, the payment stages, the share collection, the draw, the appointment, a cancel, a failure.
        XCTAssertNil(OrderLiveBeauty.celebration(for: state(kind: "paid", stage: "onTheWay", finalAt: nil), identity: identity, stale: false))
        for (kind, stage) in [("waiting", "payment"), ("paid", "paid"), ("paid", "preparing"), ("qatya", "qatya"), ("cancelled", "cancelled"), ("failed", "failed")] {
            // Even a card that carries a time (it must not) never celebrates.
            XCTAssertNil(OrderLiveBeauty.celebration(for: state(kind: kind, stage: stage), identity: identity, stale: false), kind + "/" + stage)
        }
        XCTAssertNil(OrderLiveBeauty.celebration(for: state(kind: "qatya", stage: "qatya") { $0.lottery = "ready"; $0.joined = 4 }, identity: identity, stale: false))
        XCTAssertNil(OrderLiveBeauty.celebration(for: state { $0.lottery = "ready" }, identity: identity, stale: false), "the draw's moment is never a delivery")
        // No time from the server (the app's own local end, an older server): nothing to judge freshness by, so no celebration.
        XCTAssertNil(OrderLiveBeauty.celebration(for: state(finalAt: nil), identity: identity, stale: false))
    }

    func testTheSwitchOffMeansNothing() {
        XCTAssertNil(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false, enabled: false))
        XCTAssertTrue(OrderLiveBeauty.celebrationEnabled && OrderLiveBeauty.seasonsEnabled, "shipped on; the kill flags are one-line reverts")
    }

    func testKeyFallsBackToTheRefAndIsStablePerOrder() {
        let a = OrderLiveBeauty.celebration(for: state(), identity: OrderLiveIdentity(ref: "1042", orderId: nil), stale: false)
        XCTAssertEqual(a?.eventKey, "order.delivered.1042")
        XCTAssertEqual(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false)?.eventKey,
                       OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false)?.eventKey)
        XCTAssertNil(OrderLiveBeauty.celebration(for: state(), identity: OrderLiveIdentity(ref: "", orderId: ""), stale: false))
    }

    func testOncePerDeliveryAndPerPresentationNeverOnOldNews() throws {
        let st = store()
        let lock = try XCTUnwrap(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false))
        let expanded = try XCTUnwrap(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false, slot: "expanded"))
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(lock, now: now, store: st))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(lock, now: now, store: st), "once")
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(expanded, now: now, store: st), "the island has its own slot")
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(expanded, now: now, store: st))
        // A relaunch or a late render 10 minutes after the delivery: never, and the key is not spent.
        let late = store()
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(lock, now: now.addingTimeInterval(600), store: late))
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(lock, now: now, store: late), "a refused late render does not spend the key")
        // A stale card never celebrates.
        let stale = try XCTUnwrap(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: true))
        XCTAssertEqual(LiveCelebration.verdict(stale, now: now, alreadyPlayed: false), .skip(.staleData))
        // Another order is another event.
        let other = try XCTUnwrap(OrderLiveBeauty.celebration(for: state(), identity: OrderLiveIdentity(ref: "9", orderId: "OTHER"), stale: false))
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(other, now: now, store: st))
    }

    func testReduceMotionSpendsTheKeyButNothingMoves() throws {
        let st = store()
        let req = try XCTUnwrap(OrderLiveBeauty.celebration(for: state(), identity: identity, stale: false))
        var attempt = LiveCelebrationAttempt()
        XCTAssertFalse(attempt.attempt(req, reduceMotion: true, luminanceReduced: false, now: now, store: st))
        var again = LiveCelebrationAttempt()
        XCTAssertFalse(again.attempt(req, reduceMotion: false, luminanceReduced: false, now: now, store: st), "turning it off later cannot replay")
        var fresh = LiveCelebrationAttempt()
        let st2 = store()
        XCTAssertTrue(fresh.attempt(req, reduceMotion: false, luminanceReduced: false, now: now, store: st2))
    }

    func testFinalAtDecodesAndOlderJSONStillDecodes() throws {
        let withTime = #"{"headline":"تم التوصيل","kind":"delivered","stepLabel":"","done":4,"total":4,"others":0,"english":false,"stage":"delivered","finalAt":1799999995}"#
        XCTAssertEqual(try JSONDecoder().decode(OrderLiveState.self, from: Data(withTime.utf8)).finalAt, 1_799_999_995)
        let old = #"{"headline":"تم التوصيل","kind":"delivered","stepLabel":"","done":4,"total":4,"others":0,"english":false}"#
        XCTAssertNil(try JSONDecoder().decode(OrderLiveState.self, from: Data(old.utf8)).finalAt)
        // No other state ever carries a time from the server's own state builder (the contract fixtures have no finalAt).
        let encoded = String(data: try JSONEncoder().encode(state(kind: "paid", stage: "onTheWay", finalAt: nil)), encoding: .utf8) ?? ""
        XCTAssertFalse(encoded.contains("finalAt"))
    }

    func testTheFinishedCardHoldsNoTrackButton() {
        XCTAssertEqual(OrderActionRow<EmptyView>.actions(for: state()), [.hide])
        XCTAssertEqual(OrderActionRow<EmptyView>.actions(for: state(kind: "cancelled", stage: "cancelled", finalAt: nil)), [.hide])
        XCTAssertEqual(OrderActionRow<EmptyView>.actions(for: state(kind: "paid", stage: "onTheWay", finalAt: nil)), [.track, .hide])
        XCTAssertEqual(OrderActionRow<EmptyView>.actions(for: state(kind: "paid", stage: "onTheWay", finalAt: nil) { $0.contact = "1" }), [.track, .call, .hide])
    }
}
