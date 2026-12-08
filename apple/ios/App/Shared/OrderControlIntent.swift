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

    func perform() async throws -> some IntentResult {
        #if !ORDER_WIDGETS_EXTENSION
        await MainActor.run { _ = OrderCompanion.shared.handle(url: OrderLink.url("menu")) }
        #endif
        return .result()
    }
}
