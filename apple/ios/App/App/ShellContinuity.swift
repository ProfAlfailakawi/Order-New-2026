import UIKit
import WebKit

/// Handoff: the page the person is on can be continued on their other device (or in Safari on the Mac).
/// Only the address travels (see KitContinuity.safeURL: same host, https, no query, route-like fragment); the
/// shared-payment pages (`/split/<order>`) name an order and never leave the device. No server, no App Group.
@MainActor
final class ShellContinuity {
    static let shared = ShellContinuity()
    private var observation: NSKeyValueObservation?
    private weak var watched: WKWebView?
    private var current: NSUserActivity?

    private var bundleID: String { Bundle.main.bundleIdentifier ?? "app" }
    private static let deny = ["token", "secret", "password", "code=", "/share/", "/s/", "/split/", "order_id", "payment"]

    /// Called whenever the page publishes to the shell (the web view exists by then).
    func pageChanged() {
        if let web = ShellModel.shared.bridge.webView, web !== watched {
            watched = web
            observation = web.observe(\.url, options: [.new]) { [weak self] _, _ in
                Task { @MainActor in self?.refresh() }
            }
        }
        refresh()
    }

    func refresh() {
        let model = ShellModel.shared
        guard model.signedIn, let web = model.bridge.webView else { stop(); return }
        let title = model.active.map { model.label(for: $0) } ?? ShellBrand.name
        guard let next = KitContinuity.activity(bundleID: bundleID, title: title, page: web.url, base: KitConfig.current.baseURL, deny: Self.deny) else { stop(); return }
        if current?.webpageURL == next.webpageURL, current?.title == next.title { return }
        current?.invalidate()
        current = next
        model.bridge.userActivity = next
        next.becomeCurrent()
    }

    func stop() {
        guard current != nil else { return }
        current?.invalidate()
        current = nil
        ShellModel.shared.bridge.userActivity = nil
    }

    /// The paths public/.well-known/apple-app-site-association sends to the app, and the query names each may carry:
    /// the diwaniya QR join (`/?code=`, `squadId`, `showSquads`) and an order to look up (`/track?order_id=`).
    /// Payment returns (`/api/…`, `?payment=`) and `/split/…` are excluded there, and `payment` is never carried here.
    static let universalLinkRoutes: [String: Set<String>] = [
        "/": ["code", "squadId", "showSquads"],
        "/track": ["order_id"],
    ]

    /// The person continued this app's page from another device, or tapped a link to the site elsewhere
    /// (universal link): open the same page once the shell is up.
    func continueActivity(_ activity: NSUserActivity) -> Bool {
        let base = KitConfig.current.baseURL
        guard let url = KitContinuity.incoming(activity, bundleID: bundleID, base: base, deny: Self.deny)
                ?? KitContinuity.universalLink(activity, base: base, routes: Self.universalLinkRoutes) else { return false }
        // Through the page's guarded `go` action, never a raw navigation: a payment gateway loads in this same web
        // view, and a link must not take the person away from it or from an open checkout.
        ShellModel.shared.openSitePath(url)
        return true
    }
}
