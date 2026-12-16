import WidgetKit
import SwiftUI
import AppIntents

@main
struct OrderWidgetsBundle: WidgetBundle {
    var body: some Widget {
        if #available(iOS 17.0, *) { OrderQuickAccessWidget() }
        OrderStatusWidget()
        if #available(iOSApplicationExtension 18.0, *) { NewOrderControl() }
        if #available(iOSApplicationExtension 18.0, *) { TrackOrderControl() }
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) { OrderLiveActivity() }
        #endif
    }
}

/// Opens the app on the menu so the person can start an order (`OpenNewOrderIntent`, shared with the app target).
/// It does not create or submit one.
@available(iOSApplicationExtension 18.0, *)
struct NewOrderControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "OrderNewOrder") {
            ControlWidgetButton(action: OpenNewOrderIntent()) {
                Label("طلب جديد", systemImage: "takeoutbag.and.cup.and.straw")
            }
        }
        .displayName("طلب جديد")
        .description("افتح المنيو لبدء طلب جديد.")
    }
}

/// «تتبّع طلبي» in Control Center and on the Lock Screen: opens the tracking page of the order on its way.
@available(iOSApplicationExtension 18.0, *)
struct TrackOrderControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "OrderTrack") {
            ControlWidgetButton(action: TrackOrderIntent()) {
                Label("تتبّع طلبي", systemImage: "shippingbox")
            }
        }
        .displayName("تتبّع طلبي")
        .description("افتح صفحة تتبّع طلبك الجاري.")
    }
}

struct OrderEntry: TimelineEntry {
    let date: Date
    let briefing: OrderBriefing?
}

struct OrderProvider: TimelineProvider {
    func placeholder(in context: Context) -> OrderEntry { OrderEntry(date: Date(), briefing: Self.sample) }
    func getSnapshot(in context: Context, completion: @escaping (OrderEntry) -> Void) {
        completion(OrderEntry(date: Date(), briefing: OrderShared.readBriefing() ?? (context.isPreview ? Self.sample : nil)))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<OrderEntry>) -> Void) {
        let now = Date()
        completion(Timeline(entries: [OrderEntry(date: now, briefing: OrderShared.readBriefing())], policy: .after(now.addingTimeInterval(30 * 60))))
    }
    static let sample = OrderBriefing(updatedAt: Date(), headline: "قيد التحضير", ref: "1042", detail: "مجبوس دجاج، دقوس", kind: "waiting",
                                      active: 1, activeLabel: "طلب بالطريق", destination: "track", english: false,
                                      stepLabel: "التحضير", stepsDone: 2, stepsTotal: 4)
}

struct OrderStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrderStatus", provider: OrderProvider()) { entry in
            OrderStatusView(entry: entry).widgetURL(OrderLink.url(entry.briefing?.destination ?? "track", item: entry.briefing?.orderID))
        }
        .configurationDisplayName("طلباتي")
        .description("حالة طلبك الحالي أو آخر طلب، مع زر «تتبّع».")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline, .accessoryCircular])
    }
}

private extension View {
    /// iOS 17+: containerBackground لكل الأحجام (شفاف لشاشة القفل). iOS 16: خلفية مع حشوة للأحجام الرئيسية فقط.
    @ViewBuilder func fieldBackground(_ family: WidgetFamily) -> some View {
        let isAccessory = family == .accessoryRectangular || family == .accessoryInline || family == .accessoryCircular
        if #available(iOS 17.0, *) {
            if isAccessory { self.containerBackground(for: .widget) { Color.clear } }
            else { self.containerBackground(for: .widget) { OrderPalette.field } }
        } else {
            if isAccessory { self } else { self.padding(14).background(OrderPalette.field) }
        }
    }
}

struct OrderStatusView: View {
    let entry: OrderEntry
    @Environment(\.widgetFamily) private var family

    private var en: Bool { entry.briefing?.english ?? false }
    private var title: String { en ? "My orders" : "طلباتي" }
    private var openText: String { en ? "Open Alturath" : "افتح التراث" }
    private func numbered(_ b: OrderBriefing) -> String { b.ref.isEmpty ? b.headline : (en ? "#\(b.ref) · " : "#\(b.ref) · ") + b.headline }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline: inline
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemMedium: medium
            default: small
            }
        }
        .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
        .fieldBackground(family)
    }

    private var inline: some View {
        if let b = entry.briefing { Text(numbered(b)) } else { Text(title) }
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Text("\(entry.briefing?.active ?? 0)").font(.title3.weight(.bold).monospacedDigit())
                Image(systemName: "shippingbox").font(.caption2)
            }
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let b = entry.briefing {
                Text(title).font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                Text(numbered(b)).font(.headline).lineLimit(2)
                if !b.detail.isEmpty { Text(b.detail).font(.caption).lineLimit(1) }
            } else { Text(openText).font(.headline) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The step bar: as many segments as the page's steps, the done ones in brass. Nothing when the page gave no steps.
    @ViewBuilder private func steps(_ b: OrderBriefing) -> some View {
        if let done = b.stepsDone, let total = b.stepsTotal, total > 0 {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 3) {
                    ForEach(0..<min(total, 8), id: \.self) { i in
                        Capsule().fill(i < done ? OrderPalette.gold : Color.white.opacity(0.22)).frame(height: 4)
                    }
                }
                .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
                if let step = b.stepLabel {
                    Text(step).font(.caption2.weight(.medium)).foregroundStyle(.white.opacity(0.85)).lineLimit(1)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: (en ? "Step \(done) of \(total)" : "الخطوة \(done) من \(total)") + (b.stepLabel.map { " · " + $0 } ?? "")))
        }
    }

    /// «تتبّع»: iOS 17+ runs `TrackOrderIntent` for this very order (the app opens on its tracking page);
    /// iOS 16 follows the same order's link. It only opens a page.
    @ViewBuilder private func trackButton(_ b: OrderBriefing) -> some View {
        let label = Label(en ? "Track" : "تتبّع", systemImage: "location.fill")
            .font(.caption.weight(.bold)).foregroundStyle(OrderPalette.deep)
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(Capsule().fill(OrderPalette.gold))
        if #available(iOS 17.0, *) {
            Button(intent: TrackOrderIntent(order: b.orderID.flatMap { b.order($0) }.map(OrderEntity.init))) { label }
                .buttonStyle(.plain)
        } else {
            Link(destination: OrderLink.url("track", item: b.orderID)) { label }
        }
    }

    /// «المنيو»: opens the menu to start another order (never adds to the cart).
    @ViewBuilder private var menuButton: some View {
        let label = Label(en ? "Menu" : "المنيو", systemImage: "menucard")
            .font(.caption.weight(.semibold)).foregroundStyle(.white)
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(Capsule().strokeBorder(Color.white.opacity(0.45), lineWidth: 1))
        if #available(iOS 17.0, *) {
            Button(intent: OpenMenuIntent()) { label }.buttonStyle(.plain)
        } else {
            Link(destination: OrderLink.url("menu")) { label }
        }
    }

    private var small: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(title, systemImage: "shippingbox").font(.caption.weight(.semibold)).foregroundStyle(OrderPalette.gold)
            Spacer(minLength: 0)
            if let b = entry.briefing {
                Text(b.headline).font(.headline).foregroundStyle(.white).lineLimit(2)
                if !b.ref.isEmpty { Text(verbatim: "#\(b.ref)").font(.caption.monospacedDigit()).foregroundStyle(.white.opacity(0.8)) }
                if b.progress != nil { steps(b) }
                else if !b.detail.isEmpty { Text(b.detail).font(.caption2).foregroundStyle(.white.opacity(0.75)).lineLimit(2) }
            } else { Text(openText).font(.headline).foregroundStyle(.white) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    private var medium: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Label(title, systemImage: "shippingbox").font(.caption.weight(.semibold)).foregroundStyle(OrderPalette.gold)
                Spacer(minLength: 0)
                if let b = entry.briefing {
                    Text(b.headline).font(.title3.weight(.bold)).foregroundStyle(.white).lineLimit(2)
                    if b.progress != nil { steps(b) }
                    else if !b.detail.isEmpty { Text(b.detail).font(.caption).foregroundStyle(.white.opacity(0.8)).lineLimit(2) }
                    HStack(spacing: 8) {
                        if b.active > 0 { trackButton(b) }
                        menuButton
                    }
                    .padding(.top, 2)
                } else {
                    Text(openText).font(.title3.weight(.bold)).foregroundStyle(.white)
                    menuButton.padding(.top, 2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let b = entry.briefing {
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: "\(b.active)").font(.title.weight(.bold).monospacedDigit()).foregroundStyle(b.active > 0 ? OrderPalette.gold : .white)
                    Text(b.activeLabel).font(.caption2).foregroundStyle(.white.opacity(0.75)).lineLimit(2)
                    if !b.ref.isEmpty { Text(verbatim: "#\(b.ref)").font(.caption2.monospacedDigit()).foregroundStyle(.white.opacity(0.7)).padding(.top, 4) }
                    if b.progress != nil, !b.detail.isEmpty {
                        Text(b.detail).font(.caption2).foregroundStyle(.white.opacity(0.65)).lineLimit(2).padding(.top, 2)
                    }
                }
                .frame(width: 112, alignment: .leading)
            }
        }
    }
}


// Home Screen shortcuts to existing, authenticated app destinations.
@available(iOS 17.0, *)
struct OrderQuickAccessWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrderQuickAccess", provider: OrderQuickAccessProvider()) { _ in
            OrderQuickAccessPanel(title: "التراث", tint: Color(red: 0.3412, green: 0.2000, blue: 0.1333),
                first: ("المنيو", "menucard", OrderLink.url("menu")),
                second: ("تتبّع الطلب", "shippingbox", OrderLink.url("track")))
        }
        .configurationDisplayName("التراث · وصول سريع")
        .description("اختصارات للوجهات الموجودة في التطبيق.")
        .supportedFamilies([.systemMedium])
    }
}

@available(iOS 17.0, *)
private struct OrderQuickAccessProvider: TimelineProvider {
    func placeholder(in context: Context) -> DateEntry { DateEntry(date: .now) }
    func getSnapshot(in context: Context, completion: @escaping (DateEntry) -> Void) { completion(DateEntry(date: .now)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<DateEntry>) -> Void) {
        completion(Timeline(entries: [DateEntry(date: .now)], policy: .never))
    }
    struct DateEntry: TimelineEntry { let date: Date }
}

@available(iOS 17.0, *)
private struct OrderQuickAccessPanel: View {
    let title: String
    let tint: Color
    let first: (String, String, URL)
    let second: (String, String, URL)
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(title).font(.headline)
                Spacer()
                Image(systemName: "square.grid.2x2").font(.caption.weight(.semibold))
            }
            HStack(spacing: 10) {
                shortcut(first)
                shortcut(second)
            }
        }
        .foregroundStyle(.white)
        .environment(\.layoutDirection, .rightToLeft)
        .containerBackground(for: .widget) {
            LinearGradient(colors: [tint, tint.opacity(0.78), .black], startPoint: .topLeading, endPoint: .bottomTrailing)
        }
    }
    private func shortcut(_ item: (String, String, URL)) -> some View {
        Link(destination: item.2) {
            HStack(spacing: 8) {
                Image(systemName: item.1).font(.title3.weight(.semibold))
                Text(item.0).font(.subheadline.weight(.semibold)).lineLimit(2)
                Spacer(minLength: 0)
            }
            .padding(10)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 15))
        }
    }
}
