import Foundation

// MARK: - Lenient decoding: the page is the source of truth, so a missing or odd field never blanks a whole screen

extension KeyedDecodingContainer {
    func lenient<T: Decodable>(_ key: Key, _ fallback: T) -> T { (try? decode(T.self, forKey: key)) ?? fallback }
    /// A number the page may have sent as a string.
    func money(_ key: Key, _ fallback: Double = 0) -> Double {
        if let d = try? decode(Double.self, forKey: key) { return d }
        if let s = try? decode(String.self, forKey: key), let d = Double(s) { return d }
        return fallback
    }
}

// MARK: - Language

enum OLang {
    static func isEnglish(_ l: String) -> Bool { l.lowercased().hasPrefix("en") }
    /// The native layer speaks Arabic and English only; any other page language keeps the page.
    static func supports(_ l: String) -> Bool { let c = l.lowercased(); return c.hasPrefix("ar") || c.hasPrefix("en") || c.isEmpty }
}

// MARK: - What the page says about itself (`window.__nativeData`)

struct OPageData: Equatable {
    var account: String?
    var locale: String
    var path: String
    var cartCount: Int
    var cartRev: Int
    var storeOpen: Bool

    init?(_ raw: Any?) {
        guard let d = raw as? [String: Any], (d["v"] as? Int) == 1 else { return nil }
        account = d["account"] as? String
        locale = (d["locale"] as? String) ?? "ar"
        path = OPageData.normalize((d["path"] as? String) ?? "")
        cartCount = (d["cartCount"] as? Int) ?? 0
        cartRev = (d["cartRev"] as? Int) ?? 0
        storeOpen = (d["storeOpen"] as? Bool) ?? true
    }

    static func normalize(_ p: String) -> String {
        var s = p.split(whereSeparator: { $0 == "?" || $0 == "#" }).first.map(String.init) ?? ""
        while s.hasPrefix("/") { s.removeFirst() }
        while s.hasSuffix("/") { s.removeLast() }
        return s
    }
}

/// The three destinations that have a native screen (the shell's own tabs). Everything else of the site stays on the web.
enum OScreen: String, Hashable {
    case menu, cart, track
    static func screen(for id: String) -> OScreen? { OScreen(rawValue: OPageData.normalize(id)) }
    var destination: String { rawValue }

    /// Web-first (owner, Dec 9 2026): the menu and the tracking page are the site's own pages inside the app — richer and
    /// more beautiful than their native copies (the web menu has «السفرة», the picks, the lazy susan). Only the cart keeps
    /// its native screen: the cart/checkout flow is left exactly as it was.
    static let webFirst: Set<OScreen> = [.menu, .track]
    var isNativeContent: Bool { !OScreen.webFirst.contains(self) }

    /// The page is on the root of this destination, not on some other one.
    static func isAtRoot(pagePath: String, destination: String) -> Bool {
        OPageData.normalize(pagePath) == OPageData.normalize(destination)
    }
}

// MARK: - Menu

struct OExtra: Codable, Equatable, Hashable, Identifiable {
    var name: String
    var price: Double
    var id: String { name }
    init(name: String, price: Double) { self.name = name; self.price = price }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        name = c.lenient(.name, ""); price = c.money(.price)
    }
    enum K: String, CodingKey { case name, price }
}

struct OProduct: Codable, Equatable, Hashable, Identifiable {
    var id: String
    var name: String
    var nameEn: String
    var price: Double
    var category: String
    var options: [String]
    var extras: [OExtra]
    var hasAddons: Bool
    var minOrderQty: Int
    var isNew: Bool
    var featured: Bool
    var prep: String
    var hasImage: Bool
    /// The page's «نفذت الكمية»: shown, but never added to the cart (the page refuses it too).
    var outOfStock: Bool
    /// The page's «حسب سعر السوق»: no fixed price on the menu.
    var marketPrice: Bool

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        id = c.lenient(.id, ""); name = c.lenient(.name, ""); nameEn = c.lenient(.nameEn, ""); price = c.money(.price)
        outOfStock = c.lenient(.outOfStock, false); marketPrice = c.lenient(.marketPrice, false) || !(price > 0)
        category = c.lenient(.category, ""); options = c.lenient(.options, []); extras = c.lenient(.extras, [])
        hasAddons = c.lenient(.hasAddons, false); minOrderQty = max(1, c.lenient(.minOrderQty, 1)); isNew = c.lenient(.isNew, false)
        featured = c.lenient(.featured, false); prep = c.lenient(.prep, ""); hasImage = c.lenient(.hasImage, false)
    }
    init(id: String, name: String, nameEn: String = "", price: Double, category: String = "", options: [String] = [], extras: [OExtra] = [],
         hasAddons: Bool = false, minOrderQty: Int = 1, isNew: Bool = false, featured: Bool = false, prep: String = "", hasImage: Bool = false,
         outOfStock: Bool = false, marketPrice: Bool = false) {
        self.id = id; self.name = name; self.nameEn = nameEn; self.price = price; self.category = category; self.options = options; self.extras = extras
        self.hasAddons = hasAddons; self.minOrderQty = minOrderQty; self.isNew = isNew; self.featured = featured; self.prep = prep; self.hasImage = hasImage
        self.outOfStock = outOfStock; self.marketPrice = marketPrice || !(price > 0)
    }
    enum K: String, CodingKey { case id, name, nameEn, price, category, options, extras, hasAddons, minOrderQty, isNew, featured, prep, hasImage, outOfStock, marketPrice }

    /// Goes straight into the cart: nothing to choose, nothing the page could refuse.
    var isQuickAdd: Bool { !outOfStock && options.isEmpty && extras.isEmpty && !hasAddons && minOrderQty <= 1 && price > 0 }

    /// The price line the page shows on the card: the price, or «حسب سعر السوق».
    func priceLabel(english: Bool) -> String {
        marketPrice ? (english ? "Market price" : "حسب سعر السوق") : OMoney.format(price, english: english)
    }
}

struct OStore: Codable, Equatable {
    var isOpen: Bool
    var message: String
    init(isOpen: Bool = true, message: String = "") { self.isOpen = isOpen; self.message = message }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        isOpen = c.lenient(.isOpen, true); message = c.lenient(.message, "")
    }
    enum K: String, CodingKey { case isOpen, message }
}

struct OCategory: Codable, Equatable, Hashable, Identifiable {
    var name: String
    var count: Int
    var id: String { name }
    init(name: String, count: Int) { self.name = name; self.count = count }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        name = c.lenient(.name, ""); count = c.lenient(.count, 0)
    }
    enum K: String, CodingKey { case name, count }
}

struct OMenuPayload: Codable, Equatable {
    var store: OStore
    var company: String
    var categories: [OCategory]
    var products: [OProduct]
    var top: [String]
    var freeDeliveryThreshold: Double
    /// The page's «بيانات السجل التجاري» (trade name and registration number).
    var legal: OLegal?

    init(store: OStore = OStore(), company: String = "", categories: [OCategory] = [], products: [OProduct] = [], top: [String] = [], freeDeliveryThreshold: Double = 0, legal: OLegal? = nil) {
        self.store = store; self.company = company; self.categories = categories; self.products = products; self.top = top; self.freeDeliveryThreshold = freeDeliveryThreshold
        self.legal = legal
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        store = c.lenient(.store, OStore()); company = c.lenient(.company, ""); categories = c.lenient(.categories, [])
        products = c.lenient(.products, []); top = c.lenient(.top, []); freeDeliveryThreshold = c.money(.freeDeliveryThreshold)
        legal = (try? c.decode(OLegal.self, forKey: .legal)).flatMap { $0.tradeName.isEmpty && $0.registration.isEmpty ? nil : $0 }
    }
    enum K: String, CodingKey { case store, company, categories, products, top, freeDeliveryThreshold, legal }
}

struct OLegal: Codable, Equatable {
    var tradeName: String
    var registration: String
    init(tradeName: String = "", registration: String = "") { self.tradeName = tradeName; self.registration = registration }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        tradeName = c.lenient(.tradeName, ""); registration = c.lenient(.registration, "")
    }
    enum K: String, CodingKey { case tradeName, registration }
}

struct OIDList: Codable, Equatable {
    var ids: [String]
    init(from decoder: Decoder) throws { let c = try decoder.container(keyedBy: K.self); ids = c.lenient(.ids, []) }
    enum K: String, CodingKey { case ids }
}

struct OImageAnswer: Codable {
    var src: String
    init(from decoder: Decoder) throws { let c = try decoder.container(keyedBy: K.self); src = c.lenient(.src, "") }
    enum K: String, CodingKey { case src }
}

// MARK: - Product selection (the page computes; the app renders)

struct OSelection: Codable, Equatable {
    var quantity = 1
    var option = ""
    var extras: [String] = []
    var addonIds: [String] = []
    var addonQty: [String: Int] = [:]
    var note = ""
    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        quantity = max(1, c.lenient(.quantity, 1)); option = c.lenient(.option, ""); extras = c.lenient(.extras, [])
        addonIds = c.lenient(.addonIds, []); addonQty = c.lenient(.addonQty, [:]); note = c.lenient(.note, "")
    }
    enum K: String, CodingKey { case quantity, option, extras, addonIds, addonQty, note }
    var json: [String: Any] {
        ["quantity": quantity, "option": option, "extras": extras, "addonIds": addonIds, "addonQty": addonQty, "note": note]
    }
}

struct OAddon: Codable, Equatable, Identifiable {
    var key: String
    var name: String
    var price: Double
    var hiddenPrice: Bool
    var freeQuantity: Int
    var available: Bool
    var message: String
    var minProductQty: Int
    var required: Bool
    var selected: Bool
    var qty: Int
    var min: Int
    var max: Int
    var id: String { key }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        key = c.lenient(.key, ""); name = c.lenient(.name, ""); price = c.money(.price); hiddenPrice = c.lenient(.hiddenPrice, false)
        freeQuantity = c.lenient(.freeQuantity, 0); available = c.lenient(.available, true); message = c.lenient(.message, "")
        minProductQty = c.lenient(.minProductQty, 1); required = c.lenient(.required, false); selected = c.lenient(.selected, false)
        qty = c.lenient(.qty, 0); min = c.lenient(.min, 0); max = c.lenient(.max, 999)
    }
    enum K: String, CodingKey { case key, name, price, hiddenPrice, freeQuantity, available, message, minProductQty, required, selected, qty, min, max }
}

struct OSelectionView: Codable, Equatable {
    var state: OSelection
    var total: Double
    var unit: Double
    var canAdd: Bool
    var addons: [OAddon]
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        state = c.lenient(.state, OSelection()); total = c.money(.total); unit = c.money(.unit); canAdd = c.lenient(.canAdd, true); addons = c.lenient(.addons, [])
    }
    enum K: String, CodingKey { case state, total, unit, canAdd, addons }
}

// MARK: - Cart and checkout

struct OPromo: Codable, Equatable {
    var code: String
    var type: String
    var value: Double
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        code = c.lenient(.code, ""); type = c.lenient(.type, ""); value = c.money(.value)
    }
    enum K: String, CodingKey { case code, type, value }
}

struct OCartAddon: Codable, Equatable, Hashable {
    var name: String
    var qty: Int
    init(from decoder: Decoder) throws { let c = try decoder.container(keyedBy: K.self); name = c.lenient(.name, ""); qty = c.lenient(.qty, 0) }
    enum K: String, CodingKey { case name, qty }
}

struct OCartLine: Codable, Equatable, Identifiable, Hashable {
    var id: String
    var productId: String
    var name: String
    var qty: Int
    var total: Double
    var option: String
    var extras: [String]
    var addons: [OCartAddon]
    var note: String
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        id = c.lenient(.id, ""); productId = c.lenient(.productId, ""); name = c.lenient(.name, ""); qty = c.lenient(.qty, 1); total = c.money(.total)
        option = c.lenient(.option, ""); extras = c.lenient(.extras, []); addons = c.lenient(.addons, []); note = c.lenient(.note, "")
    }
    enum K: String, CodingKey { case id, productId, name, qty, total, option, extras, addons, note }
}

struct OCartPayload: Codable, Equatable {
    var items: [OCartLine]
    var count: Int
    var itemsTotal: Double
    var discount: Double
    var promo: OPromo?
    var store: OStore
    var freeDeliveryThreshold: Double
    init(items: [OCartLine] = [], count: Int = 0, itemsTotal: Double = 0, discount: Double = 0, promo: OPromo? = nil, store: OStore = OStore(), freeDeliveryThreshold: Double = 0) {
        self.items = items; self.count = count; self.itemsTotal = itemsTotal; self.discount = discount; self.promo = promo; self.store = store; self.freeDeliveryThreshold = freeDeliveryThreshold
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        items = c.lenient(.items, []); count = c.lenient(.count, 0); itemsTotal = c.money(.itemsTotal); discount = c.money(.discount)
        promo = try? c.decode(OPromo.self, forKey: .promo); store = c.lenient(.store, OStore()); freeDeliveryThreshold = c.money(.freeDeliveryThreshold)
    }
    enum K: String, CodingKey { case items, count, itemsTotal, discount, promo, store, freeDeliveryThreshold }
}

struct OAddress: Codable, Equatable, Hashable {
    var region = "", block = "", street = "", avenue = "", building = "", floor = "", apartment = ""
    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        region = c.lenient(.region, ""); block = c.lenient(.block, ""); street = c.lenient(.street, ""); avenue = c.lenient(.avenue, "")
        building = c.lenient(.building, ""); floor = c.lenient(.floor, ""); apartment = c.lenient(.apartment, "")
    }
    enum K: String, CodingKey { case region, block, street, avenue, building, floor, apartment }
    var json: [String: Any] { ["region": region, "block": block, "street": street, "avenue": avenue, "building": building, "floor": floor, "apartment": apartment] }

    /// One line, as a person reads an address (empty parts dropped).
    func line(english: Bool = false) -> String {
        let b = english ? "Block" : "قطعة", s = english ? "St" : "شارع", a = english ? "Ave" : "جادة", h = english ? "House" : "منزل"
        let f = english ? "Floor" : "الدور", ap = english ? "Apt" : "شقة"
        return [region, block.isEmpty ? "" : "\(b) \(block)", street.isEmpty ? "" : "\(s) \(street)", avenue.isEmpty ? "" : "\(a) \(avenue)",
                building.isEmpty ? "" : "\(h) \(building)", floor.isEmpty ? "" : "\(f) \(floor)", apartment.isEmpty ? "" : "\(ap) \(apartment)"]
            .filter { !$0.isEmpty }.joined(separator: english ? ", " : "، ")
    }
}

struct OLastOrder: Codable, Equatable {
    var count: Int
    var total: Double
    init(from decoder: Decoder) throws { let c = try decoder.container(keyedBy: K.self); count = c.lenient(.count, 0); total = c.money(.total) }
    enum K: String, CodingKey { case count, total }
}

struct OCheckoutState: Codable, Equatable {
    var phone: String
    var name: String
    var notes: String
    var address: OAddress
    var hasPin: Bool
    /// -1: the region is not one the kitchen delivers to (the page's own rule).
    var deliveryFee: Double
    var itemsTotal: Double
    var discount: Double
    var total: Double
    var points: Int
    /// «النقاط المتوقعة من هذا الطلب».
    var expectedPoints: Int
    /// The membership tier the page shows beside the balance ("" for the first tier).
    var tier: String
    var locked: Bool
    var promo: OPromo?
    var store: OStore
    var freeDeliveryThreshold: Double
    var lastOrder: OLastOrder?
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        expectedPoints = Int(c.money(.expectedPoints)); tier = c.lenient(.tier, "")
        phone = c.lenient(.phone, ""); name = c.lenient(.name, ""); notes = c.lenient(.notes, ""); address = c.lenient(.address, OAddress())
        hasPin = c.lenient(.hasPin, false); deliveryFee = c.money(.deliveryFee); itemsTotal = c.money(.itemsTotal); discount = c.money(.discount)
        total = c.money(.total); points = Int(c.money(.points)); locked = c.lenient(.locked, false); promo = try? c.decode(OPromo.self, forKey: .promo)
        store = c.lenient(.store, OStore()); freeDeliveryThreshold = c.money(.freeDeliveryThreshold); lastOrder = try? c.decode(OLastOrder.self, forKey: .lastOrder)
    }
    enum K: String, CodingKey { case phone, name, notes, address, hasPin, deliveryFee, itemsTotal, discount, total, points, expectedPoints, tier, locked, promo, store, freeDeliveryThreshold, lastOrder }
}

struct ORegion: Codable, Equatable, Identifiable, Hashable {
    var id: String
    var name: String
    var fee: Double
    init(id: String, name: String, fee: Double) { self.id = id; self.name = name; self.fee = fee }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        id = c.lenient(.id, ""); name = c.lenient(.name, ""); fee = c.money(.fee)
    }
    enum K: String, CodingKey { case id, name, fee }
}

struct ORegionsPayload: Codable, Equatable {
    var regions: [ORegion]
    var freeDelivery: Bool
    init(regions: [ORegion] = [], freeDelivery: Bool = false) { self.regions = regions; self.freeDelivery = freeDelivery }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        regions = c.lenient(.regions, []); freeDelivery = c.lenient(.freeDelivery, false)
    }
    enum K: String, CodingKey { case regions, freeDelivery }
}

// MARK: - Tracking

struct OStep: Codable, Equatable, Identifiable, Hashable {
    var key: String
    var label: String
    var state: String   // done | current | pending | returned
    var badge: String?
    var id: String { key }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        key = c.lenient(.key, ""); label = c.lenient(.label, ""); state = c.lenient(.state, "pending"); badge = try? c.decode(String.self, forKey: .badge)
    }
    enum K: String, CodingKey { case key, label, state, badge }
}

struct OStatus: Codable, Equatable, Hashable {
    var text = ""
    var kind = "waiting"   // cancelled | failed | delivered | paid | qatya | waiting
    var note = ""
    var steps: [OStep] = []
    var needsPayment = false
    var canReorder = false
    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        text = c.lenient(.text, ""); kind = c.lenient(.kind, "waiting"); note = c.lenient(.note, ""); steps = c.lenient(.steps, [])
        needsPayment = c.lenient(.needsPayment, false); canReorder = c.lenient(.canReorder, false)
    }
    enum K: String, CodingKey { case text, kind, note, steps, needsPayment, canReorder }
}

struct OOrderItem: Codable, Equatable, Hashable {
    var name: String
    var qty: Int
    var total: Double
    var option: String
    var note: String
    var extras: [String]
    var addons: [OCartAddon]
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        name = c.lenient(.name, ""); qty = c.lenient(.qty, 1); total = c.money(.total); option = c.lenient(.option, ""); note = c.lenient(.note, "")
        extras = c.lenient(.extras, []); addons = c.lenient(.addons, [])
    }
    enum K: String, CodingKey { case name, qty, total, option, note, extras, addons }
}

struct OSplit: Codable, Equatable, Hashable {
    var name: String
    var amount: Double
    var status: String
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        name = c.lenient(.name, ""); amount = c.money(.amount); status = c.lenient(.status, "")
    }
    enum K: String, CodingKey { case name, amount, status }
}

/// What the Live Activity follows besides the status (the server's `orderLiveMoment`): the share collection's end time, the
/// draw, the delivery appointment, and whether this phone's own share is in. Facts only: no name, no amount.
struct OLiveMoment: Codable, Equatable, Hashable {
    /// Seconds since 1970.
    var endsAt: Int?
    /// waiting | ready
    var lottery: String?
    var joined: Int?
    /// paid | unpaid
    var myShare: String?
    var appointmentAt: Int?
    init(endsAt: Int? = nil, lottery: String? = nil, joined: Int? = nil, myShare: String? = nil, appointmentAt: Int? = nil) {
        self.endsAt = endsAt; self.lottery = lottery; self.joined = joined; self.myShare = myShare; self.appointmentAt = appointmentAt
    }
}

struct OOrder: Codable, Equatable, Identifiable, Hashable {
    var id: String
    var ref: String
    var invoiceId: String
    var createdAt: String
    var name: String
    var phone: String
    var notes: String
    var status: OStatus
    var total: Double
    var itemsTotal: Double
    var deliveryFee: Double
    var paid: Bool
    var address: OAddress
    /// The address's «إضافات» line, and the whole address when the order kept it as one line of text.
    var addressExtra: String
    var addressText: String
    var items: [OOrderItem]
    var splits: [OSplit]
    /// Absent from an older server.
    var live: OLiveMoment?
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        live = try? c.decode(OLiveMoment.self, forKey: .live)
        id = c.lenient(.id, ""); ref = c.lenient(.ref, ""); invoiceId = c.lenient(.invoiceId, ""); createdAt = c.lenient(.createdAt, ""); name = c.lenient(.name, "")
        phone = c.lenient(.phone, ""); notes = c.lenient(.notes, ""); addressExtra = c.lenient(.addressExtra, ""); addressText = c.lenient(.addressText, "")
        status = c.lenient(.status, OStatus())
        total = c.money(.total); itemsTotal = c.money(.itemsTotal); deliveryFee = c.money(.deliveryFee); paid = c.lenient(.paid, false)
        address = c.lenient(.address, OAddress()); items = c.lenient(.items, []); splits = c.lenient(.splits, [])
    }
    enum K: String, CodingKey { case id, ref, invoiceId, createdAt, name, phone, notes, status, total, itemsTotal, deliveryFee, paid, address, addressExtra, addressText, items, splits, live }
}

struct OTrackPayload: Codable, Equatable {
    var orders: [OOrder]
    init(orders: [OOrder] = []) { self.orders = orders }
    init(from decoder: Decoder) throws { let c = try decoder.container(keyedBy: K.self); orders = c.lenient(.orders, []) }
    enum K: String, CodingKey { case orders }
}

struct OTier: Codable, Equatable {
    var name: String
    var minPoints: Double
    var benefit: String
    init(name: String, minPoints: Double, benefit: String = "") { self.name = name; self.minPoints = minPoints; self.benefit = benefit }
    /// The settings call a tier by several names (`name`/`title`, `minPoints`/`points`/`from`, `benefit`/`description`): the page's own tolerance.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        let alt = try decoder.container(keyedBy: Alt.self)
        name = c.lenient(.name, alt.lenient(.title, ""))
        minPoints = c.money(.minPoints, alt.money(.points, alt.money(.from, 0)))
        benefit = c.lenient(.benefit, alt.lenient(.description, ""))
    }
    enum K: String, CodingKey { case name, minPoints, benefit }
    enum Alt: String, CodingKey { case title, points, from, description }
}

struct OSquad: Codable, Equatable {
    var name: String
    var rank: Int
    init(from decoder: Decoder) throws { let c = try decoder.container(keyedBy: K.self); name = c.lenient(.name, ""); rank = c.lenient(.rank, 0) }
    enum K: String, CodingKey { case name, rank }
}

struct OProfile: Codable, Equatable {
    var points: Int?
    var tiers: [OTier]
    var squad: OSquad?
    init(points: Int? = nil, tiers: [OTier] = [], squad: OSquad? = nil) { self.points = points; self.tiers = tiers; self.squad = squad }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        if let p = try? c.decode(Double.self, forKey: .points) { points = Int(p) } else { points = nil }
        tiers = c.lenient(.tiers, []); squad = try? c.decode(OSquad.self, forKey: .squad)
    }
    enum K: String, CodingKey { case points, tiers, squad }
}


/// iPhone Duo closed: the system sets the tab bar down the side, and the selected web tab then shows its
/// top capsule (`WebTabRail` in NativeShell.swift). Only positive evidence counts: a bar that is shown,
/// in a window, with a real size, and taller than it is wide. A hidden, detached, zero-sized or wide bar
/// is never "on the side", so an unknown state keeps the ordinary iPhone page (no extra band).
enum TabsSide {
    static func onSide(visible: Bool, inWindow: Bool, width: Double, height: Double) -> Bool {
        visible && inWindow && width > 0 && height > 0 && height > width
    }

    /// While the rail bar is shown the web view starts below it, never under it: a transparent bar still takes
    /// every tap across its frame. Hidden bar = the slot keeps the edges it asked for (unchanged).
    static func ignoresTop(requested: Bool, railShown: Bool) -> Bool { requested && !railShown }

    /// The one rule for `html[data-duo-rail]`: set only while the rail bar is shown, the web view sits in a
    /// top-level web tab (not «المزيد», split, the bare signed-out root or a native screen's web layer), and the
    /// person is signed in. Anything else clears it.
    static func railAttribute(barShown: Bool, webInRailedTab: Bool, signedIn: Bool) -> Bool {
        barShown && webInRailedTab && signedIn
    }

    /// The page's own hook (`html[data-duo-rail="1"]`): its CSS drops the Duo top-safe padding under it,
    /// so the gap below the bar is not doubled.
    static func railScript(_ shown: Bool) -> String {
        shown ? "document.documentElement.setAttribute('data-duo-rail','1')"
              : "document.documentElement.removeAttribute('data-duo-rail')"
    }
}

/// A request from outside the page (widget, Siri, Spotlight, Live Activity, a universal link) that the page accepted is
/// shown natively too: the tab it lands on is selected, even while «المزيد» is. Refused = nothing changes.
enum OrderReveal {
    /// The page's guarded action answered `true` (`act` in the page script); anything else is a refusal.
    static func accepted(_ result: Any?) -> Bool { (result as? Bool) == true }
    /// The tab a link's path lands on: «/track» → «طلباتي», «/» → the menu; anything else shows no tab.
    static func tab(forSitePath path: String) -> String? {
        let p = path.split(separator: "?", maxSplits: 1).first.map(String.init) ?? path
        if p == "/track" { return "track" }
        if p == "/" { return "menu" }
        return nil
    }
}
