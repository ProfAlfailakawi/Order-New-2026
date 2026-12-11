import AppIntents

// MARK: - Control Center / Lock Screen control: «طلب جديد»
//
// Compiled into BOTH targets: the widget extension names the intent in its control, and the system runs
// `perform()` in the app's process (`openAppWhenRun`), where it routes to the menu exactly as an
// `alturath://open/menu` widget link does. A custom-scheme `OpenURLIntent` does not open the app from a control.
// It only opens the menu: it never creates, submits or pays for an order.

@available(iOS 18.0, *)
struct OpenNewOrderIntent: AppIntent {
    static let title: LocalizedStringResource = "طلب جديد"
    static let description = IntentDescription("يفتح المنيو لبدء طلب جديد.")
    static let openAppWhenRun: Bool = true
    /// iOS 26+: the declaration the system reads (`openAppWhenRun` above serves iOS 18–25).
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground(.immediate) }

    func perform() async throws -> some IntentResult {
        #if !ORDER_WIDGETS_EXTENSION
        await MainActor.run { _ = OrderCompanion.shared.handle(url: OrderLink.url("menu")) }
        #endif
        return .result()
    }
}

// MARK: - Live Activity button: «إخفاء»

/// Ends the order's Live Activity on this device, for the order it shows (the next order shows again). The app runs it;
/// the extension compiles an empty body. It never touches the order, the cart, a payment or the server's order record.
@available(iOS 17.0, *)
struct HideOrderLiveActivityIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "إخفاء تتبّع الطلب"
    static let description = IntentDescription("يخفي بطاقة تتبّع الطلب من شاشة القفل والجزيرة التفاعلية لهذا الطلب.")
    static let isDiscoverable = false

    /// The order the card is about: only its card goes.
    @Parameter(title: "رقم الطلب")
    var ref: String

    init() {}
    init(ref: String) { self.ref = ref }

    func perform() async throws -> some IntentResult {
        #if !ORDER_WIDGETS_EXTENSION && canImport(ActivityKit)
        await OrderLive.shared.hide(ref: ref)
        #endif
        return .result()
    }
}
