import XCTest
@testable import WatchLogic

/// What must never reach التراث's wrist, scanned over every shipped file of the watch app, its widgets, the shared wrist
/// files, the shared kit and the iPhone's sender (the kit's scan is `WatchGuard`, one file shared with the kit's own tests;
/// the app's own scan is below). Comments are stripped first: they may say what is never sent.
final class OrderWatchGuardTests: XCTestCase {
    private let apple: URL = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    private var link: URL { apple.appendingPathComponent("ios/App/App/OrderWatchLink.swift") }
    private var roots: [URL] { [apple.appendingPathComponent("watch"), apple.appendingPathComponent("WatchKit/Sources"), link] }

    /// Order's own words that must not reach the wrist: an order number, an address, a phone number, a dish, a name.
    static let forbidden = #"(?i)\baddress|phone ?number|\bmobile\b|\bdish|order ?number|invoice|\.ref\b|العنوان|الجوال|رقم الهاتف|رقم الطلب|الفاتورة|اسم العميل"#

    static func violations(in code: String) -> [String] {
        var out: [String] = []
        var search = code.startIndex..<code.endIndex
        while let r = code.range(of: forbidden, options: .regularExpression, range: search) {
            out.append(String(code[r])); search = r.upperBound..<code.endIndex
        }
        return out
    }

    func testTheShippedWatchFilesAreFound() throws {
        let names = try WatchGuard.swiftFiles(under: roots).map(\.lastPathComponent)
        for expected in ["OrderWatchApp.swift", "OrderWristViews.swift", "OrderWristEngine.swift", "OrderWatchWidgets.swift", "OrderWrist.swift",
                         "OrderWristText.swift", "OrderAlerts.swift", "WatchKitSnapshot.swift", "OrderWatchLink.swift"] {
            XCTAssertTrue(names.contains(expected), "\(expected) is scanned")
        }
    }

    func testNoMoneyGradesSpeechLoudEffectsOrNetworkOnTheWrist() throws {
        XCTAssertEqual(try WatchGuard.violations(under: [apple.appendingPathComponent("watch"), apple.appendingPathComponent("WatchKit/Sources")]), [])
    }

    func testOnlyTheKitsOneFunctionTapsTheWrist() throws {
        XCTAssertEqual(try WatchGuard.deviceCallSites(under: roots), ["WatchKitHapticPlayer.swift": 1])
    }

    func testTheScannerCatchesWhatItIsFor() {
        XCTAssertFalse(Self.violations(in: "Text(order.address)").isEmpty)
        XCTAssertFalse(Self.violations(in: "let r = o.ref").isEmpty)
        XCTAssertFalse(Self.violations(in: #"Text("رقم الطلب")"#).isEmpty)
        XCTAssertTrue(Self.violations(in: WatchGuard.strippingComments("Text(text.stage(f.stage)) // never the address")).isEmpty)
    }

    func testNoOrderNumberAddressPhoneOrDishAnywhereOnTheWrist() throws {
        var found: [String] = []
        let files = try WatchGuard.swiftFiles(under: roots)
        XCTAssertGreaterThanOrEqual(files.count, 15)
        for f in files {
            let v = Self.violations(in: try WatchGuard.code(of: f))
            if !v.isEmpty { found.append("\(f.lastPathComponent): \(v)") }
        }
        XCTAssertEqual(found, [])
    }

    /// The sender reads the Live Activity's state and the order's id (hashed) and status kind: never the page's words, the
    /// order number, the dishes, the contact number, an amount or anything of the account.
    func testTheIPhoneSendsCodesNotWords() throws {
        let code = try WatchGuard.code(of: link)
        for word in ["headline", "stepLabel", ".detail", ".contact", "itemsTotal", "deliveryFee", ".name", ".phone", "cookie", "password",
                     "OrderLiveWords", "readBriefing", ".next"] {
            XCTAssertFalse(code.contains(word), "OrderWatchLink never touches \(word)")
        }
        XCTAssertFalse(code.contains("URLSession"))
    }

    /// `NativeCoreTests/WatchGuard.swift` is a copy of the kit's file: they must not drift apart.
    func testTheGuardIsTheKitsOwnFile() throws {
        let kit = try Data(contentsOf: apple.appendingPathComponent("WatchKit/Tests/WatchKitTests/WatchGuard.swift"))
        let here = try Data(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("WatchGuard.swift"))
        XCTAssertEqual(kit, here)
    }

    /// Every button the watch app and the iPhone register comes from the same table, and none of them pays, orders or changes data.
    func testBothEndsRegisterTheSameButtons() throws {
        let phone = try WatchGuard.code(of: apple.appendingPathComponent("ios/App/App/ShellNotifications.swift"))
        let watch = try WatchGuard.code(of: apple.appendingPathComponent("watch/App/OrderWatchApp.swift"))
        for side in [phone, watch] {
            XCTAssertTrue(side.contains("OrderAlerts.all.map"))
            XCTAssertTrue(side.contains("OrderAlerts.buttons(id)"))
        }
        for f in ["watch/App/OrderWatchApp.swift", "watch/App/OrderWristViews.swift", "watch/App/OrderWristEngine.swift"] {
            let c = try WatchGuard.code(of: apple.appendingPathComponent(f))
            for w in ["reorder(orderID", "repay(", "goToPayment", "/native/"] { XCTAssertFalse(c.contains(w), "\(f): \(w)") }
        }
    }

    /// The watch app declares no background mode and no extended runtime session (nothing here qualifies).
    func testNoExtendedRuntimeSessionIsDeclared() throws {
        let plist = try String(contentsOf: apple.appendingPathComponent("watch/App/Info.plist"), encoding: .utf8)
        XCTAssertFalse(plist.contains("WKBackgroundModes"))
        XCTAssertTrue(plist.contains("<string>com.dralfailakawi.alturath</string>"), "the companion is the iPhone app")
    }
}
