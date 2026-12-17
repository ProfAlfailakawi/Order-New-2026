import UIKit
import WidgetKit

/// Everything that lives outside the app's own screens: the widget's reading, Spotlight entries for what the person has
/// (their orders and the menu's dishes), and `alturath://open/<screen>` links. Home Screen quick actions and the destinations'
/// Spotlight entries stay with the shell (ShellModel). No audio, no speech, no payment: only what the screens already show.
@MainActor
final class OrderCompanion {
    static let shared = OrderCompanion()
    private var lastBriefing: OrderBriefing?
    private let widgetKey = GlanceEnrollment(source: GlanceSource<OrderGlance>.order, prefix: "order")
    private var indexedOrders: [KitSpotlight.Entry] = []
    private var indexedMenu: [String] = []
    private static let ordersDomain = "order.orders"
    private static let menuDomain = "order.menu"
    /// A Spotlight id is «<destination>#<what>»; only these destinations can be named.
    private static let destinations = ["menu", "cart", "track"]

    // MARK: A new reading of the person's own orders

    func update(orders: [OOrder], english: Bool, fresh: Bool = true) {
        // An empty list clears the widget and Spotlight as before, but never the Live Activity or its registration.
        guard let b = OrderBriefing.make(from: orders, english: english) else {
            forgetOrders(keepLiveActivity: true)
            // The server says this person has no orders: the widgets say so too. The key stays theirs.
            if fresh { GlanceSource<OrderGlance>.order.vault.set(.reading, nil); WidgetCenter.shared.reloadAllTimelines() }
            return
        }
        if OrderLiveBuild.canSync(orders: orders, fresh: fresh) { OrderLive.shared.sync(orders: orders, english: english) }
        OrderWatchLink.shared.update(orders: orders, english: english, fresh: fresh)
        updateWidgets(orders: orders, english: english, fresh: fresh)
        // The reading is replaced whole, never merged with another person's.
        var previous = lastBriefing
        previous?.updatedAt = b.updatedAt
        if previous != b {
            lastBriefing = b
            OrderShared.writeBriefing(b)
            WidgetCenter.shared.reloadAllTimelines()
        }
        indexOrders(orders, english: english)
    }

    /// The widgets' own reading now, and a key so they can renew it while the app is closed. The proof is the Live Activity's.
    private func updateWidgets(orders: [OOrder], english: Bool, fresh: Bool) {
        if let glance = OrderGlance.make(from: orders, english: english), GlanceSource<OrderGlance>.order.store(glance, fresh: fresh) {
            WidgetCenter.shared.reloadAllTimelines()
        }
        guard fresh, let proof = OrderLive.shared.widgetProof(orders: orders, english: english), let phone = proof["phone"] else { return }
        Task { if await widgetKey.enroll(owner: phone, proof: proof) { WidgetCenter.shared.reloadAllTimelines() } }
    }

    /// Another number, or nobody: the last person's widgets are emptied at once and their key withdrawn.
    func forgetWidgets() {
        GlanceSource<OrderGlance>.order.vault.set(.reading, nil)
        WidgetCenter.shared.reloadAllTimelines()
        Task { await widgetKey.withdraw(); WidgetCenter.shared.reloadAllTimelines() }
    }

    /// The server's silent refresh (iOS 17 to 25).
    func refreshWidgets() async -> Bool {
        guard case .reading? = await GlanceSource<OrderGlance>.order.refresh() else { return false }
        WidgetCenter.shared.reloadAllTimelines()
        return true
    }

    /// No phone number known (or a different one): nothing of the last person remains outside the app.
    func forgetOrders(keepLiveActivity: Bool = false) {
        if !keepLiveActivity {
            OrderLive.shared.forget(); OrderWatchLink.shared.signedOut()
            forgetWidgets()
        }
        guard lastBriefing != nil || !indexedOrders.isEmpty else { return }
        lastBriefing = nil
        OrderShared.clear()
        WidgetCenter.shared.reloadAllTimelines()
        KitSpotlight.clear(domain: Self.ordersDomain)
        indexedOrders = []
    }

    // MARK: Spotlight

    private func indexOrders(_ orders: [OOrder], english: Bool) {
        // Privacy: Spotlight is searchable from the lock screen, so an entry carries the order's number, its status words and its dishes,
        // never a name, a phone number, an address or an amount.
        let recent = OOrders.sorted(orders).prefix(8)
        let entries = recent.map { o -> KitSpotlight.Entry in
            let ref = o.ref.isEmpty ? o.invoiceId : o.ref
            let status = o.status.text.isEmpty ? OrderBriefing.fallback(kind: o.status.kind, english: english) : o.status.text
            return .init(id: "track#" + o.id, title: (english ? "Order #" : "طلب #") + ref, detail: [status, OOrders.summary(o, limit: 3)].filter { !$0.isEmpty }.joined(separator: " · "),
                         keywords: [ref, "طلباتي", "orders"])
        }
        guard entries != indexedOrders else { return }
        indexedOrders = entries
        KitSpotlight.replace(domain: Self.ordersDomain, appName: english ? "Alturath" : "التراث", entries: entries)
    }

    /// The menu's own dishes (names only, no prices), so «مجبوس» finds the app.
    func indexMenu(_ menu: OMenuPayload, english: Bool) {
        let pool = menu.products.filter { menu.top.contains($0.id) || $0.featured }
        let chosen = (pool.isEmpty ? Array(menu.products.prefix(30)) : Array(pool.prefix(40)))
        let entries = chosen.map { p in
            KitSpotlight.Entry(id: "menu#" + p.id, title: english && !p.nameEn.isEmpty ? p.nameEn : p.name,
                               detail: english ? "Alturath menu" : "منيو التراث", keywords: [p.name, p.nameEn].filter { !$0.isEmpty })
        }
        let ids = entries.map(\.id)
        guard ids != indexedMenu else { return }
        indexedMenu = ids
        KitSpotlight.replace(domain: Self.menuDomain, appName: english ? "Alturath" : "التراث", entries: entries)
    }

    /// `track#<order>` opens «طلباتي»; `menu#<dish>` opens the menu with that dish searched; a bare destination opens it.
    func route(spotlightID id: String) -> Bool {
        let parts = id.split(separator: "#", maxSplits: 1).map(String.init)
        guard let dest = parts.first, Self.destinations.contains(dest) else { return false }
        let dish = dest == "menu" && parts.count == 2 ? OrderData.shared.menu.value?.products.first(where: { $0.id == parts[1] })?.name : nil
        open(dest, order: dest == "track" && parts.count == 2 ? parts[1] : nil, search: dish)
        return true
    }

    /// The one way in for links, Spotlight and App Intents: a destination, and for «track» the order to open.
    /// It only navigates: it never adds to the cart, submits, pays for or changes an order.
    func open(_ destination: String, order: String? = nil, search: String? = nil) {
        guard Self.destinations.contains(destination) else { return }
        // Web-first (menu, tracking): the seed goes to the page itself; a native screen reads it as before.
        if destination == "track", let order, let safe = OrderLink.safeItem(order) {
            if OScreen.track.isNativeContent { OrderNative.shared.trackOrderSeed = safe }
            else { ShellModel.shared.openTrackedOrder(safe); return }
        }
        if destination == "menu", let term = search?.trimmingCharacters(in: .whitespacesAndNewlines), !term.isEmpty {
            if OScreen.menu.isNativeContent { OrderNative.shared.searchSeed = String(term.prefix(60)) }
            else { ShellModel.shared.seedMenuSearch(String(term.prefix(60))) }
        }
        // A web tab is asked of the page, which refuses while a checkout or payment is open (a malformed order id or a
        // bare «طلباتي» lands here too); a native screen is selected as before.
        if OScreen.screen(for: destination)?.isNativeContent == true { ShellModel.shared.open(destination) }
        else { ShellModel.shared.openFromIntent(destination) }
    }

    // MARK: Links

    /// `alturath://open/<id>[/<order>]` (widgets, Live Activity): opens a destination. Unknown ids are ignored.
    func handle(url: URL) -> Bool {
        guard url.scheme == OrderLink.scheme else { return false }
        // «اتصل» on the Live Activity: the system asks the person before dialling.
        if url.host == "open", url.lastPathComponent == "call" {
            if let number = OrderLive.shared.contactNumber, let tel = URL(string: "tel:" + number) { UIApplication.shared.open(tel) }
            return true
        }
        if let t = OrderLink.target(from: url, among: Self.destinations) { open(t.destination, order: t.item) }
        return true
    }
}
