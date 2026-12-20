import SwiftUI
import Combine
import UIKit
import WebKit
import TipKit
import CoreSpotlight
import UniformTypeIdentifiers

// MARK: - Native shell (SwiftUI) around مطبخ التراث's web screens (generated from shellkit)
//
// The app keeps ONE Capacitor web view (MainViewController): passkeys, print,
// downloads, links and the Duo geometry bridge all live on it and keep working
// unchanged. The SwiftUI shell only adds native chrome for a signed-in teacher:
//   · compact width (iPhone, Duo closed): TabView with the system tab bar;
//   · regular width (iPad, Mac, Duo open):  NavigationSplitView with a sidebar.
// The single web view moves into whichever container is on screen.
//
// The shell never decides what a person may open. It reads the destinations the
// web app itself renders for the signed-in teacher (its dock) and, when one is
// chosen, presses that same web control. Roles, routes and rules stay in the web
// app and the server. A student (and anyone signed out) sees the page bare, as
// before: no native chrome around an exam.

struct ShellNavItem: Identifiable, Hashable {
    let id: String
    let label: String
    let badge: Int
    /// SF Symbol chosen by the web app for this destination.
    var symbol: String = "square.grid.2x2"
    /// The web app asks for this destination in the iPhone tab bar (at most four).
    var tab: Bool = false
    /// Section title in «المزيد» and the sidebar.
    var group: String = ""
}

struct ShellRequest: Equatable {
    let id: String
    let at = Date()
}

/// Where the web view currently sits; the page's stylesheet hides the web
/// controls the native chrome replaces in that position.
enum ShellPlacement: String {
    case bare = ""        // signed out, student, loading: the page as it is today
    case tabs             // root of an iPhone tab
    case stack            // pushed from «المزيد», under a native navigation bar
    case split            // detail column of the split view
}

enum ShellBrand {
    static let name = "مطبخ التراث"
    static let mark = "ت"
    static let primary = Color(red: 0.051, green: 0.227, blue: 0.133)
    static let deep = Color(red: 0.059, green: 0.094, blue: 0.075)
    static let menuID = "com.dralfailakawi.alturath.go"
}

@MainActor
final class ShellModel: ObservableObject {
    static let shared = ShellModel()

    let bridge = MainViewController()

    /// Every destination of the teacher's dock, in the web's order, «الرئيسية» first.
    @Published private(set) var destinations: [ShellNavItem] = []
    @Published private(set) var active: String?
    /// The web dock offers quick search (admin teachers).
    @Published private(set) var canSearch = false
    @Published var pageReady = false
    /// iPhone Duo closed: the system sets the tabs down the side (set by the web slot from the real tab bar).
    /// Web-first tab roots read it to keep the rail's top capsule there, and only there.
    @Published var tabsOnSide = false
    /// iPhone Duo open: the app draws its own rail (`DuoRailShell`), so no system tab bar is expected.
    @Published var customRail = false
    /// The Duo-closed rail bar is on screen above the selected web tab (set by `WebTabRail`).
    @Published private(set) var duoRailShown = false
    /// The web view is hosted by a top-level web tab's slot and is the page on screen (set by `WebSlotController`).
    @Published private(set) var webInRailedTab = false
    private var railApplied = false
    /// The single owner of `html[data-duo-rail]` (`TabsSide.railAttribute`); the slot's top edge follows it too.
    var duoRailActive: Bool { TabsSide.railAttribute(barShown: duoRailShown, webInRailedTab: webInRailedTab, signedIn: signedIn) }
    func setDuoRail(_ on: Bool) {
        if duoRailShown != on { duoRailShown = on }
        syncDuoRail()
    }
    func noteWebHost(railed: Bool) {
        if webInRailedTab != railed { webInRailedTab = railed }
        syncDuoRail()
    }
    /// The tabs went away (split, signed out): the hook never outlives them.
    func clearDuoRail() {
        if duoRailShown { duoRailShown = false }
        syncDuoRail()
    }
    private func syncDuoRail() {
        let on = duoRailActive
        guard on != railApplied else { return }
        railApplied = on
        run(TabsSide.railScript(on))
    }
    /// iPad, Mac and Duo open: the split shell's sidebar is on screen. Its list already has the theme picker and its
    /// toolbar already has search, so the page drops its own theme control (html[data-split-sidebar], STYLE) and a
    /// native screen's toolbar drops its search (ShellRailButtons): no control twice. Re-applied on every «ready».
    @Published var splitSidebar = false { didSet { if splitSidebar != oldValue { pushSplitSidebar() } } }
    func pushSplitSidebar() {
        run(splitSidebar ? "document.documentElement.setAttribute('data-split-sidebar','1')"
                         : "document.documentElement.removeAttribute('data-split-sidebar')")
    }
    /// iPhone Duo open, sidebar away: the shell's title bar is on screen, so the tracking page drops its own header.
    var duoBarShown = false { didSet { if duoBarShown != oldValue { pushDuoBar() } } }
    func pushDuoBar() {
        run(duoBarShown ? "document.documentElement.setAttribute('data-duo-bar','1')"
                        : "document.documentElement.removeAttribute('data-duo-bar')")
    }
    /// The page's theme choice ("auto" | "light" | "dark"), mirrored so the native picker shows the truth.
    @Published private(set) var themePref = "auto"
    @Published var request: ShellRequest?

    /// Signed in as a teacher = the web app renders its dock. Before that the page is shown bare.
    var signedIn: Bool { !destinations.isEmpty }

    /// The iPhone tab bar: the destinations the web app marks as tabs (at most four); the rest live under «المزيد».
    var tabs: [ShellNavItem] { Array(destinations.filter(\.tab).prefix(4)) }
    var moreItems: [ShellNavItem] { let t = Set(tabs.map(\.id)); return destinations.filter { !t.contains($0.id) } }
    /// Destinations grouped as the web app groups them, in order.
    func grouped(_ list: [ShellNavItem]) -> [(title: String, items: [ShellNavItem])] {
        var out: [(title: String, items: [ShellNavItem])] = []
        for item in list {
            if let i = out.firstIndex(where: { $0.title == item.group }) { out[i].items.append(item) }
            else { out.append((item.group, [item])) }
        }
        return out
    }

    func label(for id: String) -> String {
        if id == ShellScript.accountID { return "الحساب والإعدادات" }
        if id == ShellScript.lockScreenID { return OrderNative.shared.english ? "Lock Screen" : "شاشة القفل" }
        if id == ShellScript.searchID { return "بحث سريع" }
        return destinations.first { $0.id == id }?.label ?? ShellBrand.name
    }

    var placement: ShellPlacement = .bare {
        didSet { if placement != oldValue { pushPlacement() } }
    }

    private var pending: [() -> Void] = []

    // MARK: Web → native

    func receive(_ body: Any) {
        guard let dict = body as? [String: Any] else { return }
        if (dict["kind"] as? String) == "ready" {
            if !pageReady { pageReady = true }
            // A loaded page starts without the hook: give it again, under the same rule.
            if duoRailActive { run(TabsSide.railScript(true)) }
            if splitSidebar { pushSplitSidebar() }
            if duoBarShown { pushDuoBar() }
            #if DEBUG
            ShellDebug.readyHook(signedIn: signedIn)
            #endif
            return
        }
        OrderNative.shared.receive(dict["data"])
        let wasSignedIn = signedIn
        let list: [ShellNavItem] = (dict["dock"] as? [[String: Any]] ?? []).compactMap { d in
            guard let id = d["id"] as? String, !id.isEmpty else { return nil }
            return ShellNavItem(id: id, label: (d["label"] as? String) ?? id, badge: (d["badge"] as? Int) ?? 0,
                                symbol: (d["symbol"] as? String) ?? "square.grid.2x2",
                                tab: (d["tab"] as? Bool) ?? false, group: (d["group"] as? String) ?? "")
        }
        applyTheme(dict["themePref"] as? String)
        ShellContinuity.shared.pageChanged()
        ShellNotifications.shared.installIfNeeded()
        let search = (dict["search"] as? Bool) ?? false
        if search != canSearch { canSearch = search }
        if list.map(\.id) != destinations.map(\.id) || search != canSearch {
            DispatchQueue.main.async { UIMenuSystem.main.setNeedsRebuild() }
        }
        if list != destinations { destinations = list; publishSystemEntries(list) }
        let a = dict["active"] as? String
        if a != active { active = a }
        if wasSignedIn && !signedIn { clearDuoRail() }  // signed out: the bare root never keeps the hook
        if !wasSignedIn && signedIn {
            pageReady = true
            let queue = pending
            pending = []
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { queue.forEach { $0() } }
        }
    }

    // MARK: System entry points — Home Screen quick actions and Spotlight
    //
    // Only the destinations the page already published for the signed-in account. Signing out
    // publishes none, which clears both, so nothing of one account is left for the next.
    private static let spotlightDomain = "shell.destinations"
    private func publishSystemEntries(_ list: [ShellNavItem]) {
        let available = list.filter(\.tab) + list.filter { !$0.tab }
        let titles = ["قائمة الطعام", "تتبع طلبي", "السلة", "إعادة الطلب"]
        let first = titles.compactMap { title in available.first { $0.label == title } }
        let ordered = first + available.filter { item in !first.contains { $0.id == item.id } }
        UIApplication.shared.shortcutItems = ordered.prefix(4).map {
            UIApplicationShortcutItem(type: "shell.open", localizedTitle: $0.label, localizedSubtitle: nil,
                                      icon: UIApplicationShortcutIcon(systemImageName: $0.symbol),
                                      userInfo: ["id": $0.id as NSString])
        }
        let items = ordered.map { d -> CSSearchableItem in
            let a = CSSearchableItemAttributeSet(contentType: .content)
            a.title = d.label
            a.contentDescription = ShellBrand.name
            a.keywords = [d.label, ShellBrand.name]
            return CSSearchableItem(uniqueIdentifier: "shell:" + d.id, domainIdentifier: Self.spotlightDomain, attributeSet: a)
        }
        let index = CSSearchableIndex.default()
        index.deleteSearchableItems(withDomainIdentifiers: [Self.spotlightDomain]) { _ in
            if !items.isEmpty { index.indexSearchableItems(items, completionHandler: nil) }
        }
    }

    /// A Home Screen quick action: opens its destination once the page is signed in.
    static func handle(shortcut: UIApplicationShortcutItem) -> Bool {
        guard shortcut.type == "shell.open", let id = shortcut.userInfo?["id"] as? String else { return false }
        // A web tab is asked of the page (it refuses while a checkout or payment is open); a native one is selected.
        if OScreen.screen(for: id)?.isNativeContent == false { shared.openFromIntent(id) } else { shared.open(id) }
        return true
    }

    /// A Spotlight result (a destination, a dish, one of the person's orders), or a page continued from another device (Handoff).
    static func handle(activity: NSUserActivity) -> Bool {
        if OrderWatchLink.open(activity: activity) { return true }
        if let id = KitSpotlight.routeID(from: activity) { return OrderCompanion.shared.route(spotlightID: id) }
        return ShellContinuity.shared.continueActivity(activity)
    }

    /// The page's theme choice (account menu): «فاتح» is the default, «تلقائي» follows the
    /// device. The native bars follow it so they never disagree with the page. Under
    /// «تلقائي» the window stays unspecified, so the page's prefers-color-scheme keeps tracking.
    private var appliedThemePref = ""
    private func applyTheme(_ pref: String?) {
        let p = pref ?? "auto"
        let style: UIUserInterfaceStyle = p == "dark" ? .dark : p == "auto" ? .unspecified : .light
        let windows = bridge.viewIfLoaded?.window?.windowScene?.windows ?? []
        guard p != appliedThemePref || windows.contains(where: { $0.overrideUserInterfaceStyle != style }) else { return }
        appliedThemePref = p
        if themePref != p { themePref = p }
        for w in windows { w.overrideUserInterfaceStyle = style }
    }

    /// The native picker's choice: the page owns the preference (it is the one stored and shared with the site),
    /// so the choice goes there and comes back through the next message, which also restyles the native bars.
    func setTheme(_ pref: String) {
        guard ["auto", "light", "dark"].contains(pref) else { return }
        run("window.__nativeShell && window.__nativeShell.theme(\(Self.quote(pref)))")
        applyTheme(pref)
    }

    // MARK: Native → web

    func openDestination(_ id: String) {
        if id == ShellScript.accountID { run("window.__nativeShell && window.__nativeShell.account()") }
        else if id == ShellScript.searchID { openSearch() }
        else {
            OrderNative.shared.expect(id)
            run("window.__nativeShell && window.__nativeShell.dock(\(Self.quote(id)))")
        }
        if id != ShellScript.searchID { DuoTabLoading.shared.track(bridge.webView) }
    }
    func openSearch() {
        // The native menu has its own search field: focus that one instead of opening the page's.
        if OrderNative.shared.showsNative(for: active) == .menu { OrderNative.shared.searchTick += 1; return }
        guard !canSearch else { run("window.__nativeShell && window.__nativeShell.search()"); return }
        // Tracking and «المزيد» have no search of their own: the menu's, on the menu tab.
        reveal = ShellRequest(id: "menu")
        openDestination("menu")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
            self?.run("window.__nativeShell && window.__nativeShell.search()")
        }
    }

    /// Web-first menu: a search from Siri, Spotlight or a link is handed to the page's own search field
    /// (`order-search-seed` in src/pages/CustomerSite.tsx). Set before the tab opens, so a menu that mounts reads it too.
    func seedMenuSearch(_ term: String) {
        whenSignedIn { self.run("window.__orderSearchSeed=\(Self.quote(term));window.dispatchEvent(new Event('order-search-seed'))") }
    }

    /// Web-first «طلباتي»: one of the person's own orders (widget, Siri, Spotlight, Live Activity) is handed to the
    /// page's own `track` action (src/native/orderNav.ts). Nothing navigates from here: the page script refuses any
    /// origin but the store's own and the payment pages, and the page refuses while its cart or checkout is open.
    func openTrackedOrder(_ id: String) {
        whenSignedIn { self.ask("window.__nativeShell && window.__nativeShell.track(\(Self.quote(id)))", thenShow: "track") }
    }

    /// A universal link or Handoff to one of the store's own pages. Handed to the page's guarded `go` action: the page
    /// script refuses another origin (a payment gateway), `/split/` and `?payment=`, and the page refuses while its
    /// cart, checkout or payment is open. Never a navigation from here.
    func openSitePath(_ url: URL) {
        let base = KitConfig.current.baseURL
        guard url.host == base.host else { return }
        var path = url.path.isEmpty ? "/" : url.path
        if let q = url.query, !q.isEmpty { path += "?" + q }
        let tab = OrderReveal.tab(forSitePath: path)
        whenSignedIn { self.ask("window.__nativeShell && window.__nativeShell.go(\(Self.quote(path)))", thenShow: tab) }
    }

    /// A destination asked for by Siri, Spotlight or a widget (not a tap): the page opens it only when no checkout
    /// or payment is open (`intent` in src/native/orderNav.ts); once it accepts, the tab is shown natively too.
    func openFromIntent(_ id: String) {
        whenSignedIn { self.ask("window.__nativeShell && window.__nativeShell.intent(\(Self.quote(id)))", thenShow: id) }
    }

    /// A tab to show natively because the page accepted a request from outside (widget, Siri, Spotlight, Live Activity,
    /// a link). Unlike `request` it never asks the page to navigate again, and it is honoured while «المزيد» is selected.
    @Published var reveal: ShellRequest?

    /// Runs a guarded page action; only when the page answers `true` (accepted) is the target tab shown.
    private func ask(_ js: String, thenShow tab: String?) {
        bridge.webView?.evaluateJavaScript(js) { result, _ in
            guard OrderReveal.accepted(result), let tab else { return }
            Task { @MainActor in
                ShellModel.shared.reveal = ShellRequest(id: tab)
                DuoTabLoading.shared.track(ShellModel.shared.bridge.webView)
            }
        }
    }

    /// A destination asked for from outside the page (menu bar, ⌘ shortcut). Selected as a tap would be.
    func open(_ id: String) { whenSignedIn { self.request = ShellRequest(id: id) } }

    func whenSignedIn(_ action: @escaping () -> Void) {
        if signedIn { action() } else { pending.append(action) }
    }

    func pushPlacement() {
        ShellScript.placement = placement
        run("window.__nativeShell && window.__nativeShell.place(\(Self.quote(placement.rawValue)))")
    }

    private func run(_ js: String) {
        bridge.webView?.evaluateJavaScript(js, completionHandler: nil)
    }
    func runPage(_ js: String) { run(js) }

    static func quote(_ s: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [s])) ?? Data("[\"\"]".utf8)
        let arr = String(decoding: data, as: UTF8.self)
        return String(arr.dropFirst().dropLast())
    }
}

// MARK: - The page script (read the web's own dock; press its own controls)

enum ShellScript {
    static let handlerName = "nativeShell"
    static let moreID = "__more"
    static let accountID = "__account"
    /// Native only: the page never hears of it.
    static let lockScreenID = "__lockscreen"
    static let searchID = "__search"
    /// Read at document start so a reload keeps the right chrome hidden.
    static var placement: ShellPlacement = .bare
    private static var handler: Handler?

    /// The store's own origin (server.url in the bundled capacitor.config.json). Empty when unknown, and then the
    /// page script opens no order at all: an action from outside never runs on a page that is not the store's.
    static let appOrigin: String = {
        guard let path = Bundle.main.path(forResource: "capacitor.config", ofType: "json"),
              let data = try? Data(contentsOf: URL(fileURLWithPath: path)),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let server = obj["server"] as? [String: Any], let raw = server["url"] as? String,
              let url = URL(string: raw), let scheme = url.scheme, let host = url.host else { return "" }
        return "\(scheme)://\(host)" + (url.port.map { ":\($0)" } ?? "")
    }()
    private static func jsString(_ s: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [s])) ?? Data("[\"\"]".utf8)
        return String(String(decoding: data, as: UTF8.self).dropFirst().dropLast())
    }

    static func install(on webView: WKWebView) {
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: handlerName)
        let h = Handler()
        handler = h
        controller.add(h, name: handlerName)
        let js = source.replacingOccurrences(of: "__PLACEMENT__", with: placement.rawValue)
            .replacingOccurrences(of: "__APP_ORIGIN__", with: jsString(appOrigin))
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // The first document may already be loading: run once now as well (idempotent).
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    private final class Handler: NSObject, WKScriptMessageHandler {
        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame else { return }
            let body = message.body
            Task { @MainActor in ShellModel.shared.receive(body) }
        }
    }

    // CSS: only hides the web dock the native chrome now provides, and only while
    // the page is inside the native shell (html[data-native-shell]).
    private static let source = #"""
    (function () {
      if (window.__nativeShell) return;
      var MH = window.webkit && window.webkit.messageHandlers;
      if (!MH || !MH.nativeShell) return;
      var root = document.documentElement;
      var APP_ORIGIN = __APP_ORIGIN__;
      // The web app publishes its own destinations (src/native/nativeNav.ts):
      //   window.__nativeNav = { items:[{id,label,badge,symbol,tab,group}], active, themePref, search }
      //   window.__nativeNavActions = { open(id), account(), search() }
      // and fires 'native-nav' whenever they change. Signed out (or a role that gets no
      // native chrome) = no items: the page is shown bare.
      // A selector that starts with '[' is one more attribute of <html> itself: with the split shell's sidebar on
      // screen (data-split-sidebar) its «المظهر» picker stands in for the page's theme control.
      var STYLE = [".ord-head-actions", ".order-welcome-replay",
                   "[data-native-shell=\"split\"][data-split-sidebar] .theme-pref",
                   // iPhone Duo: the native title («طلباتي») stands in for the tracking page's header; its way back
                   // to the menu is the tab bar, or the menu button of the title bar.
                   "[data-duo-rail] .track-signature > header",
                   "[data-native-shell=\"split\"][data-duo-bar] .track-signature > header"];
      function ensureStyle() {
        if (document.getElementById('native-shell-style')) return;
        var s = document.createElement('style');
        s.id = 'native-shell-style';
        s.textContent = STYLE.map(function (sel) { return 'html' + (sel.charAt(0) === '[' ? '' : '[data-native-shell] ') + sel + '{display:none!important}'; }).join('\n');
        (document.head || root).appendChild(s);
      }
      function place(p) {
        if (p) root.setAttribute('data-native-shell', p); else root.removeAttribute('data-native-shell');
        try { window.dispatchEvent(new CustomEvent('native-shell-place', { detail: p || '' })); } catch (e) {}
        schedule();
      }
      function read() {
        var n = window.__nativeNav || {};
        var items = Array.isArray(n.items) ? n.items : [];
        return { dock: items.map(function (i) { return { id: String(i.id), label: String(i.label || i.id), badge: Number(i.badge) || 0,
                   symbol: String(i.symbol || 'square.grid.2x2'), tab: !!i.tab, group: String(i.group || '') }; }),
                 active: items.length ? (n.active || null) : null,
                 themePref: n.themePref || null, search: !!n.search,
                 data: window.__nativeData || null };
      }
      var last = '', timer = 0;
      function send() {
        timer = 0;
        var json = JSON.stringify(read());
        if (json === last) return;
        last = json;
        post(JSON.parse(json));
      }
      function schedule() { if (!timer) timer = setTimeout(send, 80); }
      window.addEventListener('native-data', schedule);
      function post(msg) { try { MH.nativeShell.postMessage(msg); } catch (e) {} }
      function watchReady() {
        var tries = 0;
        (function look() {
          var r = document.getElementById('root') || document.body;
          if (r && r.firstElementChild && r.textContent.trim().length > 0) {
            requestAnimationFrame(function () { requestAnimationFrame(function () { post({ kind: 'ready' }); }); });
            return;
          }
          if (++tries < 300) setTimeout(look, 100); else post({ kind: 'ready' });
        })();
      }
      // true when the page has the action and accepted it (track/go/intent return true; the others nothing).
      function act(name, arg) { var a = window.__nativeNavActions; if (a && typeof a[name] === 'function') { var r = a[name](arg); schedule(); return r === true; } return false; }
      window.__nativeShell = {
        place: place,
        dock: function (id) { act('open', id); },
        search: function () { act('search'); },
        account: function () { act('account'); },
        theme: function (p) { act('theme', p); },
        // One of the person's orders, from a widget, Siri, Spotlight or a Live Activity. Only on the store's own
        // pages and never on a payment page (the split-payment page, or a return that still carries ?payment=):
        // the page's own action then refuses while the cart or checkout is open (src/native/orderNav.ts).
        track: function (id) {
          if (!APP_ORIGIN || location.origin !== APP_ORIGIN) return false;
          if (/^\/split\//.test(location.pathname) || /[?&]payment=/.test(location.search)) return false;
          return act('track', String(id || '').slice(0, 64));
        },
        // A universal link or Handoff: the same guards, and only a path on this store.
        go: function (path) {
          path = String(path || '');
          if (path.charAt(0) !== '/' || path.charAt(1) === '/') return false;
          if (!APP_ORIGIN || location.origin !== APP_ORIGIN) return false;
          if (/^\/split\//.test(location.pathname) || /[?&]payment=/.test(location.search)) return false;
          return act('go', path.slice(0, 512));
        },
        // Siri, Spotlight or a widget asking for a tab: the same guards; the page refuses during checkout.
        intent: function (id) {
          if (!APP_ORIGIN || location.origin !== APP_ORIGIN) return false;
          if (/^\/split\//.test(location.pathname) || /[?&]payment=/.test(location.search)) return false;
          return act('intent', String(id || '').slice(0, 64));
        },
        refresh: function () { last = ''; schedule(); }
      };
      function start() {
        ensureStyle();
        place('__PLACEMENT__');
        window.addEventListener('native-nav', schedule);
        window.addEventListener('storage', schedule);
        schedule();
        watchReady();
      }
      if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
    })();
    """#
}

// MARK: - The slot that hosts the single web view

/// A container that takes the shared web view when it appears on screen.
final class WebSlotController: UIViewController {
    var placement: ShellPlacement = .bare
    var railed = false
    /// iPhone tabs: the page ends above the glass tab bar, so no web control sits under it.
    var stopsAtBottomBar = false
    private var bottom: NSLayoutConstraint?
    private var bottomIsOverBar = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "ShellBackground") ?? .systemBackground
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        adopt()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        adopt()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        noteTabsSide()
        // Safety net: a slot that is on screen while the web view is nowhere takes it.
        let web = ShellModel.shared.bridge
        if view.window != nil, web.viewIfLoaded?.window == nil { adopt() }
        pinBottom()
        // A fold or a sidebar can change the page's width without a window transition reaching
        // this slot (half-open iPhone Duo kept a squeezed home page). Any real size change of
        // the web view tells the page to lay out again.
        if web.parent === self {
            let size = web.view.bounds.size
            if size.width > 0, size != lastWebSize {
                lastWebSize = size
                relayoutPage()
            }
        }
    }
    private var lastWebSize: CGSize = .zero

    /// Where the tabs are right now: down the side (iPhone Duo closed) only on positive evidence
    /// (`TabsSide.onSide`); no bar, a hidden one or one not laid out yet is not "side".
    private func noteTabsSide() {
        guard stopsAtBottomBar, view.window != nil, !ShellModel.shared.customRail else { return }
        var side = false
        if let bar = tabBarController?.tabBar {
            let frame = bar.convert(bar.bounds, to: view)
            side = TabsSide.onSide(visible: !bar.isHidden && bar.alpha > 0.01, inWindow: bar.window != nil,
                                   width: Double(frame.width), height: Double(frame.height))
        }
        if ShellModel.shared.tabsOnSide != side { DispatchQueue.main.async { ShellModel.shared.tabsOnSide = side } }
    }

    /// The page stops above the tab bar only while that bar runs along the bottom. When the
    /// system sets the tabs down the side (iPhone Duo closed), the page reaches the bottom edge.
    private var bottomOverBar: Bool {
        guard stopsAtBottomBar, let bar = tabBarController?.tabBar, !bar.isHidden, bar.window != nil else { return false }
        let frame = bar.convert(bar.bounds, to: view)
        return frame.width > frame.height && frame.minY > view.bounds.midY
    }

    private func pinBottom() {
        let web = ShellModel.shared.bridge
        guard web.parent === self, let current = bottom else { return }
        let overBar = bottomOverBar
        if overBar == bottomIsOverBar { return }
        current.isActive = false
        let b = web.view.bottomAnchor.constraint(equalTo: overBar ? view.safeAreaLayoutGuide.bottomAnchor : view.bottomAnchor)
        b.isActive = true
        bottom = b
        bottomIsOverBar = overBar
    }

    func adopt() {
        let model = ShellModel.shared
        let web = model.bridge
        model.placement = placement
        // Wherever the web view goes, the rail hook follows (cleared in «المزيد», split, bare, under a native screen).
        let railed = self.railed
        DispatchQueue.main.async { model.noteWebHost(railed: railed) }
        #if DEBUG
        NSLog("[NativeShell] adopt placement=%@ already=%d", placement.rawValue, web.parent === self ? 1 : 0)
        #endif
        guard web.parent !== self else { return }
        if web.parent != nil {
            web.willMove(toParent: nil)
            web.view.removeFromSuperview()
            web.removeFromParent()
        }
        addChild(web)
        web.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web.view)
        let bottomAnchor = stopsAtBottomBar ? view.safeAreaLayoutGuide.bottomAnchor : view.bottomAnchor
        let b = web.view.bottomAnchor.constraint(equalTo: bottomAnchor)
        bottom = b
        bottomIsOverBar = stopsAtBottomBar
        NSLayoutConstraint.activate([
            // Inside the shell the page starts under the status bar, never behind it: the web
            // header has no safe-area padding of its own. Signed out, the page is shown as before.
            web.view.topAnchor.constraint(equalTo: placement == .bare ? view.topAnchor : view.safeAreaLayoutGuide.topAnchor),
            web.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            b
        ])
        web.didMove(toParent: self)
        relayoutPage()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.relayoutPage() }
    }

    /// A page that measured itself while the web view was elsewhere (another slot, another
    /// screen of a foldable) can keep that layout: tell it, the way a window resize would.
    private func relayoutPage() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self, ShellModel.shared.bridge.parent === self else { return }
            guard let webView = ShellModel.shared.bridge.webView else { return }
            webView.setNeedsLayout()
            webView.layoutIfNeeded()
            webView.evaluateJavaScript("window.dispatchEvent(new Event('resize'))", completionHandler: nil)
        }
    }
}

struct WebSlot: UIViewControllerRepresentable {
    var placement: ShellPlacement
    var stopsAtBottomBar = false
    /// A top-level web tab's slot with the page on screen (the only place `data-duo-rail` may be set).
    var railed = false

    func makeUIViewController(context: Context) -> WebSlotController {
        let c = WebSlotController()
        c.placement = placement
        c.stopsAtBottomBar = stopsAtBottomBar
        c.railed = railed
        return c
    }

    func updateUIViewController(_ c: WebSlotController, context: Context) {
        if c.railed != railed {
            c.railed = railed
            if ShellModel.shared.bridge.parent === c {
                let on = railed
                DispatchQueue.main.async { ShellModel.shared.noteWebHost(railed: on) }
            }
        }
        if c.placement != placement || c.stopsAtBottomBar != stopsAtBottomBar {
            c.placement = placement
            c.stopsAtBottomBar = stopsAtBottomBar
            if c.view.window != nil {
                // Re-pin with the new placement.
                let web = ShellModel.shared.bridge
                if web.parent === c {
                    web.willMove(toParent: nil); web.view.removeFromSuperview(); web.removeFromParent()
                }
                c.adopt()
            }
        }
    }
}


// MARK: - Icons for the web's destinations (visual only; unknown ones get a neutral glyph)

@MainActor
enum ShellSymbols {
    static func symbol(for id: String) -> String {
        switch id {
        case ShellScript.searchID: return "magnifyingglass"
        case ShellScript.moreID: return "ellipsis.circle"
        case ShellScript.accountID: return "person.crop.circle"
        case ShellScript.lockScreenID: return "lock.iphone"
        default: return ShellModel.shared.destinations.first { $0.id == id }?.symbol ?? "square.grid.2x2"
        }
    }
}

// MARK: - SwiftUI root

struct ShellRoot: View {
    @ObservedObject var model: ShellModel
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var curtain = true
    @ObservedObject private var native = OrderNative.shared

    var body: some View {
        ZStack {
            Group {
                if !model.signedIn {
                    WebSlot(placement: .bare).ignoresSafeArea()
                } else if sizeClass == .regular && UIDevice.current.userInterfaceIdiom != .phone {
                    SplitShell(model: model)
                } else {
                    // iPhone: Duo open (regular width) gets the same rail as Duo closed, drawn by the app.
                    TabsShell(model: model, railMode: sizeClass == .regular)
                        .onDisappear { model.clearDuoRail() }
                }
            }
            if curtain {
                LaunchCurtain()
                    .transition(.asymmetric(insertion: .identity,
                                            removal: reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 1.08))))
                    .zIndex(1)
            }
        }
        .onReceive(model.$pageReady) { ready in if ready { lift(after: 0.35) } }
        .duoTypeCap()
        .onAppear { lift(after: 15) }   // never hold the page hostage
        .tint(Color("ShellAccent"))
        .environment(\.layoutDirection, native.english ? .leftToRight : .rightToLeft)
        .environment(\.locale, Locale(identifier: native.english ? "en" : "ar"))
    }

    private func lift(after delay: Double) {
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            guard curtain else { return }
            if reduceMotion { withAnimation(.easeOut(duration: 0.2)) { curtain = false } }   // Reduce Motion: a plain fade, no scale or spring
            else { withAnimation(.spring(response: 0.6, dampingFraction: 0.9)) { curtain = false } }
        }
    }
}

/// Holds the OS launch frame until the page has drawn, then lifts away (no second splash).
struct LaunchCurtain: View {
    // The same flat frame the OS already shows from LaunchScreen.storyboard, so the only
    // splash the person sees is the web one. No re-drawn letter, no second logo.
    var body: some View {
        // The picture is drawn INSIDE a layout-neutral frame. A bare `scaledToFill` image reports
        // its filled size (the splash is square, so a screen-high width), which made the ZStack of
        // ShellRoot wider than the window while the curtain was up: the page was laid out and
        // clipped at that wider width, then jumped into place when the curtain lifted.
        Color.clear
            .overlay { Image("Splash").resizable().scaledToFill() }
            .clipped()
            .ignoresSafeArea()
            .accessibilityHidden(true)
    }
}

private func selectionHaptic() {
    UISelectionFeedbackGenerator().selectionChanged()
}

/// The web slot's safe-area edges. While the Duo-closed rail bar is shown the page never runs under the top edge,
/// so it starts below the bar (`TabsSide.ignoresTop`); otherwise the slot keeps the edges it asked for.
struct WebSlotEdges: ViewModifier {
    let edges: Edge.Set
    @ObservedObject private var shell = ShellModel.shared
    func body(content: Content) -> some View {
        var e = edges
        if !shell.customRail, !TabsSide.ignoresTop(requested: e.contains(.top), railShown: shell.duoRailActive) { e.remove(.top) }
        return content.ignoresSafeArea(edges: e)
    }
}

/// iPhone (and Duo closed): the system tab bar.
/// Web-first tab roots (owner, Dec 9 2026): the page fills the tab. On iPhone Duo closed (tabs down the side) the rail's
/// top capsule stays, exactly where a native screen's toolbar used to put it; everywhere else the bar stays hidden, so
/// nothing native sits over the page and there is no second header.
struct WebTabRail<Buttons: View>: ViewModifier {
    let active: Bool
    /// Read again on every change of the shell: the bar shows only when at least one button will be drawn,
    /// so a person with nothing for the capsule (no search, the bell already a tab) gets no empty band.
    let hasButtons: @MainActor () -> Bool
    let buttons: () -> Buttons
    /// The screen's own title, for a page whose web header is hidden on the rail (empty = none).
    let title: String
    @ObservedObject private var shell = ShellModel.shared
    init(active: Bool = true, title: String = "", hasButtons: @escaping @MainActor () -> Bool = { true }, @ViewBuilder buttons: @escaping () -> Buttons) {
        self.active = active; self.title = title; self.hasButtons = hasButtons; self.buttons = buttons
    }

    func body(content: Content) -> some View {
        if active && !shell.customRail {
            let show = shell.tabsOnSide && hasButtons()
            NavigationStack {
                content
                    .navigationTitle(show ? title : "")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        if show { ToolbarItemGroup(placement: .primaryAction) { buttons() } }
                    }
                    .toolbar(show ? .visible : .hidden, for: .navigationBar)
                    .toolbarBackground(.hidden, for: .navigationBar)
            }
            .onAppear { shell.setDuoRail(show) }
            .onChange(of: show) { on in shell.setDuoRail(on) }
        } else {
            content
                .onAppear { if !shell.customRail { shell.setDuoRail(false) } }
        }
    }
}

struct TabsShell: View {
    @ObservedObject var model: ShellModel
    /// iPhone Duo open: the same rail as closed, drawn by the app (rules v1.1).
    var railMode = false
    @State private var selection = ""
    @State private var morePath: [String] = []

    var body: some View {
        Group { if railMode { railBody } else { tabView } }
        .onDisappear { if railMode { model.customRail = false; model.clearDuoRail() } }
        .onChange(of: railMode) { on in
            model.customRail = on
            if on { model.tabsOnSide = false; model.setDuoRail(true) } else { model.clearDuoRail() }
        }
        .onAppear {
            model.customRail = railMode
            if railMode { model.tabsOnSide = false; model.setDuoRail(true) }
            if selection.isEmpty { selection = model.tabs.first?.id ?? "" }; follow(model.active)
        }
        .onReceive(model.$active) { follow($0) }
        // The page accepted a request from outside: show its tab, even from «المزيد», without navigating again.
        .onReceive(model.$reveal) { r in
            guard let r, model.tabs.contains(where: { $0.id == r.id }) else { return }
            if selection == ShellScript.moreID { morePath = [] }
            if selection != r.id { selection = r.id }
        }
        .onReceive(model.$request) { r in
            guard let r else { return }
            if model.tabs.contains(where: { $0.id == r.id }) {
                if selection == r.id { model.openDestination(r.id) } else { choose(r.id) }
            } else {
                selection = ShellScript.moreID
                morePath = [r.id]
            }
        }
    }

    private var railTabs: [DuoRailTab] {
        model.tabs.map { DuoRailTab(id: $0.id, symbol: ShellSymbols.symbol(for: $0.id), label: $0.label, badge: $0.badge) }
            + [DuoRailTab(id: ShellScript.moreID, symbol: ShellSymbols.symbol(for: ShellScript.moreID), label: "المزيد",
                          badge: model.moreItems.reduce(0) { $0 + $1.badge })]
    }

    private var railBody: some View {
        DuoRailShell(tabs: railTabs, selection: selection, select: { choose($0) }) {
            // One page on screen: the app has a single web view that moves into the slot being shown.
            if selection == ShellScript.moreID {
                MoreView(model: model, path: $morePath)
            } else if !selection.isEmpty {
                OrderContent(model: model, id: selection, placement: .tabs, stopsAtBottomBar: true).id(selection)
            }
        } commands: {
            DuoRailMenu(destination: selection == ShellScript.moreID ? nil : selection)
            ShellRailButtons(inRail: true)
        }
    }

    private var tabView: some View {
        TabView(selection: Binding(get: { selection }, set: choose)) {
            ForEach(model.tabs) { item in
                OrderContent(model: model, id: item.id, placement: .tabs, stopsAtBottomBar: true)
                    .tabItem { Label(item.label, systemImage: ShellSymbols.symbol(for: item.id)) }
                    .tag(item.id)
                    .badge(item.badge)
            }
            MoreView(model: model, path: $morePath)
                .tabItem { Label("المزيد", systemImage: ShellSymbols.symbol(for: ShellScript.moreID)) }
                .tag(ShellScript.moreID)
                .badge(model.moreItems.reduce(0) { $0 + $1.badge })
        }
    }

    private func choose(_ new: String) {
        if new == selection {
            if new == ShellScript.moreID { morePath = [] }   // re-tap: back to the list
            return
        }
        selection = new
        selectionHaptic()
        if new == ShellScript.moreID { morePath = [] } else { model.openDestination(new) }
    }

    /// The page moved on its own (a card, a link): the tab follows, without navigating again.
    private func follow(_ active: String?) {
        guard let active, selection != ShellScript.moreID, active != selection,
              model.tabs.contains(where: { $0.id == active }) else { return }
        selection = active
    }
}

/// «المظهر»: تلقائي / نهاري / ليلي. The same three choices as the site's theme control; the page stores the choice.
struct ShellThemePicker: View {
    @ObservedObject var model: ShellModel
    @ObservedObject private var native = OrderNative.shared
    var body: some View {
        Picker(native.english ? "Appearance" : "المظهر", selection: Binding(get: { model.themePref }, set: { selectionHaptic(); model.setTheme($0) })) {
            Text(native.english ? "Auto" : "تلقائي").tag("auto")
            Text(native.english ? "Light" : "نهاري").tag("light")
            Text(native.english ? "Dark" : "ليلي").tag("dark")
        }
        .pickerStyle(.segmented)
    }
}

/// «المزيد»: the rest of the teacher's destinations, search, and the account.
struct MoreView: View {
    @ObservedObject var model: ShellModel
    @Binding var path: [String]

    var body: some View {
        NavigationStack(path: $path) {
            List {
                // The first-use hint is an ordinary row at the top of this list: it never covers the menu, the cart,
                // checkout, payment, tracking, a bar or the tab bar.
                AppQuickAccessTipRow()
                ForEach(model.grouped(model.moreItems), id: \.title) { g in
                    Section(g.title) {
                        ForEach(g.items) { item in
                            NavigationLink(value: item.id) { ShellRow(item: item) }
                        }
                    }
                }
                // On the Duo rail the capsule owns search.
                if model.canSearch && !model.tabsOnSide && !model.customRail {
                    Section {
                        NavigationLink(value: ShellScript.searchID) {
                            ShellRow(item: ShellNavItem(id: ShellScript.searchID, label: "بحث سريع", badge: 0))
                        }
                    }
                }
                Section { ShellThemePicker(model: model) }
                if OrderLockScreenPage.available {
                    Section {
                        NavigationLink(value: ShellScript.lockScreenID) {
                            ShellRow(item: ShellNavItem(id: ShellScript.lockScreenID, label: model.label(for: ShellScript.lockScreenID), badge: 0))
                        }
                    }
                }
                Section {
                    NavigationLink(value: ShellScript.accountID) {
                        ShellRow(item: ShellNavItem(id: ShellScript.accountID, label: "الحساب والإعدادات", badge: 0), neutral: true)
                    }
                } footer: {
                    Text("السمة والحساب وتسجيل الخروج — كما في قائمة الحساب في الموقع.")
                }
                // The site's legal pages (static files on the same host), opened in Safari.
                Section {
                    Link(destination: KitConfig.current.baseURL.appendingPathComponent("terms.html")) {
                        Label("شروط الاستخدام", systemImage: "doc.text")
                    }
                    Link(destination: KitConfig.current.baseURL.appendingPathComponent("privacy-policy.html")) {
                        Label("سياسة الخصوصية", systemImage: "hand.raised")
                    }
                }
            }
            .navigationTitle("المزيد")
            .navigationBarTitleDisplayMode(model.tabsOnSide ? .inline : .automatic)
            .toolbar {
                if model.tabsOnSide {
                    ToolbarItemGroup(placement: .primaryAction) {
                        DuoRailMenu(destination: nil)
                        ShellRailButtons()
                    }
                }
            }
            // Shown once (MaxDisplayCount 1), and done for good once the list has been seen. onAppear also
            // covers an app that reopens with «المزيد» already selected, where no tab change fires.
            .onAppear { AppQuickAccessTipRow.markSeen() }
            .onDisappear { AppQuickAccessTipRow.done() }
            .navigationDestination(for: String.self) { id in
                if id == ShellScript.lockScreenID { OrderLockScreenPage() } else {
                OrderContent(model: model, id: id, placement: .stack, stopsAtBottomBar: true, embedded: true)
                    .navigationTitle(model.label(for: id))
                    .navigationBarTitleDisplayMode(.inline)
                    .onAppear {
                        selectionHaptic()
                        // The account sheet and search open over the page the teacher was on.
                        model.openDestination(id)
                    }
                    // A new screen asked for while another is pushed is a new view, so it opens too.
                    .id(id)
                }
            }
        }
    }
}

struct ShellRow: View {
    let item: ShellNavItem
    var neutral = false
    var body: some View {
        HStack(spacing: 12) {
            IconTile(symbol: ShellSymbols.symbol(for: item.id), neutral: neutral)
            Text(item.label)
            Spacer(minLength: 8)
            if item.badge > 0 {
                Text(item.badge > 99 ? "99+" : "\(item.badge)")
                    .font(.caption.weight(.semibold).monospacedDigit())
                    .padding(.horizontal, 7).padding(.vertical, 2)
                    .background(Capsule().fill(Color.accentColor))
                    .foregroundStyle(.white)
                    .accessibilityLabel("\(item.badge) جديدة")
            }
        }
    }
}

/// iPad, Mac and Duo open: a sidebar with every destination.
struct SplitShell: View {
    @ObservedObject var model: ShellModel
    @ObservedObject private var native = OrderNative.shared
    @State private var visibility: NavigationSplitViewVisibility = .all
    @State private var hingeSidebarWidth: CGFloat?
    @State private var width: CGFloat = 0
    /// «شاشة القفل» is the app's own page: it takes the detail column without asking the web page to move.
    @State private var showsLockScreen = false

    /// Too narrow for the sidebar and the page side by side (an iPad in portrait, a narrow
    /// Stage Manager window): the sidebar slides over the page, so it gives the page back once
    /// a destination is chosen. A hinge always keeps both columns. 900: an 11" iPad in portrait
    /// (834) slides the sidebar over; an iPhone Duo opened flat (951) keeps both columns.
    private var overlaysPage: Bool { Self.overlays(width: width, hinge: hingeSidebarWidth) }
    private static func overlays(width: CGFloat, hinge: CGFloat?) -> Bool { width > 0 && width < 900 && hinge == nil }

    var body: some View {
        NavigationSplitView(columnVisibility: $visibility) {
            List(selection: Binding(get: { showsLockScreen ? ShellScript.lockScreenID : model.active }, set: choose)) {
                ForEach(model.grouped(model.destinations), id: \.title) { g in
                    Section(g.title) {
                        ForEach(g.items) { item in ShellRow(item: item).tag(Optional(item.id)) }
                    }
                }
                Section { ShellThemePicker(model: model) }
                Section {
                    if OrderLockScreenPage.available {
                        ShellRow(item: ShellNavItem(id: ShellScript.lockScreenID, label: model.label(for: ShellScript.lockScreenID), badge: 0))
                            .tag(Optional(ShellScript.lockScreenID))
                    }
                    ShellRow(item: ShellNavItem(id: ShellScript.accountID, label: "الحساب والإعدادات", badge: 0), neutral: true)
                        .tag(Optional(ShellScript.accountID))
                }
            }
            .navigationTitle(ShellBrand.name)
            .toolbar {
                if model.canSearch {
                    ToolbarItem(placement: .primaryAction) {
                        Button { model.openSearch() } label: { Image(systemName: "magnifyingglass") }
                            .accessibilityLabel("بحث سريع")
                    }
                }
            }
            .navigationSplitViewColumnWidth(min: 240, ideal: hingeSidebarWidth ?? 280, max: max(340, hingeSidebarWidth ?? 0))
        } detail: {
            if showsLockScreen {
                NavigationStack { OrderLockScreenPage() }
                    .onAppear { model.duoBarShown = false }
            } else {
                // Top and bottom, plus a thin screen-edge side: the sidebar reports itself as a wide side
                // safe area, so the page still stops at it rather than run underneath (SplitDetailEdges).
                GeometryReader { g in
                    OrderContent(model: model, id: model.active ?? "", placement: .split, ignoredEdges: SplitDetailEdges.ignored(g.safeAreaInsets))
                }
                    .duoMenuBar(shown: barShown, title: model.label(for: model.active ?? "menu"),
                                open: { selectionHaptic(); withAnimation(.easeInOut(duration: 0.25)) { visibility = .all } }) {
                        Button { model.openSearch() } label: { Image(systemName: "magnifyingglass") }
                            .accessibilityLabel("بحث")
                    }
                    .onAppear { model.duoBarShown = barShown }
                    .onChange(of: barShown) { model.duoBarShown = $0 }
            }
        }
        .navigationSplitViewStyle(.balanced)
        .background(HingeReader(sidebarWidth: $hingeSidebarWidth))
        .background(GeometryReader { g in
            Color.clear
                .onAppear {
                    width = g.size.width
                    if overlaysPage { visibility = .detailOnly }
                    // A split view ignores a visibility set before its first layout: say it again once laid out.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                        if overlaysPage { visibility = .detailOnly }
                    }
                }
                .onChange(of: g.size.width) { w in
                    width = w
                    visibility = Self.overlays(width: w, hinge: hingeSidebarWidth) ? .detailOnly : .all
                }
                .onChange(of: hingeSidebarWidth) { h in
                    visibility = Self.overlays(width: g.size.width, hinge: h) ? .detailOnly : .all
                }
        })
        .onReceive(model.$request) { r in
            guard let r else { return }
            choose(r.id)
        }
        // The page moved on its own (a card, a link): the lock screen page steps aside.
        .onChange(of: model.active) { _ in showsLockScreen = false }
        .onChange(of: model.reveal) { _ in showsLockScreen = false }
        // The sidebar on screen owns search and «المظهر»: the page and native toolbars drop theirs.
        .onAppear { model.splitSidebar = visibility != .detailOnly }
        .onChange(of: visibility) { v in model.splitSidebar = v != .detailOnly }
        .onDisappear { model.splitSidebar = false; model.duoBarShown = false }
    }

    /// The sidebar is away and the page (not a native screen, which has its own bar) is on screen.
    private var barShown: Bool { visibility == .detailOnly && native.showsNative(for: model.active) == nil }

    private func choose(_ id: String?) {
        guard let id else { return }
        if id == ShellScript.lockScreenID {
            selectionHaptic()
            showsLockScreen = true
            if overlaysPage { withAnimation(.easeInOut(duration: 0.25)) { visibility = .detailOnly } }
            return
        }
        let leavingLockScreen = showsLockScreen
        showsLockScreen = false
        if id != ShellScript.accountID && id == model.active {
            if leavingLockScreen && overlaysPage { withAnimation(.easeInOut(duration: 0.25)) { visibility = .detailOnly } }
            return
        }
        selectionHaptic()
        model.openDestination(id)
        if overlaysPage { withAnimation(.easeInOut(duration: 0.25)) { visibility = .detailOnly } }
    }
}

/// The split view's detail column carries a side safe area on both sides: the sidebar's side is a wide inset (240 pt
/// or more), the other side is the screen's own edge. A half-open iPhone Duo reports about 20 pt there, and a page
/// that stopped at it left a pure-black strip down that edge. The page runs to a thin screen-edge inset instead (the
/// web view keeps its text inside the safe area itself); the sidebar's side still stops the page, and so does the
/// open Duo's clock column (about 84 pt), which stays the page's own reserve.
enum SplitDetailEdges {
    static let screenEdgeMax: CGFloat = 32
    static func ignored(_ insets: EdgeInsets) -> Edge.Set {
        var edges: Edge.Set = .vertical
        if insets.leading > 0 && insets.leading <= screenEdgeMax { edges.insert(.leading) }
        if insets.trailing > 0 && insets.trailing <= screenEdgeMax { edges.insert(.trailing) }
        return edges
    }
}

/// iPhone Duo open: when the screen reports a vertical division (the hinge), the
/// sidebar ends exactly at it, so the hinge falls between the two columns and
/// never across a control. Verified against the iOS 27.2 SDK: UIView.reservedRegions(kind: .division).
struct HingeReader: UIViewRepresentable {
    @Binding var sidebarWidth: CGFloat?

    func makeUIView(context: Context) -> Probe { Probe { sidebarWidth = $0 } }
    func updateUIView(_ uiView: Probe, context: Context) {}

    final class Probe: UIView {
        let report: (CGFloat?) -> Void
        private var lastValue: CGFloat?? = .none
        init(report: @escaping (CGFloat?) -> Void) {
            self.report = report
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }
        required init?(coder: NSCoder) { fatalError() }

        override func layoutSubviews() {
            super.layoutSubviews()
            var width: CGFloat?
            if #available(iOS 27.1, *) {
                let bounds: CGRect = self.bounds
                var best: CGRect?
                for region in reservedRegions(kind: .division) where region.isActive {
                    let r: CGRect = region.frame.intersection(bounds)
                    guard r.height > r.width, r.width > 0 else { continue }
                    if best == nil || r.height > best!.height { best = r }
                }
                if let d = best {
                    // RTL: the sidebar sits on the right of the hinge.
                    let rtl: Bool = effectiveUserInterfaceLayoutDirection == .rightToLeft
                    let w: CGFloat = rtl ? bounds.maxX - d.maxX : d.minX
                    if w >= 200 { width = w }
                }
            }
            if case .some(let previous) = lastValue, previous == width { return }
            lastValue = .some(width)
            DispatchQueue.main.async { [report] in report(width) }
        }
    }
}


/// One quiet tile per destination: the brand colour for every screen, neutral grey for the account row.
struct IconTile: View {
    let symbol: String
    var neutral = false
    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 29
    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: side * 0.5, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: side, height: side)
            .background(
                RoundedRectangle(cornerRadius: side * 0.26, style: .continuous)
                    .fill((neutral ? Color.gray : ShellBrand.primary).gradient)
            )
            .accessibilityHidden(true)
    }
}

/// Root view controller for the scene.
final class ShellHostingController: UIHostingController<ShellRoot> {
    private var english: AnyCancellable?
    init() {
        super.init(rootView: ShellRoot(model: ShellModel.shared))
        // The page handles the keyboard itself, as it did before the shell.
        if #available(iOS 16.4, *) { safeAreaRegions = .container }
    }
    @MainActor required dynamic init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        english = OrderNative.shared.$locale.sink { [weak self] _ in
            self?.view.semanticContentAttribute = OrderNative.shared.english ? .forceLeftToRight : .forceRightToLeft
        }
        view.semanticContentAttribute = .forceRightToLeft
        view.backgroundColor = UIColor(named: "ShellBackground") ?? .systemBackground
    }
}

// MARK: - Menu bar (Mac) and keyboard shortcuts (iPad, Mac)

/// «انتقال» in the Mac menu bar, also listed when ⌘ is held on an iPad keyboard: ⌘1…⌘7 for the
/// teacher's destinations, ⌘K for quick search. Rebuilt whenever the destinations change.
@MainActor
enum ShellMenu {
    static let identifier = UIMenu.Identifier(ShellBrand.menuID)

    static func build(_ builder: UIMenuBuilder) {
        let model = ShellModel.shared
        guard builder.system == .main, model.signedIn else { return }
        let items: [UIMenuElement] = model.destinations.prefix(9).enumerated().map { i, item in
            UIKeyCommand(title: item.label, image: UIImage(systemName: ShellSymbols.symbol(for: item.id)),
                         action: #selector(AppDelegate.shellOpen(_:)), input: "\(i + 1)",
                         modifierFlags: .command, propertyList: item.id)
        }
        var tools: [UIMenuElement] = []
        if model.canSearch {
            tools.append(UIKeyCommand(title: "بحث سريع", image: UIImage(systemName: "magnifyingglass"),
                                      action: #selector(AppDelegate.shellOpen(_:)), input: "k",
                                      modifierFlags: .command, propertyList: ShellScript.searchID))
        }
        tools.append(UICommand(title: "الحساب والإعدادات", image: UIImage(systemName: "person.crop.circle"),
                               action: #selector(AppDelegate.shellOpen(_:)), propertyList: ShellScript.accountID))
        let menu = UIMenu(title: "انتقال", identifier: identifier, children: [
            UIMenu(options: .displayInline, children: items),
            UIMenu(options: .displayInline, children: tools)
        ])
        builder.remove(menu: identifier)
        builder.insertSibling(menu, afterMenu: .view)
    }
}

#if DEBUG
/// Debug-only hooks for simulator review; not compiled into release builds.
@MainActor
enum ShellDebug {
    static func readyHook(signedIn: Bool) {
        _ = signedIn
    }
}
#endif

// MARK: - First-use hint («أقسام إضافية»)
//
// The hint is an inline row at the top of the «المزيد» list. It never covers a page (menu, cart, checkout, payment,
// tracking), a navigation bar or the tab bar, and — not being a presentation — can never hold up a `.sheet`. It is shown
// once (`MaxDisplayCount(1)`) and retired for good when closed, tapped, or once the list has been seen.

@available(iOS 17.0, *)
private struct AppQuickAccessTip: Tip {
    var title: Text { Text("أقسام إضافية") }
    var message: Text? { Text("هنا تتبّع الطلبات والعناوين وسجل الشراء وبقية الأقسام.") }
    var image: Image? { Image(systemName: "ellipsis.circle") }
    var options: [TipOption] { [Tips.MaxDisplayCount(1)] }
}

struct AppQuickAccessTipRow: View {
    private static let seenKey = "AppQuickAccessTipSeen"

    var body: some View {
        if #available(iOS 17.0, *) {
            TipView(AppQuickAccessTip())
                .onTapGesture { Self.done() }
                .listRowInsets(EdgeInsets(top: 4, leading: 8, bottom: 4, trailing: 8))
                .listRowBackground(Color.clear)
        }
    }

    /// The list is on screen. If it was already seen in an earlier run (the app reopened with «المزيد»
    /// selected), the hint is finished now; otherwise this first showing is its one display.
    static func markSeen() {
        if UserDefaults.standard.bool(forKey: seenKey) { done() }
        UserDefaults.standard.set(true, forKey: seenKey)
    }

    /// Closed, tapped or seen: never show it again.
    static func done() {
        if #available(iOS 17.0, *) { AppQuickAccessTip().invalidate(reason: .actionPerformed) }
    }
}

// MARK: - The side bar's top capsule (iPhone Duo closed), as in الجدول

/// Search and notifications next to a screen's «المزيد» menu, the way الجدول lays out its
/// toolbar. On iPhone Duo closed the system sets the tab bar down the trailing side and stacks
/// this group in its own glass capsule at the top, above the tabs. A button shows only when the
/// page offers it, and the bell never repeats a tab that is already in the tab bar.
struct ShellRailButtons: View {
    /// Drawn by the app's own rail (iPhone Duo open). Everywhere else the buttons hide while that rail
    /// is up, so a function shows once per screen.
    var inRail = false
    /// Off where the screen already has its own bell (مجال).
    var bell = true
    @ObservedObject private var shell = ShellModel.shared

    private var alerts: ShellNavItem? { Self.alerts(in: shell) }

    /// The alerts destination for the bell, unless it is already a tab of its own.
    static func alerts(in shell: ShellModel) -> ShellNavItem? {
        let keys = ["notification", "alert", "inbox", "bell", "إشعار", "تنبيه"]
        return shell.destinations.first { item in
            !shell.tabs.contains(where: { $0.id == item.id })
                && keys.contains { item.id.lowercased().contains($0) || item.label.contains($0) }
        }
    }

    /// True when `body` draws at least one button (search, or a bell that is not already a tab).
    @MainActor static func drawsAny(bell: Bool = true) -> Bool {
        let shell = ShellModel.shared
        return shell.signedIn || (bell && alerts(in: shell) != nil)
    }

    var body: some View {
        if !shell.customRail || inRail { buttons }
    }

    @ViewBuilder private var buttons: some View {
        // The split shell's sidebar already shows search in its own toolbar: never a second magnifier beside it.
        if shell.signedIn && !shell.splitSidebar {
            Button {
                UISelectionFeedbackGenerator().selectionChanged()
                shell.openSearch()
            } label: { Image(systemName: "magnifyingglass") }
            .accessibilityLabel("بحث")
        }
        if bell, let alerts {
            Button {
                UISelectionFeedbackGenerator().selectionChanged()
                shell.open(alerts.id)
            } label: { Image(systemName: alerts.badge > 0 ? "bell.badge" : "bell") }
            .accessibilityLabel(alerts.badge > 0 ? "\(alerts.label)، \(alerts.badge) جديدة" : alerts.label)
        }
    }
}

