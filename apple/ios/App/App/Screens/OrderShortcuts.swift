import AppIntents
import SwiftUI

// MARK: - «حالة طلبي» and the app's Shortcuts (app target only)
//
// «حالة طلبي» answers without opening the app: a silent snippet card (no dialog, nothing spoken) drawn from the
// reading the widget already shows. The other shortcuts open a screen (see Shared/OrderIntents.swift). None of them
// adds to the cart, places, pays for or changes an order.

struct OrderStatusIntent: AppIntent {
    static let title: LocalizedStringResource = "حالة طلبي"
    static let description = IntentDescription("يعرض حالة طلبك الجاري (أو آخر طلب) بلا فتح التطبيق.")
    static let openAppWhenRun: Bool = false

    func perform() async throws -> some IntentResult & ShowsSnippetView {
        .result(view: OrderStatusSnippet(briefing: OrderShared.readBriefing()))
    }
}

/// The snippet card: the app's palm green and brass, the page's own status words, Latin digits.
struct OrderStatusSnippet: View {
    let briefing: OrderBriefing?

    private var en: Bool { briefing?.english ?? false }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(en ? "My orders" : "طلباتي", systemImage: "shippingbox")
                .font(.caption.weight(.semibold)).foregroundStyle(OrderPalette.gold)
            if let b = briefing {
                HStack(alignment: .firstTextBaseline) {
                    Text(b.headline).font(.title3.weight(.bold)).foregroundStyle(.white).lineLimit(2)
                    Spacer(minLength: 8)
                    if !b.ref.isEmpty {
                        Text(verbatim: "#\(b.ref)").font(.caption.monospacedDigit()).foregroundStyle(.white.opacity(0.8))
                    }
                }
                if let p = b.progress {
                    ProgressView(value: p).tint(OrderPalette.gold)
                    if let step = b.stepLabel { Text(step).font(.caption).foregroundStyle(.white.opacity(0.85)) }
                }
                if !b.detail.isEmpty { Text(b.detail).font(.caption).foregroundStyle(.white.opacity(0.75)).lineLimit(2) }
                if b.active > 1 {
                    Text(verbatim: "\(b.active) " + b.activeLabel).font(.caption2).foregroundStyle(.white.opacity(0.7))
                }
            } else {
                Text(en ? "No orders on this iPhone yet." : "ما في طلبات على هذا الجهاز بعد.")
                    .font(.headline).foregroundStyle(.white)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(OrderPalette.field)
        .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
    }
}

struct OrderShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: TrackOrderIntent(),
                    phrases: ["تتبّع طلبي في \(.applicationName)", "وين طلبي في \(.applicationName)", "Track my order in \(.applicationName)"],
                    shortTitle: "تتبّع طلبي", systemImageName: "shippingbox")
        AppShortcut(intent: OrderStatusIntent(),
                    phrases: ["حالة طلبي في \(.applicationName)", "Order status in \(.applicationName)"],
                    shortTitle: "حالة طلبي", systemImageName: "clock.badge.checkmark")
        AppShortcut(intent: OpenMenuIntent(),
                    phrases: ["افتح المنيو في \(.applicationName)", "اطلب من \(.applicationName)", "Open the menu in \(.applicationName)"],
                    shortTitle: "المنيو", systemImageName: "menucard")
        AppShortcut(intent: SearchMenuIntent(),
                    phrases: ["ابحث في منيو \(.applicationName)", "Search the \(.applicationName) menu"],
                    shortTitle: "ابحث في المنيو", systemImageName: "magnifyingglass")
        AppShortcut(intent: OpenCartIntent(),
                    phrases: ["افتح السلة في \(.applicationName)", "Open my cart in \(.applicationName)"],
                    shortTitle: "السلة", systemImageName: "bag")
    }
}
