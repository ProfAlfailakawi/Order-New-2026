import SwiftUI
import WebKit
import Combine

// MARK: - أوردر's identity for the shared kit

enum OrderConfig {
    /// The address the web view loads (capacitor.config.json `server.url`): the app's own server.
    static let baseURL: URL = {
        if let url = Bundle.main.url(forResource: "capacitor.config", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let s = (o["server"] as? [String: Any])?["url"] as? String, let u = URL(string: s) { return u }
        return URL(string: "https://alturathkw.shop")!
    }()

    /// Call once at launch, before anything reads `KitConfig.current` or `KitTheme`.
    /// The colours are the site's own identity (index.css: palm green #0D3A22, brass #B28A41, parchment cream; ShellAccent for the night gold),
    /// not new ones. The logo, icons and splash are not touched by any of this.
    static func install() {
        KitConfig.current = KitConfig(
            appName: "التراث", baseURL: baseURL,
            accentLight: "#0D3A22", accentDark: "#E7BF5E",
            backgroundLight: "#FAF8F2", backgroundDark: "#0E1F17", cacheNamespace: "alturath")
        KitTheme.palette = KitPalette(
            surface: ("#FFFFFF", "#15291F"), surfaceRaised: ("#F4EFE3", "#1B3226"),
            separator: ("#E4DCC8", "#2B4536"),
            textPrimary: ("#14291F", "#EEF3EC"), textSecondary: ("#5C5A4C", "#AEBDB2"),
            success: ("#1F7A4C", "#6FD0A0"), warning: ("#8A5A00", "#E8B84E"),
            danger: ("#B3261E", "#F4908A"), info: ("#0D3A22", "#8FD0AA"))
    }
}

// MARK: - Requests travel through the page

/// Every native request is made by the page itself (`window.__nativeRequest`, src/native/OrderNativeBridge.tsx), not by a second
/// network stack. The cart, the price rules, the opening hours and every `/api/*` call live in the page; the app never sees a
/// token, a header or a price rule. The page also refuses anything outside the closed list the native screens use.
final class OrderWebTransport: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool {
        guard let host = request.url?.host, host == KitConfig.current.baseURL.host else { return false }
        return request.value(forHTTPHeaderField: "X-Kit-Direct") == nil
    }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() { work?.cancel() }

    private var work: Task<Void, Never>?

    override func startLoading() {
        let request = self.request
        work = Task { [weak self] in
            let outcome = await Self.run(request)
            guard let self, !Task.isCancelled else { return }
            switch outcome {
            case .failure(let code):
                self.client?.urlProtocol(self, didFailWithError: URLError(code))
            case .success(let status, let type, let data):
                let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                                               headerFields: ["Content-Type": type])!
                self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
                self.client?.urlProtocol(self, didLoad: data)
                self.client?.urlProtocolDidFinishLoading(self)
            }
        }
    }

    enum Outcome { case success(Int, String, Data); case failure(URLError.Code) }

    static func body(of request: URLRequest) -> String? {
        if let d = request.httpBody { return String(decoding: d, as: UTF8.self) }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open(); defer { stream.close() }
        var data = Data(); var buffer = [UInt8](repeating: 0, count: 8192)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return String(decoding: data, as: UTF8.self)
    }

    @MainActor
    static func run(_ request: URLRequest) async -> Outcome {
        guard let url = request.url, let webView = ShellModel.shared.bridge.webView else { return .failure(.notConnectedToInternet) }
        let path = (url.path.isEmpty ? "/" : url.path) + (url.query.map { "?" + $0 } ?? "")
        let args: [String: Any] = [
            "method": request.httpMethod ?? "GET", "path": path,
            "body": body(of: request).map { $0 as Any } ?? NSNull(),
            "host": url.host ?? "", "timeout": max(5, request.timeoutInterval)
        ]
        do {
            let any = try await webView.callAsyncJavaScript(script, arguments: args, in: nil, contentWorld: .page)
            guard let d = any as? [String: Any], let status = (d["status"] as? NSNumber)?.intValue else { return .failure(.networkConnectionLost) }
            switch status {
            case -1: return .failure(.notConnectedToInternet)
            case -2: return .failure(.timedOut)
            default:
                if status < 0 { return .failure(.networkConnectionLost) }
                return .success(status, (d["type"] as? String) ?? "application/json", Data(((d["text"] as? String) ?? "").utf8))
            }
        } catch {
            // The page was navigating or reloading while we asked.
            return .failure(.networkConnectionLost)
        }
    }

    /// Runs inside the page and hands the request to the page's own performer; only the answer comes back.
    static let script = #"""
    if (location.hostname !== host) return { status: -1 };
    const run = window.__nativeRequest;
    if (typeof run !== 'function') return { status: -4 };
    try {
      const r = await run({ method: method, path: path, body: body, headers: {}, timeoutMs: timeout * 1000 });
      return { status: r.status, type: r.type, text: r.text };
    } catch (e) {
      return { status: (e && e.name === 'AbortError') ? -2 : -3 };
    }
    """#
}

// MARK: - The page, as the native screens see it

/// Which language, which place, which cart, as the page itself says it (`window.__nativeData`).
@MainActor
final class OrderNative: ObservableObject {
    static let shared = OrderNative()

    let session: KitSession
    /// The phone number the page knows (the customer's only identity); nil for a visitor who has not typed one.
    @Published private(set) var phone: String?
    @Published private(set) var locale = "ar"
    @Published private(set) var pagePath = ""
    @Published private(set) var cartCount = 0
    @Published private(set) var cartRev = 0
    @Published private(set) var storeOpen = true
    /// The page has published its data at least once.
    @Published private(set) var settled = false
    /// Destinations whose person chose «افتح في الويب»: the page is on screen there, not the native layer.
    @Published var webForced: Set<String> = []
    /// A destination the native side has just asked the page to open (so the right layer is up before the page answers).
    @Published private(set) var requested: String?
    /// The shell's search button: the menu screen focuses its own search field.
    @Published var searchTick = 0
    /// A dish chosen in Spotlight: the menu screen puts it in its search field once.
    @Published var searchSeed: String?
    /// A phone the tracking screen should look up as soon as it opens (set after an order, or by a link).
    @Published var trackSeed: String?
    /// One of the person's own orders (id or number) to open on «طلباتي» (a widget's «تتبّع», Siri, Spotlight, the Live Activity).
    @Published var trackOrderSeed: String?
    private var requestTask: Task<Void, Never>?

    var api: KitAPI { session.api }
    var store: KitStore { session.store }
    var english: Bool { OLang.isEnglish(locale) }
    var supported: Bool { OLang.supports(locale) }

    init() {
        OrderConfig.install()
        let cfg = URLSessionConfiguration.default
        cfg.protocolClasses = [OrderWebTransport.self] + (cfg.protocolClasses ?? [])
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        session = KitSession(config: KitConfig.current, configuration: cfg)
        // The cache is one folder: the menu and the regions belong to nobody, and what is personal (orders) is keyed by the phone inside it.
        store.identity = "alturath"
    }

    /// Called by the shell every time the page publishes.
    func receive(_ raw: Any?) {
        guard let data = OPageData(raw) else {
            // The page published nothing (a layout without the app shell): no native layer.
            if pagePath != "" { pagePath = "" }
            return
        }
        if storeOpen != data.storeOpen { storeOpen = data.storeOpen }
        if locale != data.locale {
            locale = data.locale
            KitConfig.english = OLang.isEnglish(data.locale)
        }
        if pagePath != data.path { pagePath = data.path }
        if let r = requested, r == data.path { requested = nil }
        if phone != data.account {
            let previous = phone
            phone = data.account
            // Another number is another person: the previous person's Live Activity goes at once, not when the new orders arrive (or never, offline).
            // The first reading after a launch (nothing known yet) is not a change of person: the kept tokens and «إخفاء» stay.
            if previous != nil { OrderLive.shared.forget(); OrderWatchLink.shared.signedOut(); OrderCompanion.shared.forgetWidgets() }
            if let p = data.account, p.count == 8 { Task { await OrderData.shared.loadTrack(phone: p) } }
            else { OrderCompanion.shared.forgetOrders() }
        }
        if cartCount != data.cartCount { cartCount = data.cartCount }
        if cartRev != data.cartRev { cartRev = data.cartRev }
        if !settled {
            settled = true
            // The key outlives a reinstall: a first page with nobody on it leaves no one's widgets behind.
            if data.account == nil { OrderCompanion.shared.forgetWidgets() }
            // Web-first menu: the native menu screen no longer loads the menu, so Spotlight's dishes (and a dish chosen
            // there) are read here, once the page has spoken, from the model rather than from a screen.
            if !OScreen.menu.isNativeContent { Task { await OrderData.shared.loadMenu() } }
        }
    }

    func pageIsAt(_ id: String) -> Bool { OScreen.isAtRoot(pagePath: requested ?? pagePath, destination: id) }

    /// The native layer is shown for this destination: a supported language, a destination that owns a native screen,
    /// the page sitting on that root, and no «افتح في الويب» in force.
    func showsNative(for id: String?) -> OScreen? {
        guard settled, supported, let id, let screen = OScreen.screen(for: id), screen.isNativeContent, pageIsAt(id),
              !webForced.contains(OPageData.normalize(id)) else { return nil }
        return screen
    }

    /// The page is on a web screen of this destination (or the person chose the web one): a capsule offers the way back.
    func offersReturn(to id: String?) -> Bool {
        guard settled, supported, let id, OScreen.screen(for: id)?.isNativeContent == true, !pagePath.isEmpty else { return false }
        return webForced.contains(OPageData.normalize(id)) || !pageIsAt(id)
    }

    // MARK: Native -> page

    /// Say which route the page is about to show: the native layer for it appears at once, or steps aside at once.
    func expect(_ path: String) {
        requested = OPageData.normalize(path)
        webForced.remove(OPageData.normalize(path))
        requestTask?.cancel()
        requestTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 1_800_000_000)
            guard !Task.isCancelled else { return }
            await MainActor.run { self?.requested = nil }
        }
    }

    /// «افتح هذه الشاشة في الويب»: the page stays on this destination and the native layer lifts.
    func forceWeb(_ id: String) {
        KitHaptics.select()
        webForced.insert(OPageData.normalize(id))
    }

    /// Back from the web screen to the native one: the page goes to the destination's root.
    func returnToNative(_ id: String) {
        KitHaptics.select()
        webForced.remove(OPageData.normalize(id))
        // From a payment step the page's own step must come back to the address form before the cart tab shows it.
        if OPageData.normalize(id) == "cart" { Task { try? await api.sendIgnoringBody("POST", "/native/checkout/step", json: ["step": "delivery"]) } }
        ShellModel.shared.openDestination(OPageData.normalize(id))
    }

    /// A web-only feature (the diwaniya, the AI mood search, the map pin, the PDF invoice): the page goes to that destination's
    /// root and stays on screen there, inside the app, with «الشاشة الأصلية» to come back.
    func openWebPage(_ id: String) {
        ShellModel.shared.openDestination(OPageData.normalize(id))
        forceWeb(id)
    }

    func openMenu() { KitHaptics.select(); ShellModel.shared.openDestination("menu") }
    func openCart() { KitHaptics.select(); ShellModel.shared.openDestination("cart") }
    func openTrack() { KitHaptics.select(); ShellModel.shared.openDestination("track") }
}
