import Foundation

// MARK: - Money (Kuwaiti dinar: always three decimals, Western digits, as the page's formatKwd)

enum OMoney {
    static func amount(_ v: Double) -> String {
        let n = v.isFinite ? v : 0
        let f = NumberFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.numberStyle = .decimal
        f.minimumFractionDigits = 3
        f.maximumFractionDigits = 3
        f.usesGroupingSeparator = false
        return f.string(from: NSNumber(value: n)) ?? "0.000"
    }
    static func format(_ v: Double, english: Bool = false) -> String { amount(v) + (english ? " KWD" : " د.ك") }
}

// MARK: - Text: bidi isolation, digits, matching

enum OText {
    /// People's own text (a name, a note, an address) is wrapped so mixed Arabic and Latin never reorder the words around it.
    static func isolate(_ s: String) -> String { s.isEmpty ? s : "\u{2068}" + s + "\u{2069}" }

    /// Arabic-Indic and Persian digits to Western (the page's `normalizeDigits`).
    static func latinDigits(_ s: String) -> String {
        var out = String.UnicodeScalarView()
        for u in s.unicodeScalars {
            switch u.value {
            case 0x0660...0x0669: out.append(Unicode.Scalar(0x30 + (u.value - 0x0660))!)
            case 0x06F0...0x06F9: out.append(Unicode.Scalar(0x30 + (u.value - 0x06F0))!)
            default: out.append(u)
            }
        }
        return String(out)
    }

    static func onlyDigits(_ s: String) -> String { latinDigits(s).filter { $0.isASCII && $0.isNumber } }

    /// Fold Arabic into a canonical, diacritic-free form for matching offline (the page's smart search stays the main path).
    static func normalize(_ input: String) -> String {
        var out = String.UnicodeScalarView()
        for s in latinDigits(input).unicodeScalars {
            let v = s.value
            if (0x0617...0x061A).contains(v) || (0x064B...0x0652).contains(v) || v == 0x0670 || v == 0x0640 { continue }
            var scalar = s
            switch v {
            case 0x0622, 0x0623, 0x0625, 0x0671: scalar = Unicode.Scalar(0x0627)!
            case 0x0649: scalar = Unicode.Scalar(0x064A)!
            case 0x0629: scalar = Unicode.Scalar(0x0647)!
            default: break
            }
            let sv = scalar.value
            if (0x0600...0x06FF).contains(sv) || (0x30...0x39).contains(sv) || (0x41...0x5A).contains(sv) || (0x61...0x7A).contains(sv) { out.append(scalar) }
            else { out.append(" ") }
        }
        return String(out).split(whereSeparator: { $0 == " " }).joined(separator: " ").lowercased()
    }

    /// Every word of the query is somewhere in the product's name, English name or category.
    static func matches(_ p: OProduct, query: String) -> Bool {
        let words = normalize(query).split(separator: " ").map(String.init)
        guard !words.isEmpty else { return true }
        let hay = normalize(p.name + " " + p.nameEn + " " + p.category)
        return words.allSatisfy { hay.contains($0) }
    }
}

// MARK: - Phone (Kuwait: 8 digits starting 2, 4, 5, 6 or 9; the page's isValidKuwaitPhone)

enum OPhone {
    static func clean(_ s: String) -> String { String(OText.onlyDigits(s).prefix(8)) }

    static func isValid(_ phone: String) -> Bool {
        var d = OText.onlyDigits(phone)
        if d.count == 13, d.hasPrefix("00965") { d.removeFirst(5) }
        else if d.count == 11, d.hasPrefix("965") { d.removeFirst(3) }
        guard d.count == 8, let first = d.first else { return false }
        return "24569".contains(first)
    }
}

// MARK: - Delivery form: the same order of checks as the page's «ادفع الآن» (the page re-checks; this only tells the person early)

enum ODelivery {
    enum Problem: Equatable { case phoneShort, phoneInvalid, region, address([String]), name, closed(String) }

    static func requiredMissing(_ a: OAddress) -> [String] {
        var m: [String] = []
        if a.region.trimmingCharacters(in: .whitespaces).isEmpty { m.append("region") }
        if a.block.trimmingCharacters(in: .whitespaces).isEmpty { m.append("block") }
        if a.street.trimmingCharacters(in: .whitespaces).isEmpty { m.append("street") }
        if a.building.trimmingCharacters(in: .whitespaces).isEmpty { m.append("building") }
        return m
    }

    static func problem(phone: String, name: String, address: OAddress, deliveryFee: Double, store: OStore) -> Problem? {
        if phone.count < 8 { return .phoneShort }
        if !OPhone.isValid(phone) { return .phoneInvalid }
        if deliveryFee == -1 { return .region }
        let missing = requiredMissing(address)
        if !missing.isEmpty { return .address(missing) }
        if name.trimmingCharacters(in: .whitespaces).isEmpty { return .name }
        if !store.isOpen { return .closed(store.message) }
        return nil
    }
}

// MARK: - Menu grouping

enum OMenu {
    struct Group: Identifiable, Equatable { let category: String; let items: [OProduct]; var id: String { category } }

    /// Products by category in the page's order; `onlyIDs` narrows to a search result (keeping its ranking inside each group).
    static func groups(_ menu: OMenuPayload, category: String?, onlyIDs: [String]?) -> [Group] {
        var pool = menu.products
        if let onlyIDs {
            let rank = Dictionary(uniqueKeysWithValues: onlyIDs.enumerated().map { ($1, $0) })
            pool = pool.filter { rank[$0.id] != nil }.sorted { (rank[$0.id] ?? 0) < (rank[$1.id] ?? 0) }
        }
        var names = menu.categories.map(\.name)
        for p in pool where !names.contains(normalizedCategory(p.category)) { names.append(normalizedCategory(p.category)) }
        return names.compactMap { name in
            if let category, category != name { return nil }
            let items = pool.filter { normalizedCategory($0.category) == name }
            return items.isEmpty ? nil : Group(category: name, items: items)
        }
    }

    static func normalizedCategory(_ c: String) -> String {
        let t = c.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? "عام" : t
    }

    static func topProducts(_ menu: OMenuPayload) -> [OProduct] {
        let byID = Dictionary(menu.products.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return menu.top.compactMap { byID[$0] }
    }
}

// MARK: - Loyalty (OrderPage's membership card: same fallback tiers, same progress)

struct OLoyalty: Equatable {
    var current: OTier
    var next: OTier?
    var points: Int
    var pointsToNext: Int
    /// 0...1
    var progress: Double

    static let fallbackTiers = [
        OTier(name: "البرونزية", minPoints: 0), OTier(name: "الفضية", minPoints: 100),
        OTier(name: "الذهبية", minPoints: 500), OTier(name: "الماسية", minPoints: 2000)
    ]

    static func compute(points rawPoints: Int, tiers: [OTier]) -> OLoyalty {
        let points = max(0, rawPoints)
        let list = (tiers.isEmpty ? fallbackTiers : tiers).sorted { $0.minPoints < $1.minPoints }
        let current = list.last(where: { Double(points) >= $0.minPoints }) ?? list[0]
        let next = list.first(where: { $0.minPoints > Double(points) })
        let base = current.minPoints
        let nextPoints = next?.minPoints ?? max(Double(points), base + 1)
        let toNext = next.map { max(0, Int($0.minPoints) - points) } ?? 0
        let progress = next != nil ? min(1, max(0, (Double(points) - base) / max(1, nextPoints - base))) : 1
        return OLoyalty(current: current, next: next, points: points, pointsToNext: toNext, progress: progress)
    }

    /// 0 bronze, 1 silver, 2 gold, 3 diamond, 4 other: the page's own name matching.
    static func tone(_ name: String) -> Int {
        let n = name.lowercased()
        if n.contains("ذهب") || n.contains("gold") { return 2 }
        if n.contains("فض") || n.contains("silver") { return 1 }
        if n.contains("ماس") || n.contains("diamond") { return 3 }
        if n.contains("برون") || n.contains("bronze") { return 0 }
        return 4
    }
}

// MARK: - Dates (Kuwait time, Western digits, as formatKuwaitiDate)

enum ODate {
    static func parse(_ iso: String) -> Date? {
        let a = ISO8601DateFormatter(); a.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = a.date(from: iso) { return d }
        let b = ISO8601DateFormatter(); b.formatOptions = [.withInternetDateTime]
        if let d = b.date(from: iso) { return d }
        return nil
    }

    static func format(_ iso: String, english: Bool = false) -> String {
        guard let d = parse(iso) else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "Asia/Kuwait")
        f.dateFormat = english ? "d MMM yyyy · h:mm a" : "dd/MM/yyyy · h:mm a"
        var s = f.string(from: d)
        if !english { s = s.replacingOccurrences(of: "AM", with: "ص").replacingOccurrences(of: "PM", with: "م") }
        return s
    }
}

// MARK: - Orders

enum OOrders {
    /// An order that can still change: shown first, and worth polling for.
    static func isActive(_ o: OOrder) -> Bool { !["delivered", "cancelled"].contains(o.status.kind) && !(o.status.kind == "failed") }

    /// Newest first (the page lists what the server sent; this keeps equal or missing dates stable).
    static func sorted(_ orders: [OOrder]) -> [OOrder] {
        orders.enumerated().sorted { a, b in
            let da = ODate.parse(a.element.createdAt), db = ODate.parse(b.element.createdAt)
            switch (da, db) {
            case let (x?, y?): return x == y ? a.offset < b.offset : x > y
            case (_?, nil): return true
            case (nil, _?): return false
            default: return a.offset < b.offset
            }
        }.map(\.element)
    }

    /// «مجبوس ×2، دقوس +1»: what an order holds, in a line.
    static func summary(_ o: OOrder, limit: Int = 3) -> String {
        let parts = o.items.prefix(limit).map { $0.qty > 1 ? "\($0.name) ×\($0.qty)" : $0.name }
        let more = o.items.count > limit ? " +\(o.items.count - limit)" : ""
        return parts.joined(separator: "، ") + more
    }

    /// The invoice as plain text, for the share sheet (the web's «مشاركة الفاتورة» / «حفظ كـ رسالة في واتس آب»).
    static func invoiceText(_ o: OOrder, english: Bool = false) -> String {
        var lines: [String] = []
        lines.append(english ? "Alturath invoice \(o.ref)" : "فاتورة التراث \(o.ref)")
        let date = ODate.format(o.createdAt, english: english)
        if !date.isEmpty { lines.append(date) }
        lines.append("")
        for i in o.items {
            let detail = ([i.option] + i.extras).filter { !$0.isEmpty }
            let name = detail.isEmpty ? i.name : i.name + " (" + detail.joined(separator: english ? ", " : "، ") + ")"
            lines.append("\(i.qty)× \(name): \(OMoney.format(i.total, english: english))")
        }
        lines.append("")
        lines.append((english ? "Items: " : "الأصناف: ") + OMoney.format(o.itemsTotal, english: english))
        lines.append((english ? "Delivery: " : "التوصيل: ") + (o.deliveryFee == 0 ? (english ? "Free" : "مجاني") : OMoney.format(o.deliveryFee, english: english)))
        lines.append((english ? "Total: " : "المجموع: ") + OMoney.format(o.total, english: english))
        if o.paid { lines.append(english ? "Paid" : "مدفوع") }
        return lines.joined(separator: "\n")
    }

    /// Distinct saved addresses, most recent first (the page's «العناوين المحفوظة»).
    static func addresses(_ orders: [OOrder], english: Bool = false) -> [String] {
        var seen = Set<String>(); var out: [String] = []
        for o in sorted(orders) {
            let line = o.address.line(english: english)
            if !line.isEmpty, seen.insert(line).inserted { out.append(line) }
        }
        return out
    }
}

// MARK: - Checkout progress

enum OCheckout {
    /// What the total line shows. The page's `total` is items + delivery - discount, and before an area is chosen its delivery is the
    /// «unknown» marker (-1), which would take a dinar off: with no area the line shows items - discount, labelled as before delivery.
    static func shownTotal(items: Double, discount: Double, deliveryFee: Double, pageTotal: Double?) -> Double {
        if deliveryFee < 0 { return max(0, items - discount) }
        return pageTotal ?? max(0, items - discount + deliveryFee)
    }

    /// «باقي لك X وتصير توصيلتك علينا»: only inside five dinars of the threshold, as the page.
    static func freeDeliveryHint(itemsTotal: Double, threshold: Double) -> (remaining: Double, progress: Double)? {
        guard threshold > 0, itemsTotal < threshold else { return nil }
        let diff = threshold - itemsTotal
        guard diff > 0, diff <= 5 else { return nil }
        return (diff, min(1, max(0, itemsTotal / threshold)))
    }
}
