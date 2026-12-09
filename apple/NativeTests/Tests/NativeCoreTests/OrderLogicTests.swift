import XCTest
@testable import OrderLogic

private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
}

final class OrderLogicTests: XCTestCase {

    /// The Duo rail shows only on positive evidence that the tabs run down the side.
    func testTabsSideNeedsPositiveEvidence() {
        XCTAssertTrue(TabsSide.onSide(visible: true, inWindow: true, width: 80, height: 620))
        XCTAssertFalse(TabsSide.onSide(visible: true, inWindow: true, width: 390, height: 83), "bottom bar")
        XCTAssertFalse(TabsSide.onSide(visible: false, inWindow: true, width: 80, height: 620), "hidden bar")
        XCTAssertFalse(TabsSide.onSide(visible: true, inWindow: false, width: 80, height: 620), "bar not in a window")
        XCTAssertFalse(TabsSide.onSide(visible: true, inWindow: true, width: 0, height: 0), "not laid out yet")
        XCTAssertFalse(TabsSide.onSide(visible: true, inWindow: true, width: 0, height: 620), "zero width")
        XCTAssertFalse(TabsSide.onSide(visible: true, inWindow: true, width: 90, height: 90), "square: no evidence")
    }

    /// Rail shown: the page sits below the bar and is told so; rail hidden: nothing changes.
    func testDuoRailInsetsThePageAndMarksIt() {
        XCTAssertFalse(TabsSide.ignoresTop(requested: true, railShown: true), "never under the bar")
        XCTAssertTrue(TabsSide.ignoresTop(requested: true, railShown: false), "hidden bar: unchanged")
        XCTAssertFalse(TabsSide.ignoresTop(requested: false, railShown: false))
        XCTAssertEqual(TabsSide.railScript(true), "document.documentElement.setAttribute('data-duo-rail','1')")
        XCTAssertEqual(TabsSide.railScript(false), "document.documentElement.removeAttribute('data-duo-rail')")
    }

    /// An accepted outside request shows its tab natively; a refusal changes nothing.
    func testAcceptedOutsideRequestShowsItsTab() {
        XCTAssertTrue(OrderReveal.accepted(true))
        XCTAssertTrue(OrderReveal.accepted(NSNumber(value: true)))
        XCTAssertFalse(OrderReveal.accepted(false))
        XCTAssertFalse(OrderReveal.accepted(nil), "no page or no action")
        XCTAssertFalse(OrderReveal.accepted("true"))
        XCTAssertEqual(OrderReveal.tab(forSitePath: "/track?order_id=ORD-1"), "track")
        XCTAssertEqual(OrderReveal.tab(forSitePath: "/?code=AB12"), "menu")
        XCTAssertNil(OrderReveal.tab(forSitePath: "/split/abc"))
    }

    /// `data-duo-rail` has one owner: bar shown + web view in a top-level web tab + signed in, nothing less.
    func testDuoRailAttributeHasOneRule() {
        XCTAssertTrue(TabsSide.railAttribute(barShown: true, webInRailedTab: true, signedIn: true))
        XCTAssertFalse(TabsSide.railAttribute(barShown: false, webInRailedTab: true, signedIn: true), "bar hidden")
        XCTAssertFalse(TabsSide.railAttribute(barShown: true, webInRailedTab: false, signedIn: true), "«المزيد», split, bare or a native screen")
        XCTAssertFalse(TabsSide.railAttribute(barShown: true, webInRailedTab: true, signedIn: false), "signed out")
    }

    // MARK: Money, digits, text

    func testMoneyIsThreeDecimalsWesternDigits() {
        XCTAssertEqual(OMoney.amount(1.5), "1.500")
        XCTAssertEqual(OMoney.amount(0), "0.000")
        XCTAssertEqual(OMoney.amount(1234.5678), "1234.568")
        XCTAssertEqual(OMoney.format(2.25), "2.250 د.ك")
        XCTAssertEqual(OMoney.format(2.25, english: true), "2.250 KWD")
        XCTAssertEqual(OMoney.amount(.nan), "0.000")
    }

    func testDigitsAreWestern() {
        XCTAssertEqual(OText.latinDigits("٥٥٥١٢٣٤٥"), "55512345")
        XCTAssertEqual(OText.latinDigits("۵۵۵"), "555")
        XCTAssertEqual(OText.onlyDigits("+965 ٥٥٥-١٢٣٤٥"), "96555512345")
    }

    func testBidiIsolation() {
        XCTAssertEqual(OText.isolate(""), "")
        XCTAssertTrue(OText.isolate("Ahmed أحمد").hasPrefix("\u{2068}"))
        XCTAssertTrue(OText.isolate("x").hasSuffix("\u{2069}"))
    }

    func testSearchMatchesArabicVariants() {
        let p = OProduct(id: "1", name: "مجبوس دجاج", nameEn: "Chicken Machboos", price: 2, category: "الولائم")
        XCTAssertTrue(OText.matches(p, query: "مجبوس"))
        XCTAssertTrue(OText.matches(p, query: "دجاج مجبوس"))
        XCTAssertTrue(OText.matches(p, query: "machboos"))
        XCTAssertFalse(OText.matches(p, query: "سمك"))
        // a query like the web accepts: consecutive dots and slashes are only text
        XCTAssertFalse(OText.matches(p, query: "مجبوس..سمك"))
        XCTAssertTrue(OText.matches(p, query: "  "))
        XCTAssertTrue(OText.matches(OProduct(id: "2", name: "أرز", price: 1), query: "ارز"))
        XCTAssertTrue(OText.matches(OProduct(id: "3", name: "مقبلات ساخنة", price: 1, category: "المقبلات"), query: "ساخنه"))
    }

    // MARK: Phone

    func testKuwaitPhone() {
        XCTAssertTrue(OPhone.isValid("55512345"))
        XCTAssertTrue(OPhone.isValid("96555512345"))
        XCTAssertTrue(OPhone.isValid("0096555512345"))
        XCTAssertTrue(OPhone.isValid("٢٢٢٢٢٢٢٢"))
        XCTAssertFalse(OPhone.isValid("11111111"))
        XCTAssertFalse(OPhone.isValid("5551234"))
        XCTAssertFalse(OPhone.isValid(""))
        XCTAssertEqual(OPhone.clean("+965 5551 2345 99"), "96555512")
        XCTAssertEqual(OPhone.clean("٥٥٥١٢٣٤٥٦٧"), "55512345")
    }

    // MARK: Delivery form (same order of checks as the page)

    func testDeliveryChecksOrder() {
        var a = OAddress()
        let open = OStore()
        XCTAssertEqual(ODelivery.problem(phone: "5551", name: "", address: a, deliveryFee: 0, store: open), .phoneShort)
        XCTAssertEqual(ODelivery.problem(phone: "11111111", name: "", address: a, deliveryFee: 0, store: open), .phoneInvalid)
        XCTAssertEqual(ODelivery.problem(phone: "55512345", name: "", address: a, deliveryFee: -1, store: open), .region)
        XCTAssertEqual(ODelivery.problem(phone: "55512345", name: "", address: a, deliveryFee: 1, store: open), .address(["region", "block", "street", "building"]))
        a.region = "حولي"; a.block = "3"; a.street = "5"; a.building = "9"
        XCTAssertEqual(ODelivery.problem(phone: "55512345", name: " ", address: a, deliveryFee: 1, store: open), .name)
        XCTAssertEqual(ODelivery.problem(phone: "55512345", name: "سارة", address: a, deliveryFee: 1, store: OStore(isOpen: false, message: "مغلق")), .closed("مغلق"))
        XCTAssertNil(ODelivery.problem(phone: "55512345", name: "سارة", address: a, deliveryFee: 1, store: open))
    }

    func testAddressLine() {
        var a = OAddress(); a.region = "السالمية"; a.block = "5"; a.street = "12"; a.building = "20"; a.floor = "2"
        XCTAssertEqual(a.line(), "السالمية، قطعة 5، شارع 12، منزل 20، الدور 2")
        XCTAssertEqual(a.line(english: true), "السالمية, Block 5, St 12, House 20, Floor 2")
        XCTAssertEqual(OAddress().line(), "")
    }

    func testFreeDeliveryHint() {
        XCTAssertNil(OCheckout.freeDeliveryHint(itemsTotal: 1, threshold: 20))     // more than 5 away: silent
        XCTAssertNil(OCheckout.freeDeliveryHint(itemsTotal: 25, threshold: 20))
        XCTAssertNil(OCheckout.freeDeliveryHint(itemsTotal: 5, threshold: 0))
        // No area yet (delivery -1): the page's total is a dinar short; the line shows items - discount instead.
        XCTAssertEqual(OCheckout.shownTotal(items: 10, discount: 1, deliveryFee: -1, pageTotal: 8), 9, accuracy: 0.0001)
        XCTAssertEqual(OCheckout.shownTotal(items: 10, discount: 1, deliveryFee: 1.5, pageTotal: 10.5), 10.5, accuracy: 0.0001)
        XCTAssertEqual(OCheckout.shownTotal(items: 10, discount: 0, deliveryFee: 0, pageTotal: nil), 10, accuracy: 0.0001)
        let h = OCheckout.freeDeliveryHint(itemsTotal: 16, threshold: 20)
        XCTAssertEqual(h?.remaining ?? 0, 4, accuracy: 0.0001)
        XCTAssertEqual(h?.progress ?? 0, 0.8, accuracy: 0.0001)
    }

    // MARK: Decoding what the page sends

    func testMenuDecodesLeniently() throws {
        let json = """
        {"store":{"isOpen":false,"message":"مغلق"},"company":"التراث","categories":[{"name":"الولائم","count":2},{"count":1}],
         "products":[{"id":"a","name":"مجبوس","price":"2.5","options":["عادي"],"extras":[{"name":"لبن","price":0.25}],"hasAddons":true,"minOrderQty":0},
                     {"id":"b","name":"دقوس","price":1,"surprise":"x"}],"top":["a","zzz"]}
        """
        let m = try decode(OMenuPayload.self, json)
        XCTAssertFalse(m.store.isOpen)
        XCTAssertEqual(m.products.count, 2)
        XCTAssertEqual(m.products[0].price, 2.5)
        XCTAssertEqual(m.products[0].minOrderQty, 1)   // never below one
        XCTAssertFalse(m.products[0].isQuickAdd)
        XCTAssertTrue(m.products[1].isQuickAdd)
        XCTAssertEqual(OMenu.topProducts(m).map(\.id), ["a"])   // an id the menu does not hold is dropped
        // the encoded copy (the offline cache) reads back the same
        let again = try JSONDecoder().decode(OMenuPayload.self, from: JSONEncoder().encode(m))
        XCTAssertEqual(again, m)
    }

    func testSoldOutAndMarketPrice() throws {
        let json = """
        {"store":{"isOpen":true,"message":""},"categories":[],
         "products":[{"id":"a","name":"دقوس","price":1,"outOfStock":true},
                     {"id":"b","name":"سمك","price":0,"marketPrice":true},
                     {"id":"c","name":"هريس","price":0},
                     {"id":"d","name":"رز","price":1.5}],"top":[]}
        """
        let m = try decode(OMenuPayload.self, json)
        XCTAssertTrue(m.products[0].outOfStock)
        XCTAssertFalse(m.products[0].isQuickAdd)          // sold out never goes straight into the cart
        XCTAssertEqual(m.products.map(\.marketPrice), [false, true, true, false])
        XCTAssertEqual(m.products[1].priceLabel(english: false), "حسب سعر السوق")
        XCTAssertEqual(m.products[2].priceLabel(english: true), "Market price")
        XCTAssertEqual(m.products[3].priceLabel(english: false), "1.500 د.ك")
        XCTAssertTrue(m.products[3].isQuickAdd)
        // older cached menus without the flags still decode
        XCTAssertFalse(try decode(OProduct.self, #"{"id":"x","name":"y","price":2}"#).outOfStock)
        let again = try JSONDecoder().decode(OMenuPayload.self, from: JSONEncoder().encode(m))
        XCTAssertEqual(again, m)
    }

    func testSelectionViewDecodesAndRoundTrips() throws {
        let json = """
        {"state":{"quantity":3,"option":"حار","extras":["لبن"],"addonIds":["a1"],"addonQty":{"a1":2},"note":"بدون بصل"},"total":9.5,"unit":3.1667,"canAdd":false,
         "addons":[{"key":"a1","name":"رز","price":0.5,"required":true,"selected":true,"qty":2,"min":1,"max":9,"available":true},
                   {"key":"a2","name":"صوص","price":0.2,"available":false,"message":"متاحة عند طلب 3 أو أكثر","minProductQty":3}]}
        """
        let v = try decode(OSelectionView.self, json)
        XCTAssertEqual(v.state.quantity, 3)
        XCTAssertEqual(v.state.addonQty["a1"], 2)
        XCTAssertFalse(v.canAdd)
        XCTAssertEqual(v.addons[1].minProductQty, 3)
        XCTAssertFalse(v.addons[1].available)
        XCTAssertEqual(v.state.json["quantity"] as? Int, 3)
        XCTAssertEqual(try JSONDecoder().decode(OSelectionView.self, from: JSONEncoder().encode(v)), v)
    }

    func testCheckoutStateAndRegions() throws {
        let s = try decode(OCheckoutState.self, """
        {"phone":"55512345","name":"سارة","address":{"region":"حولي","block":"3"},"deliveryFee":-1,"itemsTotal":"6","total":6,"points":"120",
         "store":{"isOpen":true},"lastOrder":{"count":2,"total":7.5}}
        """)
        XCTAssertEqual(s.deliveryFee, -1)
        XCTAssertEqual(s.points, 120)
        XCTAssertEqual(s.address.region, "حولي")
        XCTAssertEqual(s.lastOrder?.count, 2)
        XCTAssertNil(s.promo)
        let r = try decode(ORegionsPayload.self, #"{"regions":[{"id":"1","name":"حولي","fee":1.5},{"id":2,"name":"السالمية","fee":"1"}],"freeDelivery":false}"#)
        XCTAssertEqual(r.regions.map(\.fee), [1.5, 1.0])
    }

    func testParityFieldsDecode() throws {
        let s = try decode(OCheckoutState.self, #"{"points":600,"expectedPoints":"12","tier":"الذهبية","locked":true,"name":"سارة"}"#)
        XCTAssertEqual(s.expectedPoints, 12)
        XCTAssertEqual(s.tier, "الذهبية")
        XCTAssertEqual(try decode(OCheckoutState.self, "{}").expectedPoints, 0)
        let m = try decode(OMenuPayload.self, #"{"legal":{"tradeName":"شركة مطعم التراث الكويتي","registration":"528876"}}"#)
        XCTAssertEqual(m.legal?.registration, "528876")
        XCTAssertNil(try decode(OMenuPayload.self, #"{"legal":{}}"#).legal)
        let o = try decode(OOrder.self, """
        {"id":"A","ref":"ORD-A","name":"سارة","phone":"55512345","notes":"بدون بصل","paid":true,"total":7.5,"itemsTotal":6,"deliveryFee":1.5,
         "address":{"region":"حولي","block":"3"},"addressExtra":"الباب الأخضر","items":[{"name":"مجبوس","qty":2,"total":6,"option":"حار"}]}
        """)
        XCTAssertEqual(o.notes, "بدون بصل")
        XCTAssertEqual(o.phone, "55512345")
        XCTAssertEqual(o.addressExtra, "الباب الأخضر")
        let invoice = OOrders.invoiceText(o)
        XCTAssertTrue(invoice.contains("ORD-A"))
        XCTAssertTrue(invoice.contains("2× مجبوس (حار): 6.000 د.ك"))
        XCTAssertTrue(invoice.contains("المجموع: 7.500 د.ك"))
        XCTAssertTrue(invoice.contains("مدفوع"))
        XCTAssertTrue(OOrders.invoiceText(o, english: true).contains("Total: 7.500 KWD"))
    }

    func testOrderDecodingAndSummary() throws {
        let t = try decode(OTrackPayload.self, """
        {"orders":[{"id":"ORD-1","ref":"ORD-0001","createdAt":"2026-12-01T10:00:00.000Z","status":{"text":"بانتظار الدفع","kind":"waiting","needsPayment":true,
          "steps":[{"key":"created","label":"تم إنشاء الطلب","state":"done"},{"key":"payment","label":"الدفع","state":"current","badge":"1/2"}]},
          "total":7.5,"items":[{"name":"مجبوس","qty":2,"total":5},{"name":"دقوس","qty":1,"total":1},{"name":"سلطة","qty":1,"total":1},{"name":"لبن","qty":1,"total":1}]},
          {"id":"ORD-2","createdAt":"2026-12-02T08:00:00Z","status":{"kind":"delivered"}},{"id":"ORD-3","createdAt":"bad"}]}
        """)
        XCTAssertEqual(t.orders.count, 3)
        XCTAssertTrue(t.orders[0].status.needsPayment)
        XCTAssertEqual(t.orders[0].status.steps[1].badge, "1/2")
        XCTAssertEqual(OOrders.summary(t.orders[0]), "مجبوس ×2، دقوس، سلطة +1")
        // newest first, undated last
        XCTAssertEqual(OOrders.sorted(t.orders).map(\.id), ["ORD-2", "ORD-1", "ORD-3"])
        XCTAssertTrue(OOrders.isActive(t.orders[0]))
        XCTAssertFalse(OOrders.isActive(t.orders[1]))
        XCTAssertFalse(OOrders.isActive(try decode(OOrder.self, #"{"id":"x","status":{"kind":"failed"}}"#)))
    }

    func testSavedAddressesAreDistinctNewestFirst() throws {
        let t = try decode(OTrackPayload.self, """
        {"orders":[{"id":"1","createdAt":"2026-12-01T10:00:00Z","address":{"region":"حولي","block":"3"}},
                   {"id":"2","createdAt":"2026-12-03T10:00:00Z","address":{"region":"السالمية","block":"5"}},
                   {"id":"3","createdAt":"2026-12-02T10:00:00Z","address":{"region":"حولي","block":"3"}},{"id":"4","address":{}}]}
        """)
        XCTAssertEqual(OOrders.addresses(t.orders), ["السالمية، قطعة 5", "حولي، قطعة 3"])
    }

    // MARK: Menu grouping

    func testMenuGroups() {
        let a = OProduct(id: "a", name: "أ", price: 1, category: "الولائم"), b = OProduct(id: "b", name: "ب", price: 1, category: "اللحوم")
        let c = OProduct(id: "c", name: "ج", price: 1, category: " "), d = OProduct(id: "d", name: "د", price: 1, category: "الولائم")
        let menu = OMenuPayload(categories: [OCategory(name: "الولائم", count: 2), OCategory(name: "اللحوم", count: 1)], products: [a, b, c, d])
        XCTAssertEqual(OMenu.groups(menu, category: nil, onlyIDs: nil).map(\.category), ["الولائم", "اللحوم", "عام"])
        XCTAssertEqual(OMenu.groups(menu, category: "اللحوم", onlyIDs: nil).flatMap(\.items).map(\.id), ["b"])
        // a search result keeps the page's ranking inside its group
        XCTAssertEqual(OMenu.groups(menu, category: nil, onlyIDs: ["d", "a"]).first?.items.map(\.id), ["d", "a"])
        XCTAssertTrue(OMenu.groups(menu, category: nil, onlyIDs: []).isEmpty)
    }

    // MARK: Loyalty

    func testLoyaltyFallbackTiers() {
        let low = OLoyalty.compute(points: 40, tiers: [])
        XCTAssertEqual(low.current.name, "البرونزية")
        XCTAssertEqual(low.next?.name, "الفضية")
        XCTAssertEqual(low.pointsToNext, 60)
        XCTAssertEqual(low.progress, 0.4, accuracy: 0.0001)
        let top = OLoyalty.compute(points: 5000, tiers: [])
        XCTAssertEqual(top.current.name, "الماسية")
        XCTAssertNil(top.next)
        XCTAssertEqual(top.progress, 1)
        XCTAssertEqual(OLoyalty.compute(points: -9, tiers: []).points, 0)
    }

    func testLoyaltyReadsTheSettingsOwnNames() throws {
        let tiers = try decode([OTier].self, #"[{"title":"ب","points":0},{"name":"ج","minPoints":"300","description":"خصم"},{"name":"أ","from":100}]"#)
        let l = OLoyalty.compute(points: 150, tiers: tiers)
        XCTAssertEqual(l.current.name, "أ")
        XCTAssertEqual(l.next?.name, "ج")
        XCTAssertEqual(l.next?.benefit, "خصم")
        XCTAssertEqual(OLoyalty.tone("الذهبية"), 2)
        XCTAssertEqual(OLoyalty.tone("Silver"), 1)
        XCTAssertEqual(OLoyalty.tone("شيء"), 4)
    }

    // MARK: Dates, page data

    func testDatesUseKuwaitTimeAndWesternDigits() {
        XCTAssertEqual(ODate.format("2026-12-01T10:00:00.000Z"), "01/12/2026 · 1:00 م")
        XCTAssertEqual(ODate.format("2026-12-01T10:00:00Z", english: true), "1 Dec 2026 · 1:00 PM")
        XCTAssertEqual(ODate.format("nonsense"), "")
    }

    func testPageDataAndScreens() {
        let d = OPageData(["v": 1, "account": "55512345", "locale": "en", "path": "/menu/?x=1", "cartCount": 3, "cartRev": 9, "storeOpen": false])
        XCTAssertEqual(d?.path, "menu")
        XCTAssertEqual(d?.cartCount, 3)
        XCTAssertEqual(d?.storeOpen, false)
        XCTAssertNil(OPageData(["v": 2]))
        XCTAssertNil(OPageData(nil))
        XCTAssertEqual(OScreen.screen(for: "/track"), .track)
        XCTAssertNil(OScreen.screen(for: "discover"))
        XCTAssertTrue(OScreen.isAtRoot(pagePath: "cart", destination: "/cart/"))
        XCTAssertFalse(OScreen.isAtRoot(pagePath: "", destination: "menu"))
        // Web-first: the menu and tracking are the web pages; only the cart keeps its native screen.
        XCTAssertFalse(OScreen.menu.isNativeContent)
        XCTAssertFalse(OScreen.track.isNativeContent)
        XCTAssertTrue(OScreen.cart.isNativeContent)
        XCTAssertTrue(OLang.supports("ar")); XCTAssertTrue(OLang.supports("en-US")); XCTAssertFalse(OLang.supports("fr"))
    }

    // MARK: Widget reading, links

    func testBriefingShowsTheActiveOrderAndNoPrivateField() throws {
        let t = try decode(OTrackPayload.self, #"""
        {"orders":[
          {"id":"A","ref":"1041","createdAt":"2026-12-01T10:00:00Z","name":"سارة","total":12.5,"address":{"area":"السالمية","street":"5"},
           "status":{"text":"تم التوصيل","kind":"delivered"},"items":[{"name":"مجبوس","qty":1}]},
          {"id":"B","ref":"1042","createdAt":"2026-12-02T10:00:00Z","name":"سارة","total":9,
           "status":{"text":"قيد التحضير","kind":"waiting"},"items":[{"name":"دقوس","qty":2},{"name":"سلطة","qty":1}]}]}
        """#)
        let b = try XCTUnwrap(OrderBriefing.make(from: t.orders, english: false, now: Date(timeIntervalSince1970: 1)))
        XCTAssertEqual(b.ref, "1042"); XCTAssertEqual(b.headline, "قيد التحضير"); XCTAssertEqual(b.active, 1)
        XCTAssertEqual(b.detail, "دقوس ×2، سلطة"); XCTAssertEqual(b.destination, "track")
        let json = String(decoding: try JSONEncoder().encode(b), as: UTF8.self)
        for secret in ["سارة", "السالمية", "12.5", "total", "phone", "address"] { XCTAssertFalse(json.contains(secret), secret) }
    }

    func testBriefingFallsBackToTheLastOrderAndToNothing() throws {
        let done = try decode(OTrackPayload.self, #"{"orders":[{"id":"A","ref":"7","status":{"kind":"delivered"}}]}"#)
        let b = try XCTUnwrap(OrderBriefing.make(from: done.orders, english: true))
        XCTAssertEqual(b.active, 0); XCTAssertEqual(b.headline, "Delivered")
        XCTAssertNil(OrderBriefing.make(from: [], english: false))
    }

    // MARK: App Intents, widget «تتبّع» and links

    func testBriefingNamesTheFocusOrderItsStepsAndRecentOrdersWithoutPrivateFields() throws {
        let t = try decode(OTrackPayload.self, #"""
        {"orders":[
          {"id":"A","ref":"1041","createdAt":"2026-12-01T10:00:00Z","name":"سارة","total":12.5,"address":{"area":"السالمية"},
           "status":{"text":"تم التوصيل","kind":"delivered"},"items":[{"name":"مجبوس","qty":1}]},
          {"id":"B","ref":"1042","createdAt":"2026-12-02T10:00:00Z","name":"سارة","total":9,
           "status":{"text":"قيد التحضير","kind":"waiting","steps":[{"label":"الدفع","state":"done"},{"label":"التحضير","state":"current"},{"label":"التوصيل","state":"pending"}]},
           "items":[{"name":"دقوس","qty":2}]}]}
        """#)
        let b = try XCTUnwrap(OrderBriefing.make(from: t.orders, english: false))
        XCTAssertEqual(b.orderID, "B"); XCTAssertEqual(b.stepLabel, "التحضير")
        XCTAssertEqual(b.stepsDone, 1); XCTAssertEqual(b.stepsTotal, 3)
        XCTAssertEqual(try XCTUnwrap(b.progress), 1.0 / 3.0, accuracy: 0.0001)
        XCTAssertEqual(b.recent?.map(\.id), ["B", "A"])
        XCTAssertEqual(b.recent?.map(\.active), [true, false])
        XCTAssertEqual(b.recent?.last?.headline, "تم التوصيل")
        let json = String(decoding: try JSONEncoder().encode(b), as: UTF8.self)
        for secret in ["سارة", "السالمية", "12.5", "total\"", "phone", "address"] { XCTAssertFalse(json.contains(secret), secret) }
    }

    func testOrderEntityLookupAndSearchUseOnlyTheRecentOrders() throws {
        let t = try decode(OTrackPayload.self, #"""
        {"orders":[{"id":"A","ref":"1041","createdAt":"2026-12-01T10:00:00Z","status":{"text":"تم التوصيل","kind":"delivered"},"items":[{"name":"مجبوس","qty":1}]},
                   {"id":"B","ref":"1042","createdAt":"2026-12-02T10:00:00Z","status":{"kind":"waiting"},"items":[{"name":"دقوس","qty":1}]}]}
        """#)
        let b = try XCTUnwrap(OrderBriefing.make(from: t.orders, english: false))
        XCTAssertEqual(b.order("A")?.ref, "1041")
        XCTAssertEqual(b.order("1042")?.id, "B")     // by number too (the Live Activity's link)
        XCTAssertNil(b.order("Z")); XCTAssertNil(b.order("  "))
        XCTAssertEqual(b.orders(matching: "مجبوس").map(\.id), ["A"])
        XCTAssertEqual(b.orders(matching: "1042").map(\.id), ["B"])
        XCTAssertEqual(b.orders(matching: "").count, 2)
        XCTAssertTrue(b.orders(matching: "بيتزا").isEmpty)
    }

    func testAnOlderSavedBriefingStillDecodes() throws {
        let old = #"{"updatedAt":1,"headline":"قيد التحضير","ref":"7","detail":"","kind":"waiting","active":1,"activeLabel":"طلب بالطريق","destination":"track","english":false}"#
        let d = JSONDecoder(); d.dateDecodingStrategy = .secondsSince1970
        let b = try d.decode(OrderBriefing.self, from: Data(old.utf8))
        XCTAssertNil(b.orderID); XCTAssertNil(b.progress); XCTAssertTrue(b.orders(matching: "").isEmpty)
    }

    func testLinksNameOnlyKnownDestinationsAndSafeOrderIDs() throws {
        let known = ["menu", "cart", "track"]
        XCTAssertEqual(OrderLink.url("track", item: "B-12_x").absoluteString, "alturath://open/track/B-12_x")
        XCTAssertEqual(OrderLink.url("track", item: "../pay").absoluteString, "alturath://open/track")
        XCTAssertEqual(OrderLink.url("track", item: nil).absoluteString, "alturath://open/track")
        let t = try XCTUnwrap(OrderLink.target(from: URL(string: "alturath://open/track/B-12")!, among: known))
        XCTAssertEqual(t.destination, "track"); XCTAssertEqual(t.item, "B-12")
        XCTAssertNil(try XCTUnwrap(OrderLink.target(from: URL(string: "alturath://open/menu/B-12")!, among: known)).item)
        XCTAssertNil(OrderLink.target(from: URL(string: "alturath://open/checkout")!, among: known))
        XCTAssertNil(OrderLink.target(from: URL(string: "alturath://open/track/a/b")!, among: known))
        XCTAssertNil(OrderLink.target(from: URL(string: "https://open/track")!, among: known))
        XCTAssertNil(OrderLink.safeItem(String(repeating: "a", count: 65)))
        XCTAssertNil(OrderLink.safeItem("طلب"))
        XCTAssertEqual(OrderLink.safeItem(" 1042 "), "1042")
    }

    // MARK: Live Activity

    func testLiveActivityFollowsTheOrderOnItsWayAndCarriesNoPrivateField() throws {
        let t = try decode(OTrackPayload.self, #"""
        {"orders":[
          {"id":"A","ref":"1041","createdAt":"2026-12-01T10:00:00Z","status":{"text":"تم التوصيل","kind":"delivered"}},
          {"id":"B","ref":"1042","createdAt":"2026-12-02T10:00:00Z","name":"سارة","total":9.75,"address":{"area":"السالمية"},
           "status":{"text":"قيد التحضير","kind":"waiting","steps":[{"key":"c","label":"تم إنشاء الطلب","state":"done"},{"key":"p","label":"الدفع","state":"done"},{"key":"k","label":"التحضير","state":"current"},{"key":"d","label":"التوصيل","state":"pending"}]},
           "items":[{"name":"دقوس","qty":2}]},
          {"id":"C","ref":"1043","createdAt":"2026-12-01T12:00:00Z","status":{"text":"بانتظار الحصص","kind":"qatya"}}]}
        """#)
        let live = try XCTUnwrap(OrderLiveBuild.active(t.orders, english: false))
        XCTAssertEqual(live.ref, "1042")
        XCTAssertEqual(live.state.headline, "قيد التحضير"); XCTAssertEqual(live.state.stepLabel, "التحضير")
        XCTAssertEqual(live.state.done, 2); XCTAssertEqual(live.state.total, 4); XCTAssertEqual(live.state.others, 1)
        XCTAssertEqual(live.state.progress, 0.5, accuracy: 0.001); XCTAssertFalse(live.state.isFinished)
        let json = String(decoding: try JSONEncoder().encode(live.state), as: UTF8.self)
        for secret in ["سارة", "السالمية", "9.75", "دقوس", "total\":9", "phone", "address"] { XCTAssertFalse(json.contains(secret), secret) }
    }

    func testLiveTokensAreKeptByOrderAndSurviveARelaunch() {
        let defaults = UserDefaults(suiteName: "order.tests.tokens")!
        defaults.removePersistentDomain(forName: "order.tests.tokens")
        var t = OrderLiveTokens()
        t.record(ref: "7", activityID: "A", token: "aa")
        t.record(ref: "8", activityID: "B", token: "bb")
        t.record(ref: "7", activityID: "C", token: "cc")   // a new activity for the same order replaces the old one
        t.record(ref: "", activityID: "D", token: "dd")    // incomplete entries are ignored
        t.save(defaults)
        var back = OrderLiveTokens.load(defaults)
        XCTAssertEqual(back, t)
        XCTAssertEqual(back.token(activityID: "C"), "cc")
        XCTAssertNil(back.token(activityID: "A"))
        XCTAssertEqual(Set(back.activityIDs), ["B", "C"])
        back.remove(activityID: "C"); back.remove(activityID: "B"); back.save(defaults)
        XCTAssertNil(defaults.data(forKey: OrderLiveTokens.defaultsKey))
        XCTAssertEqual(OrderLiveTokens.load(defaults), OrderLiveTokens())
    }

    func testLiveHideCoversOnlyTheHiddenOrder() {
        XCTAssertTrue(OrderLiveHide.isHidden(ref: "7", stored: "7"))
        XCTAssertFalse(OrderLiveHide.isHidden(ref: "8", stored: "7"))
        XCTAssertFalse(OrderLiveHide.isHidden(ref: "7", stored: nil))
        XCTAssertFalse(OrderLiveHide.isHidden(ref: "", stored: ""))
    }

    func testLiveActivityEndsWithTheOrdersLastWordAndNeverStartsForAnOldOne() throws {
        let t = try decode(OTrackPayload.self, #"""
        {"orders":[{"id":"A","ref":"7","status":{"text":"","kind":"delivered"}},{"id":"B","ref":"8","status":{"kind":"cancelled"}}]}
        """#)
        XCTAssertNil(OrderLiveBuild.active(t.orders, english: false))
        XCTAssertEqual(try XCTUnwrap(OrderLiveBuild.finished(ref: "7", in: t.orders, english: true)).headline, "Delivered")
        XCTAssertTrue(try XCTUnwrap(OrderLiveBuild.finished(ref: "8", in: t.orders, english: false)).isFinished)
        XCTAssertNil(OrderLiveBuild.finished(ref: "999", in: t.orders, english: false))
        // The page words a delivered order by its payment; the activity's last word is the delivery.
        let paidWords = try decode(OTrackPayload.self, #"{"orders":[{"id":"A","ref":"7","status":{"text":"تم الدفع بنجاح","kind":"delivered"}}]}"#)
        XCTAssertEqual(try XCTUnwrap(OrderLiveBuild.finished(ref: "7", in: paidWords.orders, english: false)).headline, "تم التوصيل")
        XCTAssertEqual(try XCTUnwrap(OrderLiveBuild.finished(ref: "7", in: paidWords.orders, english: true)).headline, "Delivered")
        let going = try decode(OTrackPayload.self, #"{"orders":[{"id":"B","ref":"8","status":{"kind":"waiting"}}]}"#)
        XCTAssertNil(OrderLiveBuild.finished(ref: "8", in: going.orders, english: false))
        XCTAssertEqual(OrderLiveState(headline: "", kind: "waiting", stepLabel: "", done: 0, total: 0, others: 0, english: false).progress, 0)
    }

    func testWidgetLinksNameOnlyKnownDestinations() {
        XCTAssertEqual(OrderLink.destination(from: URL(string: "alturath://open/track")!), "track")
        XCTAssertNil(OrderLink.destination(from: URL(string: "https://x.test/open/track")!))
        XCTAssertNil(OrderLink.destination(from: URL(string: "alturath://open/")!))
        XCTAssertEqual(OrderLink.allowed("track", among: ["menu", "cart", "track"]), "track")
        XCTAssertNil(OrderLink.allowed("payment", among: ["menu", "cart", "track"]))
    }

    // MARK: Live Activity token registration: retry policy on real HTTP statuses

    func testLiveRetryRejectsClientErrorsAndBacksOffOnPassingFailures() {
        for status in [400, 401, 403, 404, 422] {
            XCTAssertEqual(OrderLiveRetry.verdict(status: status, attempt: 1), .rejected, "\(status)")
        }
        // Passing failures: no answer, timeouts, throttling and server errors back off 1, 2, 4, 8, 16 s.
        // A spent rate-limit window is waited out, never retried quickly; the follower cap stops for good.
        for attempt in [1, 3, 99] {
            XCTAssertEqual(OrderLiveRetry.verdict(status: 429, attempt: attempt), .throttled)
            XCTAssertEqual(OrderLiveRetry.verdict(status: 409, attempt: attempt), .capped)
        }
        XCTAssertGreaterThanOrEqual(OrderLiveRetry.throttledCooldown, 10 * 60)
        for status in [nil, 408, 500, 502, 503, 504] as [Int?] {
            XCTAssertEqual(OrderLiveRetry.verdict(status: status, attempt: 1), .retry(after: 1))
            XCTAssertEqual(OrderLiveRetry.verdict(status: status, attempt: 3), .retry(after: 4))
            XCTAssertEqual(OrderLiveRetry.verdict(status: status, attempt: OrderLiveRetry.maxAttempts - 1), .retry(after: 16))
            // Never forever: the last attempt gives up.
            XCTAssertEqual(OrderLiveRetry.verdict(status: status, attempt: OrderLiveRetry.maxAttempts), .exhausted)
            XCTAssertEqual(OrderLiveRetry.verdict(status: status, attempt: 99), .exhausted)
        }
        XCTAssertLessThanOrEqual(OrderLiveRetry.maxDelay, 60)
    }
}

final class OrderLiveDismissalTests: XCTestCase {
    private func state(_ kind: String) -> OrderLiveState {
        OrderLiveState(headline: "", kind: kind, stepLabel: "", done: 0, total: 0, others: 0, english: false)
    }

    /// Matches the server's end push ("dismissal-date": 15 minutes after delivery, at once otherwise).
    func testCancelAndFailureLeaveAtOnceDeliveryLingers() {
        XCTAssertEqual(state("delivered").lingerAfterEnd, 15 * 60)
        XCTAssertEqual(state("cancelled").lingerAfterEnd, 0)
        XCTAssertEqual(state("failed").lingerAfterEnd, 0)
    }
}
