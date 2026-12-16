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
        .accountCarPlayPolicy()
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


// Home Screen reading of the app's existing, role-scoped briefing.
@available(iOS 17.0, *)
struct OrderQuickAccessWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrderQuickAccess", provider: OrderProvider()) { entry in
            QuickPanel(title: "التراث", tint: Color(red: 0.3412, green: 0.2000, blue: 0.1333),
                first: ("المنيو", "menucard", OrderLink.url("menu")),
                second: ("تتبّع الطلب", "shippingbox", OrderLink.url("track")), reading: reading(entry), symbol: "takeoutbag.and.cup.and.straw")
        }
        .configurationDisplayName("التراث · نظرة موجزة")
        .description("نظرة على المعلومات المتاحة في التطبيق.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }

    private func reading(_ entry: OrderEntry) -> QuickReading? {
        guard let b = entry.briefing else { return nil }
        return QuickReading(headline: b.headline, detail: b.detail, metrics: [(b.activeLabel, b.active)],
            url: OrderLink.url(b.destination, item: b.orderID), date: b.updatedAt, english: b.english, progress: b.progress,
            compactHeadline: b.headline, compactDetail: b.stepLabel ?? b.activeLabel)
    }
}

@available(iOS 17.0, *)
private struct QuickReading {
    var headline: String
    var detail: String
    var metrics: [(String, Int)]
    var url: URL
    var date: Date?
    var english = false
    var progress: Double? = nil
    var compactHeadline: String? = nil
    var compactDetail: String? = nil
}

@available(iOS 17.0, *)
private struct QuickPanel: View {
    let title: String
    let tint: Color
    let first: (String, String, URL)
    let second: (String, String, URL)
    let reading: QuickReading?
    let symbol: String
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 8) {
                    Label(title, systemImage: symbol).font(.caption.weight(.semibold))
                    Spacer(minLength: 0)
                    Text(reading?.compactHeadline ?? first.0)
                        .font(.headline.weight(.semibold)).lineLimit(3)
                    if let detail = reading?.compactDetail, !detail.isEmpty {
                        Text(detail).font(.caption).lineLimit(1).foregroundStyle(.white.opacity(0.8))
                    }
                }
            } else {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 7) {
                Image(systemName: symbol).font(.caption.weight(.semibold))
                    .padding(6).background(.white.opacity(0.17), in: Circle())
                Text(title).font(.subheadline.weight(.semibold))
                Spacer(minLength: 0)
                if let date = reading?.date {
                    Text(date, style: .relative).font(.caption2).foregroundStyle(.white.opacity(0.8))
                }
            }
            if let reading {
                Link(destination: reading.url) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(reading.headline).font(.headline.weight(.semibold)).lineLimit(family == .systemLarge ? 4 : 2)
                        if !reading.detail.isEmpty {
                            Text(reading.detail).font(.caption).foregroundStyle(.white.opacity(0.84)).lineLimit(2)
                        }
                        if let progress = reading.progress {
                            ProgressView(value: progress).tint(.white)
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }.privacySensitive()
                if !reading.metrics.isEmpty {
                    HStack(spacing: 6) {
                        ForEach(Array(reading.metrics.prefix(2).enumerated()), id: \.offset) { _, metric in
                            HStack(spacing: 5) {
                                Text("\(metric.1)").font(.subheadline.monospacedDigit().weight(.bold))
                                Text(metric.0).font(.caption2).lineLimit(1).minimumScaleFactor(0.7)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 5)
                            .background(.white.opacity(0.15), in: RoundedRectangle(cornerRadius: 9))
                        }
                    }.privacySensitive()
                }
            }
            if family == .systemLarge || reading == nil {
                Spacer(minLength: 0)
                HStack(spacing: 8) {
                    shortcut(first)
                    shortcut(second)
                }
            }
        }
            }
        }
        .widgetURL(reading?.url ?? first.2)
        .foregroundStyle(.white)
        .environment(\.layoutDirection, reading?.english == true ? .leftToRight : .rightToLeft)
        .containerBackground(for: .widget) {
            ZStack(alignment: .topTrailing) {
                LinearGradient(colors: [tint, tint.opacity(0.85), Color(white: 0.09)], startPoint: .topLeading, endPoint: .bottomTrailing)
                Circle().stroke(.white.opacity(0.08), lineWidth: 20).frame(width: 120, height: 120).offset(x: 35, y: -65)
            }.clipped()
        }
    }

    private func shortcut(_ item: (String, String, URL)) -> some View {
        Link(destination: item.2) {
            HStack(spacing: 6) {
                Image(systemName: item.1).font(.caption.weight(.semibold))
                Text(item.0).font(.caption.weight(.semibold)).lineLimit(2)
                Spacer(minLength: 0)
            }.padding(9).frame(maxWidth: .infinity, alignment: .leading)
                .background(.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 11))
        }
    }
}

/// CarPlay displays small widgets in a shared vehicle. Keep account-specific screens disfavored there.
extension WidgetConfiguration {
    func accountCarPlayPolicy() -> some WidgetConfiguration {
        if #available(iOS 17.0, *) {
            return disfavoredLocations(carPlayAccountLocations, for: [.systemSmall])
        }
        return self
    }
}

@available(iOS 17.0, *)
private var carPlayAccountLocations: [WidgetLocation] {
    if #available(iOS 26.0, *) { return [.carPlay] }
    return []
}
