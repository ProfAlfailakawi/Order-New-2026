#if canImport(SwiftUI)
import SwiftUI
import XCTest
import ImageIO
import UniformTypeIdentifiers
@testable import OrderLogic

// Order's screenshot gallery (charter 4.7). The kit's catalog is not edited for one app: this file holds Order's own states
// and the same picture frame, and writes PNGs only when LIVE_GALLERY_DIR names a folder (never committed). Timers are frozen
// at `galleryNow`, so the pictures are the same on every run. See apple/LiveActivityKit/GALLERY.md and apple/LIVE_ACTIVITY.md.

let orderGalleryNow = Date(timeIntervalSince1970: 1_800_000_000)
/// 12 Feb 2027 noon UTC (Ramadan 1448 began 8 Feb 2027, Umm al-Qura).
let orderGalleryRamadan = Date(timeIntervalSince1970: 1_802_433_600)

struct OrderGalleryEntry {
    var id: String
    var state: OrderLiveState
    var stale = false
}

enum OrderGalleryCatalog {
    private static let now = orderGalleryNow
    private static func at(_ s: Double) -> Int { Int(now.timeIntervalSince1970 + s) }
    private static let road = "[{\"key\":\"c\",\"label\":\"تم إنشاء الطلب\",\"state\":\"done\"},{\"key\":\"p\",\"label\":\"الدفع\",\"state\":\"done\"},{\"key\":\"k\",\"label\":\"التجهيز\",\"state\":\"current\"},{\"key\":\"d\",\"label\":\"التوصيل\",\"state\":\"pending\"}]"
    private static let way = "[{\"key\":\"c\",\"label\":\"تم إنشاء الطلب\",\"state\":\"done\"},{\"key\":\"p\",\"label\":\"الدفع\",\"state\":\"done\"},{\"key\":\"on-the-way\",\"label\":\"في الطريق\",\"state\":\"done\"},{\"key\":\"d\",\"label\":\"التوصيل\",\"state\":\"current\"}]"

    private static func state(_ json: String, others: Int = 0, english: Bool) -> OrderLiveState {
        let order = try! JSONDecoder().decode(OOrder.self, from: Data(json.utf8))
        return OrderLiveBuild.state(for: order, others: others, english: english, now: now)
    }
    private static func order(kind: String, text: String, steps: String? = nil, live: String? = nil, splits: String? = nil) -> String {
        "{\"id\":\"G1\",\"ref\":\"ORD-1042\",\"createdAt\":\"2027-01-15T07:00:00Z\",\"status\":{\"text\":\"\(text)\",\"kind\":\"\(kind)\"" + (steps.map { ",\"steps\":\($0)" } ?? "") + "}"
            + (live.map { ",\"live\":\($0)" } ?? "") + (splits.map { ",\"splits\":\($0)" } ?? "") + "}"
    }

    /// (id, builder per language): the builder gets the language because the state's words are built in it.
    static let entries: [(id: String, stale: Bool, make: (Bool) -> OrderLiveState)] = [
        ("qatya-far", false, { en in state(order(kind: "qatya", text: en ? "Collecting shares" : "قيد تجميع القطية", live: "{\"endsAt\":\(at(2400)),\"myShare\":\"unpaid\"}",
                                                 splits: "[{\"status\":\"paid\"},{\"status\":\"paid\"},{\"status\":\"pending\"},{\"status\":\"pending\"},{\"status\":\"pending\"}]"), english: en) }),
        ("qatya-near", false, { en in state(order(kind: "qatya", text: en ? "Collecting shares" : "قيد تجميع القطية", live: "{\"endsAt\":\(at(600))}",
                                                 splits: "[{\"status\":\"paid\"},{\"status\":\"paid\"},{\"status\":\"paid\"},{\"status\":\"pending\"}]"), english: en) }),
        ("qatya-near-plus2", false, { en in state(order(kind: "qatya", text: en ? "Collecting shares" : "قيد تجميع القطية", live: "{\"endsAt\":\(at(600))}"), others: 2, english: en) }),
        ("qatya-over", false, { en in state(order(kind: "qatya", text: en ? "Collecting shares" : "قيد تجميع القطية", live: "{\"endsAt\":\(at(-120))}"), english: en) }),
        ("qatya-stale", true, { en in state(order(kind: "qatya", text: en ? "Collecting shares" : "قيد تجميع القطية", live: "{\"endsAt\":\(at(-300))}"), english: en) }),
        ("lottery-waiting", false, { en in state(order(kind: "qatya", text: en ? "The draw" : "القرعة", live: "{\"lottery\":\"waiting\",\"joined\":4}"), english: en) }),
        ("lottery-ready", false, { en in state(order(kind: "qatya", text: en ? "The draw" : "القرعة", live: "{\"lottery\":\"ready\",\"joined\":4}"), english: en) }),
        ("appointment-today", false, { en in state(order(kind: "paid", text: en ? "Paid" : "تم الدفع بنجاح", steps: road, live: "{\"appointmentAt\":\(at(5400))}"), english: en) }),
        ("appointment-tomorrow", false, { en in state(order(kind: "paid", text: en ? "Preparing" : "قيد التجهيز", steps: road, live: "{\"appointmentAt\":\(at(86_400 - 3600))}"), others: 1, english: en) }),
        ("track-preparing", false, { en in state(order(kind: "waiting", text: en ? "Preparing" : "قيد التجهيز", steps: road), english: en) }),
        ("track-on-the-way", false, { en in state(order(kind: "paid", text: en ? "On the way" : "في الطريق", steps: way), others: 1, english: en) }),
        ("track-delivered", false, { en in state(order(kind: "delivered", text: en ? "Delivered" : "تم التوصيل", steps: way), english: en) }),
        // Phase 10 frames: the delivered card at the peak of its one celebration, and a road card on a Ramadan day (12 Feb 2027).
        ("track-delivered-celebration", false, { en in state(order(kind: "delivered", text: en ? "Delivered" : "تم التوصيل", steps: way), english: en) }),
        ("track-on-the-way-ramadan", false, { en in state(order(kind: "paid", text: en ? "On the way" : "في الطريق", steps: way), english: en) }),
        ("track-cancelled", false, { en in state(order(kind: "cancelled", text: en ? "Cancelled" : "ملغي"), english: en) }),
        ("track-stale", true, { en in state(order(kind: "waiting", text: en ? "Preparing" : "قيد التجهيز", steps: road), english: en) }),
    ]

    /// The bare card of one state on one surface. Lock Screen, expanded and stand carry the row of actions the widget carries.
    @MainActor
    static func card(_ entry: (id: String, stale: Bool, make: (Bool) -> OrderLiveState), surface: LiveSurface, english: Bool) -> AnyView {
        let s = entry.make(english)
        let day = entry.id == "track-on-the-way-ramadan" ? orderGalleryRamadan : orderGalleryNow
        if [.lockScreen, .expanded, .alwaysOn].contains(surface) {
            let card = OrderLiveCard(state: s, stale: entry.stale, surface: surface, now: day, frozenAt: orderGalleryNow) {
                OrderActionRow(state: s) { _, label in label }
            }
            return entry.id == "track-delivered-celebration" ? AnyView(card.environment(\.liveCelebrationPhase, .peak)) : AnyView(card)
        }
        if surface == .compact {
            return AnyView(HStack(spacing: 0) {
                OrderLiveCompactLeading(state: s, stale: entry.stale, now: orderGalleryNow)
                Spacer(minLength: 70)
                OrderLiveCompactTrailing(state: s, stale: entry.stale, now: orderGalleryNow, frozenAt: orderGalleryNow)
            }.padding(.horizontal, 14))
        }
        if surface == .minimal { return AnyView(OrderLiveMinimal(state: s, stale: entry.stale, now: orderGalleryNow)) }
        let plain = OrderLiveCard(state: s, stale: entry.stale, surface: surface, now: day, frozenAt: orderGalleryNow)
        return entry.id == "track-delivered-celebration" ? AnyView(plain.environment(\.liveCelebrationPhase, .peak)) : AnyView(plain)
    }
}

enum OrderGalleryChrome {
    static let accessibilitySizes: [(name: String, size: DynamicTypeSize)] = [("ax1", .accessibility1), ("ax3", .accessibility3)]
    static let accessibilitySurfaces: [LiveSurface] = [.lockScreen, .expanded, .small, .stand]

    @MainActor
    static func framed(_ card: AnyView, surface: LiveSurface, english: Bool, scheme: ColorScheme, typeSize: DynamicTypeSize = .large) -> AnyView {
        let size = surface.designSize
        // A Live Activity banner may be up to 160 points tall (the system's cap); with the row of actions the card uses that room.
        let height = [.lockScreen, .expanded, .alwaysOn].contains(surface) ? 160 : size.height
        // The Lock Screen's ground is the card's own (ivory by day, deep green by night), as the widget sets it.
        let ground: Color = surface == .small ? Color(white: 0.09)
            : (surface.forcesDark ? .black : (surface == .lockScreen || surface == .stand ? OrderLiveFace.ground(dark: scheme == .dark) : (scheme == .dark ? Color(white: 0.13) : Color(white: 0.95))))
        return AnyView(card.frame(width: size.width, height: height).background(ground)
            .liveCardLanguage(english: english)
            .environment(\.colorScheme, surface.forcesDark ? .dark : scheme)
            .environment(\.dynamicTypeSize, typeSize))
    }
}

enum OrderGalleryRenderer {
    @MainActor
    static func png(_ view: some View, scale: CGFloat = 2) -> Data? {
        let renderer = ImageRenderer(content: view)
        renderer.scale = scale
        guard let image = renderer.cgImage else { return nil }
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, nil)
        return CGImageDestinationFinalize(dest) ? data as Data : nil
    }

    /// `<state>/<surface>-<light|dark>-<ar|en>.png` (+ `-ax1|ax3`), and `index.html`. Returns the PNG count.
    @MainActor
    static func writeAll(to dir: URL) throws -> Int {
        let fm = FileManager.default
        var count = 0
        var html = "<!doctype html><meta charset=utf-8><title>Order Live Activity gallery</title><style>body{font:13px system-ui;margin:16px;background:#888}h2{margin:24px 0 4px}table{border-collapse:collapse}td,th{padding:4px;vertical-align:top}img{display:block;max-width:420px}</style><h1>Order Live Activity gallery</h1>"
        for entry in OrderGalleryCatalog.entries {
            let folder = dir.appendingPathComponent(entry.id)
            try fm.createDirectory(at: folder, withIntermediateDirectories: true)
            html += "<h2>\(entry.id)</h2><table><tr><th>surface</th><th>light ar</th><th>light en</th><th>dark ar</th><th>dark en</th></tr>"
            for surface in LiveSurface.allCases {
                html += "<tr><th>\(surface.rawValue)</th>"
                for scheme in [ColorScheme.light, .dark] {
                    for english in [false, true] {
                        let name = "\(surface.rawValue)-\(scheme == .dark ? "dark" : "light")-\(english ? "en" : "ar").png"
                        let view = OrderGalleryChrome.framed(OrderGalleryCatalog.card(entry, surface: surface, english: english), surface: surface, english: english, scheme: scheme)
                        guard let data = png(view) else { throw CocoaError(.fileWriteUnknown) }
                        try data.write(to: folder.appendingPathComponent(name))
                        html += "<td><img src=\"\(entry.id)/\(name)\"></td>"
                        count += 1
                    }
                }
                html += "</tr>"
            }
            for (name, size) in OrderGalleryChrome.accessibilitySizes {
                for surface in OrderGalleryChrome.accessibilitySurfaces {
                    html += "<tr><th>\(surface.rawValue) \(name)</th>"
                    for english in [false, true] {
                        let file = "\(surface.rawValue)-light-\(english ? "en" : "ar")-\(name).png"
                        let view = OrderGalleryChrome.framed(OrderGalleryCatalog.card(entry, surface: surface, english: english), surface: surface, english: english, scheme: .light, typeSize: size)
                        guard let data = png(view) else { throw CocoaError(.fileWriteUnknown) }
                        try data.write(to: folder.appendingPathComponent(file))
                        html += "<td><img src=\"\(entry.id)/\(file)\"></td>"
                        count += 1
                    }
                    html += "</tr>"
                }
            }
            html += "</table>"
        }
        try html.write(to: dir.appendingPathComponent("index.html"), atomically: true, encoding: .utf8)
        return count
    }
}

final class OrderLiveGalleryTests: XCTestCase {
    @MainActor
    func testWriteTheOrderGallery() throws {
        guard let path = ProcessInfo.processInfo.environment["LIVE_GALLERY_DIR"], !path.isEmpty else {
            throw XCTSkip("Set LIVE_GALLERY_DIR to a scratch folder to write Order's gallery.")
        }
        let n = try OrderGalleryRenderer.writeAll(to: URL(fileURLWithPath: path, isDirectory: true))
        let perEntry = LiveSurface.allCases.count * 4 + OrderGalleryChrome.accessibilitySizes.count * OrderGalleryChrome.accessibilitySurfaces.count * 2
        XCTAssertEqual(n, OrderGalleryCatalog.entries.count * perEntry)
    }

    /// Every Order state renders on every surface in both languages, each picture is a real PNG that is not blank.
    @MainActor
    func testEveryOrderStateRendersOnEverySurfaceInBothLanguages() throws {
        XCTAssertEqual(Set(OrderGalleryCatalog.entries.map(\.id)).count, OrderGalleryCatalog.entries.count)
        for entry in OrderGalleryCatalog.entries {
            for surface in LiveSurface.allCases {
                var seen: [Bool: Data] = [:]
                for english in [false, true] {
                    let view = OrderGalleryChrome.framed(OrderGalleryCatalog.card(entry, surface: surface, english: english), surface: surface, english: english, scheme: .light)
                    let data = try XCTUnwrap(OrderGalleryRenderer.png(view, scale: 1), "\(entry.id) \(surface) \(english)")
                    XCTAssertEqual(Array(data.prefix(4)), [0x89, 0x50, 0x4E, 0x47])
                    XCTAssertGreaterThan(Self.distinctColours(data), 2, "blank: \(entry.id) \(surface) english=\(english)")
                    seen[english] = data
                }
                if surface == .lockScreen { XCTAssertNotEqual(seen[true], seen[false], "\(entry.id): Arabic and English look the same") }
            }
        }
    }

    /// The catalog covers every moment, and in no state does a clock read 0:00 or a name, amount or address appear.
    func testCatalogCoversEveryMomentAndShowsNothingPrivate() {
        let moments = Set(OrderGalleryCatalog.entries.map { $0.make(false).moment })
        XCTAssertEqual(moments, [.qatya, .lottery, .appointment, .track])
        for entry in OrderGalleryCatalog.entries {
            for english in [false, true] {
                let state = entry.make(english)
                let summary = OrderLiveFace.summary(for: state, now: orderGalleryNow, stale: entry.stale)
                let words = [summary.hero, summary.title ?? "", summary.footnote ?? "", summary.compactValue, summary.chip ?? "", summary.spoken(english: english)].joined(separator: " | ")
                XCTAssertNil(words.range(of: "(^|[^0-9])0:00", options: .regularExpression), "\(entry.id): \(words)")
                for secret in ["KD", "د.ك", "KWD", "@"] { XCTAssertFalse(words.contains(secret), "\(entry.id): \(secret)") }
            }
        }
    }

    private static func distinctColours(_ png: Data) -> Int {
        guard let src = CGImageSourceCreateWithData(png as CFData, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil),
              let bytes = img.dataProvider?.data as Data? else { return 0 }
        var seen = Set<UInt32>()
        let step = max(4, (bytes.count / 4000) * 4)
        var i = 0
        while i + 3 < bytes.count {
            seen.insert(UInt32(bytes[i]) << 16 | UInt32(bytes[i + 1]) << 8 | UInt32(bytes[i + 2]))
            i += step
            if seen.count > 8 { break }
        }
        return seen.count
    }
}
#endif
