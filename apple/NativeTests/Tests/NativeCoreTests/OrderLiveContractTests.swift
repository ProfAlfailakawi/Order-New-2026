import XCTest
@testable import OrderLogic

/// order-live-contract.json is written by src/tests/order-live-delivery.test.ts from the SERVER's code. Decoding it here
/// with the app's own types means a field renamed or added on one side only fails one of the two test suites.
final class OrderLiveContractTests: XCTestCase {
    private struct Case: Decodable { var name: String; var language: String; var order: OOrder; var state: OrderLiveState }

    private func fixture() throws -> [String: Any] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("order-live-contract.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }
    private func decode<T: Decodable>(_ type: T.Type, _ object: Any) throws -> T {
        try JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: object))
    }
    /// Every key the server sent survived the decode: Swift's own encoding of the value has the same keys and values.
    private func assertNothingLost<T: Codable>(_ type: T.Type, _ object: Any, _ message: String) throws {
        let back = try JSONSerialization.jsonObject(with: JSONEncoder().encode(decode(type, object)))
        XCTAssertEqual(back as? NSDictionary, object as? NSDictionary, message)
    }

    func testEveryServerFieldIsReadAndTheAppBuildsTheSameState() throws {
        let fixture = try fixture()
        let cases = try XCTUnwrap(fixture["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 34)
        // The server built every state at this moment; so does the app (the zone and the appointment's day depend on it).
        let now = Date(timeIntervalSince1970: try XCTUnwrap(fixture["now"] as? Double))
        for raw in cases {
            let c = try decode(Case.self, raw)
            try assertNothingLost(OrderLiveState.self, try XCTUnwrap(raw["state"]), c.name)
            XCTAssertEqual(OrderLiveBuild.state(for: c.order, others: 1, english: c.language == "en", now: now), c.state, c.name)
        }
    }

    func testPushPayloadsDecodeAsActivityKitWillDecodeThem() throws {
        let aps = try XCTUnwrap(fixture()["aps"] as? [String: [String: Any]])
        for (event, payload) in aps {
            try assertNothingLost(OrderLiveState.self, try XCTUnwrap(payload["content-state"]), event)
        }
        let start = try XCTUnwrap(aps["start"])
        XCTAssertEqual(start["attributes-type"] as? String, "OrderLiveAttributes")
        let attributes = try XCTUnwrap(start["attributes"] as? [String: Any])
        // `OrderLiveAttributes` has one property, `identity`.
        XCTAssertEqual(Array(attributes.keys), ["identity"])
        try assertNothingLost(OrderLiveIdentity.self, try XCTUnwrap(attributes["identity"]), "identity")
    }
}
