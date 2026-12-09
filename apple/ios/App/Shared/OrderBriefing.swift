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
    /// The order the widget is about (its server id, for «تتبّع» to open that very order), and the step it is on.
    /// Optional, so a reading saved by an older build still decodes.
    var orderID: String? = nil
    var stepLabel: String? = nil
    var stepsDone: Int? = nil
    var stepsTotal: Int? = nil
    /// The person's recent orders (newest first, at most 8), for Shortcuts and Siri to name one. Same words as Spotlight:
    /// number, status words and dish names; never a name, phone, address or amount.
    var recent: [OrderSummary]? = nil

    /// 0...1 for the widget's progress bar; nil when the page gave no steps.
    var progress: Double? {
        guard let done = stepsDone, let total = stepsTotal, total > 0 else { return nil }
        return min(1, max(0, Double(done) / Double(total)))
    }

    /// One of the person's recent orders by its server id or its number; nil if it is not among them.
    func order(_ key: String) -> OrderSummary? {
        let k = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !k.isEmpty else { return nil }
        return (recent ?? []).first { $0.id == k } ?? (recent ?? []).first { $0.ref == k }
    }

    /// Recent orders whose number, status words or dishes contain `term` (case and diacritics ignored); all of them for an empty term.
    func orders(matching term: String) -> [OrderSummary] {
        let t = term.trimmingCharacters(in: .whitespacesAndNewlines)
        let all = recent ?? []
        guard !t.isEmpty else { return all }
        let opts: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        return all.filter { o in [o.ref, o.headline, o.detail].contains { $0.range(of: t, options: opts) != nil } }
    }
}

/// One recent order as Shortcuts, Siri and the widget's «تتبّع» name it.
struct OrderSummary: Codable, Equatable, Hashable {
    /// The server's id: stable across launches, the key every link and entity uses.
    var id: String
    var ref: String
    var headline: String
    var detail: String
    var kind: String
    var active: Bool
}

enum OrderLink {
    static let scheme = "alturath"
    static func url(_ destination: String) -> URL { URL(string: "\(scheme)://open/\(destination)")! }
    /// `alturath://open/<destination>/<item>` (an order's tracking page); the bare destination when the item is not a safe id.
    static func url(_ destination: String, item: String?) -> URL {
        guard let item, let safe = safeItem(item) else { return url(destination) }
        return URL(string: "\(scheme)://open/\(destination)/\(safe)")!
    }
    /// An order id or number as a link may carry it: letters, digits, «-» and «_», at most 64. Anything else is refused.
    static func safeItem(_ raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty, s.count <= 64,
              s.unicodeScalars.allSatisfy({ ($0.isASCII && CharacterSet.alphanumerics.contains($0)) || $0 == "-" || $0 == "_" }) else { return nil }
        return s
    }
    /// `alturath://open/<id>[/<item>]` → the destination (only a known one) and, for «track», the order it names.
    static func target(from url: URL, among known: [String]) -> (destination: String, item: String?)? {
        guard url.scheme == scheme, url.host == "open" else { return nil }
        let parts = url.path.split(separator: "/").map(String.init)
        guard let first = parts.first, let dest = allowed(first, among: known), parts.count <= 2 else { return nil }
        let item = parts.count == 2 && dest == "track" ? safeItem(parts[1]) : nil
        return (dest, item)
    }
    /// `alturath://open/<id>` → `<id>`; nothing for any other shape.
    static func destination(from url: URL) -> String? {
        guard url.scheme == scheme, url.host == "open" else { return nil }
        let id = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        return id.isEmpty ? nil : id
    }
    /// Only destinations this app knows; a link can never name anything else.
    static func allowed(_ id: String, among known: [String]) -> String? { known.contains(id) ? id : nil }
}
