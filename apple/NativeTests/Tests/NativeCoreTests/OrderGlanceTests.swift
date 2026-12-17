import SwiftUI
import XCTest
import ImageIO
import UniformTypeIdentifiers
@testable import OrderLogic

final class OrderGlanceTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func item(_ stage: String, _ headline: String, active: Bool = true, id: String = "a", done: Int = 3, total: Int = 5) -> OrderGlanceItem {
        OrderGlanceItem(id: id, ref: "ORD-1042", headline: headline, kind: active ? "paid" : stage, active: active, stage: stage, next: active ? "تم التوصيل" : nil, done: done, total: total)
    }
    private func orders(_ json: String) -> [OOrder] { try! JSONDecoder().decode([OOrder].self, from: Data(json.utf8)) }

    /// The server's JSON (src/lib/orderWidget.ts) decodes into the widget's reading.
    func testServerShape() throws {
        let json = #"{"english":false,"active":1,"orders":[{"id":"ord1","ref":"ORD-ORD1","headline":"في الطريق","kind":"paid","active":true,"done":3,"total":5,"stage":"onTheWay","step":"في الطريق","next":"تم التوصيل","appointmentAt":1800000000}]}"#
        let g = try JSONDecoder().decode(OrderGlance.self, from: Data(json.utf8))
        XCTAssertEqual(g.focus?.stage, "onTheWay"); XCTAssertEqual(g.focus?.appointmentAt, 1_800_000_000)
    }
    func testBuildPutsTheLiveOrderFirstAndCarriesNothingPrivate() throws {
        let list = orders(#"[{"id":"d","ref":"ORD-2","createdAt":"2027-01-15T09:00:00Z","status":{"text":"تم التوصيل","kind":"delivered"},"items":[{"name":"مجبوس"}],"total":12.75},{"id":"l","ref":"ORD-1","createdAt":"2027-01-15T07:00:00Z","status":{"text":"تم الدفع بنجاح","kind":"paid"}}]"#)
        let g = try XCTUnwrap(OrderGlance.make(from: list, english: false))
        XCTAssertEqual(g.orders.map(\.id), ["l", "d"]); XCTAssertEqual(g.active, 1)
        let text = String(data: try JSONEncoder().encode(g), encoding: .utf8)!
        XCTAssertFalse(text.contains("مجبوس")); XCTAssertFalse(text.contains("12.75"))
        XCTAssertNil(OrderGlance.make(from: [], english: false))
    }
    func testAnActiveOrderAgesAndAFinishedOneDoesNot() {
        let live = OrderGlance(english: false, active: 1, orders: [item("preparing", "قيد التجهيز")])
        let done = OrderGlance(english: false, active: 0, orders: [item("delivered", "تم التوصيل", active: false)])
        XCTAssertEqual(live.age(checkedAt: now, now: now.addingTimeInterval(46 * 60)), .old)
        XCTAssertEqual(live.age(checkedAt: now, now: now.addingTimeInterval(3 * 3600)), .expired)
        XCTAssertEqual(done.age(checkedAt: now, now: now.addingTimeInterval(30 * 86_400)), .fresh)
    }
    func testClockWordsInKuwait() {
        var o = item("paid", "تم الدفع"); o.appointmentAt = 1_800_000_000 + 3600   // 12:00 in Kuwait
        XCTAssertEqual(OrderGlance.support(o, english: false, now: now), "اليوم الساعة 12:00 م")
        XCTAssertEqual(OrderGlance.support(o, english: true, now: now.addingTimeInterval(-86_400)), "Tomorrow at 12:00 PM")
        XCTAssertEqual(OrderGlance.support(o, english: true, now: now.addingTimeInterval(4 * 3600)), "Next: تم التوصيل")
        let moments = OrderGlance(english: false, active: 1, orders: [o]).moments(now: now)
        XCTAssertEqual(moments.first, Date(timeIntervalSince1970: 1_800_000_000 + 46_800))   // Kuwait midnight
    }
    func testTheOlderSavedReadingStillShows() {
        let b = OrderBriefing(updatedAt: now, headline: "قيد التحضير", ref: "1042", detail: "مجبوس", kind: "waiting", active: 1, activeLabel: "", destination: "track", english: false, orderID: "x")
        XCTAssertEqual(OrderGlance(briefing: b)?.focus?.headline, "قيد التحضير"); XCTAssertNil(OrderGlance(briefing: nil))
    }

    /// PNGs only when GLANCE_GALLERY_DIR names a folder; never committed.
    @MainActor func testGallery() throws {
        guard let dir = ProcessInfo.processInfo.environment["GLANCE_GALLERY_DIR"] else { throw XCTSkip("GLANCE_GALLERY_DIR") }
        let now = self.now
        func glance(_ en: Bool, _ first: OrderGlanceItem, active: Int = 1) -> OrderGlance {
            OrderGlance(english: en, active: active, orders: [first, item("delivered", en ? "Delivered" : "تم التوصيل", active: false, id: "b"), item("cancelled", en ? "Cancelled" : "ملغي", active: false, id: "c")])
        }
        for en in [false, true] {
            var prep = item("preparing", en ? "Being prepared" : "قيد التجهيز"); prep.next = en ? "Delivered" : "تم التوصيل"
            var long = item("qatya", en ? "Payment did not go through, try once more" : "قيد تجميع القطية وبانتظار باقي الربع", done: 1, total: 7); long.kind = "qatya"; long.sharesPaid = 12; long.sharesTotal = 24; long.ref = "ORD-99999999"
            let states: [(String, OrderGlanceState)] = [
                ("1-normal", .reading(glance(en, prep), age: .fresh, checkedAt: now)), ("2-crowded", .reading(glance(en, long, active: 12), age: .fresh, checkedAt: now)),
                ("3-done", .reading(glance(en, item("delivered", en ? "Delivered" : "تم التوصيل", active: false), active: 0), age: .fresh, checkedAt: now)),
                ("4-old", .reading(glance(en, prep), age: .old, checkedAt: now)), ("5-expired", .reading(glance(en, prep), age: .expired, checkedAt: now)), ("6-empty", .empty),
            ]
            func tile<V: View>(_ v: V, _ w: CGFloat, _ h: CGFloat, plain: Bool) -> some View {
                v.padding(16).frame(width: w, height: h).background { if plain { Color(white: 0.25) } else { OrderDaylight(date: now) } }.clipShape(RoundedRectangle(cornerRadius: 24))
            }
            let sheet = VStack(alignment: .leading, spacing: 16) {
                ForEach(states, id: \.0) { name, state in
                    HStack(alignment: .top, spacing: 16) {
                        tile(OrderStatusFace(state: state, now: now), 158, 158, plain: false)
                        tile(OrderStatusFace(state: state, now: now, plain: true), 158, 158, plain: true)
                        tile(OrderStatusFace(state: state, now: now, wide: true), 338, 158, plain: false)
                        tile(OrderRecentFace(state: state, now: now, size: .small), 158, 158, plain: false)
                        tile(OrderRecentFace(state: state, now: now, size: .medium), 338, 158, plain: false)
                        tile(OrderRecentFace(state: state, now: now, size: .large), 338, 354, plain: false)
                        tile(OrderCarFace(state: state, now: now), 158, 158, plain: false)
                    }
                }
            }.padding(20).background(Color(white: 0.9)).environment(\.locale, Locale(identifier: en ? "en" : "ar"))
            let r = ImageRenderer(content: sheet); r.scale = 1
            let image = try XCTUnwrap(r.cgImage)
            let url = URL(fileURLWithPath: dir).appendingPathComponent("order-\(en ? "en" : "ar").png")
            let d = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)); CGImageDestinationAddImage(d, image, nil); CGImageDestinationFinalize(d)
        }
    }
}
