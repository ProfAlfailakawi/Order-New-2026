import Foundation

// MARK: - What the widget shows (a reading of what the person's own «طلباتي» screen already shows)
//
// Written by the app, read by the widget extension. It holds no token, no phone number, no address and no amount:
// only the order's number, the status words the page itself shows, and a short line of dish names. Foundation only, so tests run it.

struct OrderBriefing: Codable, Equatable {
    var updatedAt: Date
    /// The status line («قيد التحضير») and the order it is about.
    var headline: String
    var ref: String
    /// Dish names, a short line.
    var detail: String
    /// waiting | paid | qatya | delivered | cancelled | failed (the page's own kinds).
    var kind: String
    /// Orders still on their way, and the word for them.
    var active: Int
    var activeLabel: String
    /// Where the widget opens (`alturath://open/<id>`).
    var destination: String
    var english: Bool
}

enum OrderLink {
    static let scheme = "alturath"
    static func url(_ destination: String) -> URL { URL(string: "\(scheme)://open/\(destination)")! }
    /// `alturath://open/<id>` → `<id>`; nothing for any other shape.
    static func destination(from url: URL) -> String? {
        guard url.scheme == scheme, url.host == "open" else { return nil }
        let id = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        return id.isEmpty ? nil : id
    }
    /// Only destinations this app knows; a link can never name anything else.
    static func allowed(_ id: String, among known: [String]) -> String? { known.contains(id) ? id : nil }
}
