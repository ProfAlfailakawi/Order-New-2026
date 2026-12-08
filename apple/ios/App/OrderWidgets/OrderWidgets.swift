import WidgetKit
import SwiftUI
import AppIntents

@main
struct OrderWidgetsBundle: WidgetBundle {
    var body: some Widget {
        OrderStatusWidget()
        if #available(iOSApplicationExtension 18.0, *) { NewOrderControl() }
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
                                      active: 1, activeLabel: "طلب بالطريق", destination: "track", english: false)
}

struct OrderStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrderStatus", provider: OrderProvider()) { entry in
            OrderStatusView(entry: entry).widgetURL(OrderLink.url(entry.briefing?.destination ?? "track"))
        }
        .configurationDisplayName("طلباتي")
        .description("حالة طلبك الحالي أو آخر طلب.")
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

    private var small: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(title, systemImage: "shippingbox").font(.caption.weight(.semibold)).foregroundStyle(OrderPalette.gold)
            Spacer(minLength: 0)
            if let b = entry.briefing {
                Text(b.headline).font(.headline).foregroundStyle(.white).lineLimit(2)
                if !b.ref.isEmpty { Text("#\(b.ref)").font(.caption.monospacedDigit()).foregroundStyle(.white.opacity(0.8)) }
                if !b.detail.isEmpty { Text(b.detail).font(.caption2).foregroundStyle(.white.opacity(0.75)).lineLimit(2) }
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
                    if !b.detail.isEmpty { Text(b.detail).font(.caption).foregroundStyle(.white.opacity(0.8)).lineLimit(2) }
                } else { Text(openText).font(.title3.weight(.bold)).foregroundStyle(.white) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let b = entry.briefing {
                VStack(alignment: .leading, spacing: 1) {
                    Text("\(b.active)").font(.title.weight(.bold).monospacedDigit()).foregroundStyle(b.active > 0 ? OrderPalette.gold : .white)
                    Text(b.activeLabel).font(.caption2).foregroundStyle(.white.opacity(0.75)).lineLimit(2)
                    if !b.ref.isEmpty { Text("#\(b.ref)").font(.caption2.monospacedDigit()).foregroundStyle(.white.opacity(0.7)).padding(.top, 4) }
                }
                .frame(width: 112, alignment: .leading)
            }
        }
    }
}
