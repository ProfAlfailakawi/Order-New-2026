import SwiftUI
import UIKit

// MARK: - Language and layout environment

private struct OEnglishKey: EnvironmentKey { static let defaultValue = false }
private struct OEmbeddedKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    /// The page's language is English: every native word follows it (the kit's own words too).
    var oEnglish: Bool { get { self[OEnglishKey.self] } set { self[OEnglishKey.self] = newValue } }
    /// «المزيد» already pushes the screen inside its own stack, so the screen must not open another one.
    var oEmbedded: Bool { get { self[OEmbeddedKey.self] } set { self[OEmbeddedKey.self] = newValue } }
}

enum OLocale {
    /// Western digits and the Gregorian calendar in both languages (the site's own numbering).
    static func locale(english: Bool) -> Locale { Locale(identifier: english ? "en_US_POSIX" : "ar-u-nu-latn-ca-gregory") }
}

// MARK: - The site's own colours (index.css: palm green, brass, parchment)

enum OTheme {
    /// Brass for small text and rules: ink-brass on parchment, bright brass on the night green (both ≥ 4.5:1).
    static var gold: Color { .kitDynamic(light: "#765622", dark: "#E7BF5E") }
    /// Brass as a fill (never carrying small text).
    static var goldFill: Color { .kitDynamic(light: "#B28A41", dark: "#E7BF5E") }
    /// The main action's fill: palm green by day, brass by night.
    static var action: Color { .kitDynamic(light: "#0D3A22", dark: "#E7BF5E") }
    /// What sits on the main action's fill.
    static var onAction: Color { .kitDynamic(light: "#FFFFFF", dark: "#0E1F17") }
    static var parchment: Color { .kitDynamic(light: "#F4EFE3", dark: "#1B3226") }
}

// MARK: - What a destination shows: the native screen, or the page as before

/// The web view is never taken out of the window (payment, print, every web-only destination live in it). The native screen is drawn
/// above the very slot the page would have filled, and only while the page itself sits on that destination's root, in a language
/// the native layer speaks, and the person has not asked for the web screen.
struct OrderContent: View {
    @ObservedObject var model: ShellModel
    @ObservedObject private var native = OrderNative.shared
    let id: String
    let placement: ShellPlacement
    var stopsAtBottomBar = false
    var ignoredEdges: Edge.Set = [.top, .bottom]
    var embedded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let screen = native.showsNative(for: id)
        ZStack {
            // A top-level web tab with the page on screen (not under a native screen): the only place for the rail hook.
            WebSlot(placement: placement, stopsAtBottomBar: stopsAtBottomBar, railed: placement == .tabs && screen == nil)
                .modifier(WebSlotEdges(edges: ignoredEdges))
                .accessibilityHidden(screen != nil)
                .allowsHitTesting(screen == nil)
                // A web destination has no navigation bar of its own in the split view (the sidebar button is the shell's);
                // a native screen brings its own, so the bar is hidden only while the page is the one on screen.
                .modifier(OHideSplitBar(hidden: placement == .split && screen == nil))
                .duoTabLoading()
            if let screen {
                OScreens.view(screen)
                    .environment(\.oEnglish, native.english)
                    .environment(\.oEmbedded, embedded)
                    .environment(\.layoutDirection, native.english ? .leftToRight : .rightToLeft)
                    .environment(\.locale, OLocale.locale(english: native.english))
                    .id(native.english)
                    .background(KitBackdrop().ignoresSafeArea())
                    .transition(KitMotion.page(reduce: reduceMotion))
            }
        }
        .animation(reduceMotion ? nil : KitMotion.pageAnimation, value: screen)
        .overlay(alignment: .bottomLeading) {
            if screen == nil, native.offersReturn(to: id) {
                OReturnButton(id: id).padding(14).transition(.scale.combined(with: .opacity))
            }
        }
        // Web-first tab roots (menu, tracking): the Duo-closed rail keeps its capsule (search, alerts), as the native
        // screens had it. The cart keeps its native screen and its own toolbar, so it is not wrapped.
        .modifier(WebTabRail(active: placement == .tabs && OScreen.screen(for: id)?.isNativeContent != true,
                                   title: placement == .tabs && id == "track" ? (native.english ? "My orders" : "طلباتي") : "",
                                   hasButtons: { ShellRailButtons.drawsAny() }) { DuoRailMenu(destination: id); ShellRailButtons() })
    }
}

struct OHideSplitBar: ViewModifier {
    let hidden: Bool
    func body(content: Content) -> some View {
        if hidden { content.toolbar(.hidden, for: .navigationBar) } else { content }
    }
}

/// iPhone Duo closed: «…» in the rail's command capsule on every tab, so the rail never changes from tab to tab
/// (the cart's own «…» is the same button). On a web tab it reloads the page, as pull-to-refresh does.
struct DuoRailMenu: View {
    /// nil in «المزيد».
    let destination: String?
    @ObservedObject private var native = OrderNative.shared
    var body: some View {
        let en = native.english
        Menu {
            Button { ShellModel.shared.runPage("location.reload()") } label: {
                Label(en ? "Refresh" : "تحديث", systemImage: "arrow.clockwise")
            }
        } label: { Image(systemName: "ellipsis.circle") }
            .accessibilityLabel(en ? "More options" : "المزيد من الخيارات")
    }
}

/// From a web screen opened out of a native one: back to the native screen.
struct OReturnButton: View {
    let id: String
    @ObservedObject private var native = OrderNative.shared
    var body: some View {
        let en = native.english
        Button { native.returnToNative(id) } label: {
            Label(en ? "Native screen" : "الشاشة الأصلية", systemImage: "rectangle.on.rectangle.angled")
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 16).padding(.vertical, 10)
                .background(.regularMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(KitTheme.separator, lineWidth: 0.5))
                .shadow(color: .black.opacity(0.12), radius: 8, y: 3)
        }
        .buttonStyle(KitPress())
        .foregroundStyle(KitTheme.accent)
        .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
        .accessibilityHint(en ? "Returns to the native screen" : "يعود إلى الشاشة الأصلية")
    }
}

@MainActor
enum OScreens {
    @ViewBuilder
    static func view(_ screen: OScreen) -> some View {
        switch screen {
        case .menu: MenuScreen()
        case .cart: CartScreen()
        case .track: TrackScreen()
        }
    }
}

// MARK: - Navigation: own stack, or the parent's

struct OStack<Content: View>: View {
    @Environment(\.oEmbedded) private var embedded
    @ViewBuilder var content: () -> Content
    var body: some View {
        // The brand backdrop sits inside the stack: the stack's own system background would otherwise cover the one behind it.
        let body = content().background(KitBackdrop().ignoresSafeArea())
        if embedded { body } else { NavigationStack { body } }
    }
}

/// The reading width on a wide screen (iPad, Mac, Duo open): content never stretches edge to edge.
struct OReadable: ViewModifier {
    var maxWidth: CGFloat = 860
    func body(content: Content) -> some View { content.frame(maxWidth: maxWidth).frame(maxWidth: .infinity) }
}
extension View { func oReadable(_ width: CGFloat = 860) -> some View { modifier(OReadable(maxWidth: width)) } }

/// Refresh (⌘R on a keyboard) and «open this screen on the web» in every native screen's bar.
struct OMenuBar: ToolbarContent {
    @Environment(\.oEnglish) private var en
    var screen: OScreen
    var refresh: () -> Void
    @ObservedObject private var shell = ShellModel.shared
    var body: some ToolbarContent {
        // iPhone Duo open: the app's own rail carries «…», search and alerts, so the bar draws none of them again.
        if !shell.customRail { ToolbarItemGroup(placement: .primaryAction) {
            Menu {
                Button { refresh() } label: { Label(en ? "Refresh" : "تحديث", systemImage: "arrow.clockwise") }
                    .keyboardShortcut("r", modifiers: .command)
            } label: { Image(systemName: "ellipsis.circle") }
                .accessibilityLabel(en ? "More options" : "المزيد من الخيارات")
#if canImport(UIKit) // Duo rail: the shell that defines these buttons is iPhone/iPad only
            // One capsule in the reference app's order (الجدول): ⋯, then search and alerts.
            ShellRailButtons()
#endif
        } }
    }
}

// MARK: - Depth: the brand hero with a sadu band

/// A zigzag of diamonds in a single line, the site's sadu border, drawn from one repeating cell.
struct OSadu: Shape {
    var cell: CGFloat = 14
    func path(in rect: CGRect) -> Path {
        var p = Path()
        let h = rect.height, mid = rect.midY
        var x = rect.minX
        while x < rect.maxX {
            p.move(to: CGPoint(x: x, y: mid))
            p.addLine(to: CGPoint(x: x + cell / 2, y: mid - h / 2))
            p.addLine(to: CGPoint(x: x + cell, y: mid))
            p.addLine(to: CGPoint(x: x + cell / 2, y: mid + h / 2))
            p.closeSubpath()
            x += cell
        }
        return p
    }
}

/// The site's deep green with a soft brass glow, a faint sadu band along its lower edge and a slow drift of light.
/// With Reduce Motion nothing moves.
struct OHero<Content: View>: View {
    @ViewBuilder var content: Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.layoutDirection) private var direction
    @State private var drift = false

    private var top: Color { .kitDynamic(light: "#14522F", dark: "#17402E") }
    private var bottom: Color { .kitDynamic(light: "#0D3A22", dark: "#0B2A1C") }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: KitTheme.Radius.l + 4, style: .continuous)
        content
            .foregroundStyle(Color.white)
            .padding(.horizontal, KitTheme.Space.l + 4).padding(.top, KitTheme.Space.l + 4).padding(.bottom, KitTheme.Space.l + 18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                ZStack {
                    LinearGradient(colors: [top, bottom], startPoint: .topLeading, endPoint: .bottomTrailing)
                    RadialGradient(colors: [Color(kitHex: "#E7BF5E").opacity(0.18), .clear],
                                   center: drift ? .topTrailing : .top, startRadius: 0, endRadius: 280)
                }
                .overlay(alignment: .bottom) {
                    OSadu(cell: 16).stroke(Color(kitHex: "#E7BF5E").opacity(0.42), lineWidth: 0.9)
                        .frame(height: 9).padding(.bottom, 9)
                }
                .clipShape(shape)
                .accessibilityHidden(true)
            )
            .overlay(shape.strokeBorder(LinearGradient(colors: [Color(kitHex: "#E7BF5E").opacity(0.45), Color.white.opacity(0.04)], startPoint: .top, endPoint: .bottom), lineWidth: 0.8))
            .shadow(color: Color(kitHex: "#0D3A22").opacity(0.32), radius: 18, y: 10)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.easeInOut(duration: 7).repeatForever(autoreverses: true)) { drift = true }
            }
    }
}

// MARK: - Small parts

struct OSectionHeader: View {
    let title: String
    var detail: String? = nil
    var symbol: String? = nil
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            if let symbol { Image(systemName: symbol).foregroundStyle(OTheme.gold).imageScale(.medium) }
            Text(title).font(KitTheme.headline()).foregroundStyle(KitTheme.textPrimary)
            Spacer(minLength: 6)
            if let detail { Text(verbatim: detail).font(.footnote).foregroundStyle(KitTheme.textSecondary) }
        }
        .accessibilityAddTraits(.isHeader)
    }
}

/// A search field with a clear button; focus can be asked for from outside (the shell's search button).
struct OSearchField: View {
    @Binding var text: String
    let prompt: String
    var focusTick: Int = 0
    var onSubmit: () -> Void = {}
    @FocusState private var focused: Bool
    @Environment(\.oEnglish) private var en

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass").foregroundStyle(focused ? OTheme.gold : KitTheme.textSecondary)
            TextField("", text: $text, prompt: Text(prompt).foregroundColor(KitTheme.textSecondary))
                .focused($focused)
                .submitLabel(.search)
                .onSubmit(onSubmit)
                .foregroundStyle(KitTheme.textPrimary)
                .font(.body.weight(.medium))
            if !text.isEmpty {
                Button { text = ""; KitHaptics.tap() } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(KitTheme.textSecondary)
                }
                .accessibilityLabel(en ? "Clear" : "مسح")
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 13)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(KitTheme.surface))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous)
            .strokeBorder(focused ? OTheme.gold : KitTheme.separator, lineWidth: focused ? 1.6 : 1))
        .shadow(color: .black.opacity(focused ? 0.10 : 0.04), radius: focused ? 10 : 4, y: 3)
        .animation(.easeOut(duration: 0.15), value: focused)
        .onChange(of: focusTick) { _ in focused = true }
    }
}

/// A selectable pill (a category).
struct OPill: View {
    let title: String
    var symbol: String? = nil
    var selected: Bool
    var action: () -> Void
    var body: some View {
        Button { KitHaptics.select(); action() } label: {
            HStack(spacing: 6) {
                if let symbol { Image(systemName: symbol).imageScale(.small) }
                Text(title).font(.subheadline.weight(.semibold)).multilineTextAlignment(.center)
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(minHeight: 44)
            .foregroundStyle(selected ? OTheme.onAction : KitTheme.textPrimary)
            .background(Capsule().fill(selected ? AnyShapeStyle(OTheme.action) : AnyShapeStyle(KitTheme.surface)))
            .overlay(Capsule().strokeBorder(selected ? Color.clear : KitTheme.separator, lineWidth: 1))
        }
        .buttonStyle(KitPress())
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
    }
}

/// The main action: palm green with white text by day, brass with dark ink by night.
struct OPrimaryButton: View {
    let title: String
    var symbol: String? = nil
    var busy = false
    var enabled = true
    var action: () -> Void
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        Button { KitHaptics.tap(); action() } label: {
            HStack(spacing: 8) {
                if busy { ProgressView().tint(OTheme.onAction) } else if let symbol { Image(systemName: symbol) }
                Text(title).font(.headline).multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 50)
            .padding(.horizontal, 16)
            .foregroundStyle(OTheme.onAction)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(
                LinearGradient(colors: scheme == .dark ? [Color(kitHex: "#F0CB6E"), Color(kitHex: "#E7BF5E")] : [Color(kitHex: "#17512F"), Color(kitHex: "#0D3A22")],
                               startPoint: .top, endPoint: .bottom)))
            .opacity(enabled ? 1 : 0.4)
            .shadow(color: OTheme.action.opacity(enabled ? 0.30 : 0), radius: 10, y: 5)
        }
        .buttonStyle(KitPress())
        .disabled(busy)
        .allowsHitTesting(enabled)
    }
}

/// A quieter action next to the main one.
struct OSecondaryButton: View {
    let title: String
    var symbol: String? = nil
    var tint: Color = KitTheme.accent
    var action: () -> Void
    var body: some View {
        Button { KitHaptics.tap(); action() } label: {
            HStack(spacing: 6) {
                if let symbol { Image(systemName: symbol).imageScale(.small) }
                Text(title).font(.subheadline.weight(.semibold)).multilineTextAlignment(.center)
            }
            .padding(.horizontal, 14).frame(minHeight: 44)
            .foregroundStyle(tint)
            .background(Capsule().fill(tint.opacity(0.12)))
            .overlay(Capsule().strokeBorder(tint.opacity(0.35), lineWidth: 1))
        }
        .buttonStyle(KitPress())
    }
}

/// A horizontal row that always opens at its leading end. In right-to-left a plain horizontal ScrollView can open already
/// scrolled by a few items (the first pill off the edge); this scrolls to the first item once laid out.
struct OHScroll<Content: View>: View {
    static var firstID: String { "order.hscroll.first" }
    let content: Content
    init(@ViewBuilder _ content: () -> Content) { self.content = content() }
    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) { content.id(Self.firstID) }
                .onAppear { DispatchQueue.main.async { proxy.scrollTo(Self.firstID, anchor: .leading) } }
        }
    }
}

/// Stat tiles sit side by side, and stack when the text is too large for that.
struct OStatRow<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: KitTheme.Space.m) { content }
            VStack(spacing: KitTheme.Space.m) { content }
        }
    }
}

struct OStat: View {
    let value: String
    let label: String
    var tint: Color = KitTheme.accent
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: value).font(KitTheme.number(.title2)).foregroundStyle(tint)
            Text(label).font(.footnote.weight(.medium)).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .kitCard(padding: KitTheme.Space.m)
        .accessibilityElement(children: .combine)
    }
}

/// A line of money with its words, in the current language and digits. Mixed text stays isolated.
struct OMoneyText: View {
    let value: Double
    @Environment(\.oEnglish) private var en
    var body: some View { Text(verbatim: OMoney.format(value, english: en)).monospacedDigit() }
}

// MARK: - A confirmation that appears for a moment

struct OToastModifier: ViewModifier {
    @Binding var message: String?
    var symbol = "checkmark.circle.fill"
    var bottomInset: CGFloat = 20
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content.overlay(alignment: .bottom) {
            if let message {
                HStack(spacing: 8) {
                    Image(systemName: symbol).foregroundStyle(Color(kitHex: "#7CCBA0"))
                    Text(message).font(.subheadline.weight(.semibold)).foregroundStyle(Color.white).multilineTextAlignment(.leading)
                }
                .padding(.horizontal, 16).padding(.vertical, 12)
                .background(Capsule().fill(Color(kitHex: "#0D3A22")))
                .overlay(Capsule().strokeBorder(Color(kitHex: "#E7BF5E").opacity(0.5), lineWidth: 0.8))
                .shadow(color: .black.opacity(0.25), radius: 12, y: 6)
                .padding(.bottom, bottomInset)
                .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                .task(id: message) {
                    try? await Task.sleep(nanoseconds: 2_300_000_000)
                    withAnimation(reduceMotion ? nil : KitMotion.spring) { self.message = nil }
                }
                .accessibilityAddTraits(.isStaticText)
            }
        }
        .animation(reduceMotion ? nil : KitMotion.spring, value: message)
    }
}
extension View {
    func oToast(_ message: Binding<String?>, bottomInset: CGFloat = 20) -> some View { modifier(OToastModifier(message: message, bottomInset: bottomInset)) }
}

/// A styled message for a failed write (a problem the person can fix), never the raw server text alone.
struct OProblemBanner: View {
    let message: String
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(KitTheme.danger)
            Text(message).font(.subheadline.weight(.medium)).foregroundStyle(KitTheme.textPrimary).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(KitTheme.Space.m)
        .background(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).fill(KitTheme.danger.opacity(0.10)))
        .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).strokeBorder(KitTheme.danger.opacity(0.4), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Product pictures: asked of the page one at a time, kept in memory

@MainActor
final class OImageStore {
    static let shared = OImageStore()
    private let cache = NSCache<NSString, UIImage>()
    private var inflight: [String: Task<UIImage?, Never>] = [:]
    private var missing = Set<String>()

    init() { cache.countLimit = 160 }

    func image(for id: String) -> UIImage? { cache.object(forKey: id as NSString) }

    func load(_ id: String) async -> UIImage? {
        if let hit = image(for: id) { return hit }
        if missing.contains(id) { return nil }
        if let task = inflight[id] { return await task.value }
        let task = Task { () -> UIImage? in
            let native = OrderNative.shared
            guard let answer = try? await native.api.get("/native/menu/image", query: ["id": id], as: OImageAnswer.self), !answer.src.isEmpty else { return nil }
            return await Self.decode(answer.src)
        }
        inflight[id] = task
        let image = await task.value
        inflight[id] = nil
        if let image { cache.setObject(image, forKey: id as NSString) } else { missing.insert(id) }
        return image
    }

    private static func decode(_ src: String) async -> UIImage? {
        if src.hasPrefix("data:"), let comma = src.firstIndex(of: ",") {
            let payload = String(src[src.index(after: comma)...])
            guard let data = Data(base64Encoded: payload, options: .ignoreUnknownCharacters) else { return nil }
            return await Task.detached { UIImage(data: data) }.value
        }
        let base = OrderConfig.baseURL
        guard let url = URL(string: src, relativeTo: base)?.absoluteURL, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
        // A picture is public: it goes straight to its address, not through the page.
        var request = URLRequest(url: url); request.setValue("1", forHTTPHeaderField: "X-Kit-Direct")
        guard let (data, response) = try? await URLSession.shared.data(for: request), (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return await Task.detached { UIImage(data: data) }.value
    }
}

/// A product picture with a designed placeholder (the dish's first letter on a parchment tile with a brass edge).
struct OProductImage: View {
    let product: OProduct
    var corner: CGFloat = 14
    @State private var image: UIImage?
    @State private var settled = false

    var body: some View {
        // The tile takes exactly the size it is given; the picture fills it from an overlay and is clipped to it.
        LinearGradient(colors: [OTheme.parchment, KitTheme.surfaceRaised], startPoint: .topLeading, endPoint: .bottomTrailing)
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().scaledToFill().transition(.opacity)
                } else {
                    Text(verbatim: String(product.name.first ?? "·"))
                        .font(.system(size: 34, weight: .bold, design: .serif)).foregroundStyle(OTheme.gold.opacity(0.55))
                        .opacity(settled || !product.hasImage ? 1 : 0.4)
                }
            }
        .clipShape(RoundedRectangle(cornerRadius: corner, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: corner, style: .continuous).strokeBorder(OTheme.goldFill.opacity(0.35), lineWidth: 0.8))
        .accessibilityHidden(true)
        .task(id: product.id) {
            guard product.hasImage else { settled = true; return }
            if let hit = OImageStore.shared.image(for: product.id) { image = hit; settled = true; return }
            let loaded = await OImageStore.shared.load(product.id)
            withAnimation(.easeOut(duration: 0.25)) { image = loaded; settled = true }
        }
    }
}

/// Opens a link only if it is a plain web address.
func oOpen(_ url: URL?) {
    guard let url, ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return }
    UIApplication.shared.open(url)
}
