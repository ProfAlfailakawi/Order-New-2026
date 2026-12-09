import AppIntents

// MARK: - App Intents: Shortcuts, Siri, Spotlight actions, widget buttons and controls
//
// Compiled into BOTH targets: the widget extension names these intents in its buttons and controls, and the system runs
// `perform()` in the app's process (`openAppWhenRun`), where it routes through `OrderCompanion.open` exactly as an
// `alturath://open/...` link does. Every intent here only OPENS a screen (the menu, the cart, an order's tracking page):
// none adds to the cart, places, submits, pays for, cancels or changes an order, and none speaks.

/// One of the person's own recent orders, as Shortcuts and Siri name it. Read from the reading the widget already has
/// (the keychain item shared with the extension): number, status words and dishes; never a name, phone, address or amount.
struct OrderEntity: AppEntity, Identifiable, Hashable {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = TypeDisplayRepresentation(name: "طلب")
    static let defaultQuery = OrderEntityQuery()

    /// The server's order id: stable across launches and devices.
    let id: String
    let ref: String
    let headline: String
    let detail: String

    init(_ s: OrderSummary) { id = s.id; ref = s.ref; headline = s.headline; detail = s.detail }

    var displayRepresentation: DisplayRepresentation {
        let title = ref.isEmpty ? headline : "#\(ref)"
        let subtitle = [ref.isEmpty ? "" : headline, detail].filter { !$0.isEmpty }.joined(separator: " · ")
        return DisplayRepresentation(title: "\(title)", subtitle: "\(subtitle)", image: .init(systemName: "shippingbox"))
    }
}

struct OrderEntityQuery: EntityStringQuery {
    init() {}
    func entities(for identifiers: [OrderEntity.ID]) async throws -> [OrderEntity] {
        guard let b = OrderShared.readBriefing() else { return [] }
        return identifiers.compactMap { b.order($0).map(OrderEntity.init) }
    }
    func entities(matching string: String) async throws -> [OrderEntity] {
        (OrderShared.readBriefing()?.orders(matching: string) ?? []).map(OrderEntity.init)
    }
    func suggestedEntities() async throws -> [OrderEntity] {
        (OrderShared.readBriefing()?.recent ?? []).map(OrderEntity.init)
    }
}

/// «تتبّع طلبي»: opens the tracking page of the order on its way (or the chosen one). Nothing is changed.
struct TrackOrderIntent: AppIntent {
    static let title: LocalizedStringResource = "تتبّع طلبي"
    static let description = IntentDescription("يفتح صفحة تتبّع طلبك الجاري، أو الطلب الذي تختاره من طلباتك.")
    static let openAppWhenRun: Bool = true
    /// iOS 26+: the declaration the system reads (`openAppWhenRun` above serves earlier versions).
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "الطلب") var order: OrderEntity?

    init() {}
    init(order: OrderEntity?) { self.order = order }

    static var parameterSummary: some ParameterSummary { Summary("تتبّع \(\.$order)") }

    func perform() async throws -> some IntentResult {
        let key = order?.id ?? OrderShared.readBriefing()?.orderID
        #if !ORDER_WIDGETS_EXTENSION
        await MainActor.run { OrderCompanion.shared.open("track", order: key) }
        #else
        _ = key
        #endif
        return .result()
    }
}

/// «افتح المنيو»: the menu, to start an order. It does not add anything to the cart.
struct OpenMenuIntent: AppIntent {
    static let title: LocalizedStringResource = "افتح المنيو"
    static let description = IntentDescription("يفتح منيو التراث.")
    static let openAppWhenRun: Bool = true
    /// iOS 26+: the declaration the system reads (`openAppWhenRun` above serves earlier versions).
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    func perform() async throws -> some IntentResult {
        #if !ORDER_WIDGETS_EXTENSION
        await MainActor.run { OrderCompanion.shared.open("menu") }
        #endif
        return .result()
    }
}

/// «افتح السلة»: the cart as it is. It never goes on to checkout or payment.
struct OpenCartIntent: AppIntent {
    static let title: LocalizedStringResource = "افتح السلة"
    static let description = IntentDescription("يفتح سلتك كما هي، بلا دفع ولا إرسال.")
    static let openAppWhenRun: Bool = true
    /// iOS 26+: the declaration the system reads (`openAppWhenRun` above serves earlier versions).
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    func perform() async throws -> some IntentResult {
        #if !ORDER_WIDGETS_EXTENSION
        await MainActor.run { OrderCompanion.shared.open("cart") }
        #endif
        return .result()
    }
}

/// «ابحث في المنيو»: the menu with the dish typed in its search field (the page's own smart search decides what matches).
/// The term is optional so Siri never has to ask for it aloud; without one the search field is focused.
struct SearchMenuIntent: AppIntent {
    static let title: LocalizedStringResource = "ابحث في المنيو"
    static let description = IntentDescription("يفتح المنيو ويبحث عن طبق.")
    static let openAppWhenRun: Bool = true
    /// iOS 26+: the declaration the system reads (`openAppWhenRun` above serves earlier versions).
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    @Parameter(title: "الطبق") var term: String?

    init() {}
    init(term: String?) { self.term = term }

    static var parameterSummary: some ParameterSummary { Summary("ابحث عن \(\.$term) في المنيو") }

    func perform() async throws -> some IntentResult {
        let t = term?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        #if !ORDER_WIDGETS_EXTENSION
        await MainActor.run {
            if t.isEmpty { OrderCompanion.shared.open("menu"); OrderNative.shared.searchTick += 1 }
            else { OrderCompanion.shared.open("menu", search: t) }
        }
        #else
        _ = t
        #endif
        return .result()
    }
}
