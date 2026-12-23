import Foundation
import WebKit
import Capacitor

/// Keeps the payment pages inside the app without giving them the native bridge.
/// Every server.allowNavigation host gets the bridge, so the payment hosts are listed here instead
/// (plugins.PaymentPages.hosts): their pages load in the same web view, exactly as before, but cannot
/// call the app's native functions.
@objc(PaymentPagesPlugin)
final class PaymentPagesPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PaymentPagesPlugin"
    let jsName = "PaymentPages"
    let pluginMethods: [CAPPluginMethod] = []

    /// false = load it in the web view; nil = not a payment page, the usual rules decide.
    override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        let hosts = getConfig().getArray("hosts") as? [String] ?? []
        return Self.isPaymentPage(navigationAction.request.url, hosts: hosts) ? false : nil
    }

    static func isPaymentPage(_ url: URL?, hosts: [String]) -> Bool {
        guard let url, url.scheme?.lowercased() == "https", let name = url.host?.lowercased() else { return false }
        // "*.example.com" covers its subdomains only, like allowNavigation.
        return hosts.contains { $0.hasPrefix("*.") ? name.hasSuffix($0.dropFirst()) && name.count > $0.count - 1 : name == $0 }
    }
}
