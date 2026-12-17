import WidgetKit
import SwiftUI
import AppIntents

@main
struct OrderWidgetsBundle: WidgetBundle {
    var body: some Widget {
        if #available(iOS 17.0, *) { OrderQuickAccessWidget() }
        OrderStatusWidget()
        if #available(iOS 17.0, *) { OrderCarWidget() }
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
    let state: OrderGlanceState
    var relevance: TimelineEntryRelevance? {
        guard case .reading(let g, let age, _) = state, age == .fresh, let o = g.focus, o.active else { return nil }
        return TimelineEntryRelevance(score: o.stage == "onTheWay" ? 100 : 40)
    }
    var link: URL { OrderLink.url("track", item: state.glance?.focus?.id) }
}

struct OrderProvider: TimelineProvider {
    func placeholder(in context: Context) -> OrderEntry { Self.sample }
    func getSnapshot(in context: Context, completion: @escaping (OrderEntry) -> Void) {
        let now = Date(), (glance, checkedAt) = Self.saved()
        completion(glance == nil && context.isPreview ? Self.sample : OrderEntry(date: now, state: .of(glance, checkedAt: checkedAt, now: now)))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<OrderEntry>) -> Void) {
        Task {
            let answer = await GlanceSource<OrderGlance>.order.refresh()
            let now = Date(), (glance, checkedAt) = Self.saved()
            let dates = GlanceSchedule.dates(now: now, updatedAt: (glance?.active ?? 0) > 0 ? checkedAt : nil, limits: OrderGlance.limits,
                                             moments: (glance?.moments(now: now) ?? []) + OrderDaylight.changes(after: now))
            completion(Timeline(entries: dates.map { OrderEntry(date: $0, state: .of(glance, checkedAt: checkedAt, now: $0)) },
                                policy: .after(GlanceSchedule.reload(now: now, active: (glance?.active ?? 0) > 0, failed: answer == .failed))))
        }
    }
    private static func saved() -> (OrderGlance?, Date) {
        if let s = GlanceSource<OrderGlance>.order.saved { return (s.reading, s.checkedAt) }
        // Signed in on this version with nothing to show is empty; the older reading speaks only before the first key.
        guard GlanceSource<OrderGlance>.order.vault.text(.key) == nil, let b = OrderShared.readBriefing() else { return (nil, Date()) }
        return (OrderGlance(briefing: b), b.updatedAt)
    }
    static let sample = OrderEntry(date: Date(), state: .reading(OrderGlance(english: Locale.preferredLanguages.first?.hasPrefix("ar") != true, active: 1, orders: sampleOrders), age: .fresh, checkedAt: nil))
    private static var sampleOrders: [OrderGlanceItem] {
        let en = Locale.preferredLanguages.first?.hasPrefix("ar") != true
        return [
            OrderGlanceItem(id: "a", ref: "ORD-1042", headline: en ? "Being prepared" : "قيد التجهيز", kind: "paid", active: true, stage: "preparing", next: en ? "Delivered" : "تم التوصيل", done: 3, total: 5),
            OrderGlanceItem(id: "b", ref: "ORD-0987", headline: en ? "Delivered" : "تم التوصيل", kind: "delivered", active: false, stage: "delivered", done: 4, total: 4),
            OrderGlanceItem(id: "c", ref: "ORD-0931", headline: en ? "Delivered" : "تم التوصيل", kind: "delivered", active: false, stage: "delivered", done: 4, total: 4),
        ]
    }
}

/// iOS 26 and later: the system hands the widgets their own push token; the next reading carries it to the server.
@available(iOS 26.0, *)
struct OrderWidgetPush: WidgetPushHandler {
    func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
        GlancePush.changed(pushInfo, source: GlanceSource<OrderGlance>.order)
    }
}

extension WidgetConfiguration {
    func orderPush() -> some WidgetConfiguration {
        if #available(iOS 26.0, *) { return pushHandler(OrderWidgetPush.self) }
        return self
    }
}

/// «أين وصل طلبي؟»
struct OrderStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrderStatus", provider: OrderProvider()) { entry in
            OrderStatusView(entry: entry).widgetURL(entry.link)
        }
        .configurationDisplayName("طلبي")
        .description("وين وصل طلبك، والخطوة الجاية.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline, .accessoryCircular])
        .accountCarPlayPolicy()
        .orderPush()
    }
}

/// «ما طلباتي الأخيرة؟» (the kind stays, so a widget already on a Home Screen stays too).
@available(iOS 17.0, *)
struct OrderQuickAccessWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrderQuickAccess", provider: OrderProvider()) { entry in
            OrderRecentView(entry: entry).widgetURL(entry.link)
        }
        .configurationDisplayName("طلباتي الأخيرة")
        .description("آخر ثلاث طلبات وحالة كل واحد منها.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .accountCarPlayPolicy()
        .orderPush()
    }
}

/// For CarPlay's widget screen: one word and one stage.
@available(iOS 17.0, *)
struct OrderCarWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrderCar", provider: OrderProvider()) { entry in
            OrderCarView(entry: entry).widgetURL(entry.link)
        }
        .configurationDisplayName("طلبي في السيارة")
        .description("حالة طلبك بكلمة كبيرة، تناسب شاشة السيارة.")
        .supportedFamilies([.systemSmall])
        .orderPush()
    }
}

private extension View {
    /// iOS 17+: containerBackground لكل الأحجام (شفاف لشاشة القفل). iOS 16: خلفية مع حشوة للأحجام الرئيسية فقط.
    @ViewBuilder func fieldBackground(_ family: WidgetFamily, at date: Date) -> some View {
        let isAccessory = family == .accessoryRectangular || family == .accessoryInline || family == .accessoryCircular
        if #available(iOS 17.0, *) {
            if isAccessory { self.containerBackground(for: .widget) { Color.clear } }
            else { self.containerBackground(for: .widget) { OrderDaylight(date: date) } }
        } else {
            if isAccessory { self } else { self.padding(16).background(OrderDaylight(date: date)) }
        }
    }
}

@available(iOS 17.0, *)
struct OrderRecentView: View {
    let entry: OrderEntry
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var mode
    var body: some View {
        OrderRecentFace(state: entry.state, now: entry.date, size: family == .systemSmall ? .small : family == .systemLarge ? .large : .medium, plain: mode != .fullColor,
                        row: { o, view in family == .systemSmall ? view : AnyView(Link(destination: OrderLink.url("track", item: o.id)) { view }) },
                        actions: family == .systemLarge ? AnyView(OrderWidgetButtons(state: entry.state, plain: mode != .fullColor, menuOnly: true)) : nil)
            .privacySensitive(entry.state != .empty)
            .fieldBackground(family, at: entry.date)
    }
}

@available(iOS 17.0, *)
struct OrderCarView: View {
    let entry: OrderEntry
    @Environment(\.widgetRenderingMode) private var mode
    var body: some View { OrderCarFace(state: entry.state, now: entry.date, plain: mode != .fullColor).fieldBackground(.systemSmall, at: entry.date) }
}

/// «تتبّع» opens this very order's page; «المنيو» opens the menu. Neither adds to the cart nor changes an order.
struct OrderWidgetButtons: View {
    let state: OrderGlanceState
    var plain = false
    var menuOnly = false
    private var en: Bool { state.english }

    var body: some View {
        HStack(spacing: 8) {
            if !menuOnly, let o = state.glance?.focus, o.active { Link(destination: OrderLink.url("track", item: o.id)) { pill(en ? "Track" : "تتبّع", "location.fill", filled: true) } }
            Link(destination: OrderLink.url("menu")) { pill(en ? "Menu" : "المنيو", "menucard", filled: false) }
        }
    }
    private func pill(_ words: String, _ symbol: String, filled: Bool) -> some View {
        Label(words, systemImage: symbol).font(.caption.weight(.bold)).lineLimit(1)
            .foregroundStyle(filled && !plain ? OrderPalette.deep : .white)
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background { if filled && !plain { Capsule().fill(OrderPalette.gold) } else { Capsule().strokeBorder(Color.white.opacity(0.5), lineWidth: 1) } }
    }
}

struct OrderStatusView: View {
    let entry: OrderEntry
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var mode

    private var en: Bool { entry.state.english }
    /// The order the Lock Screen speaks about; nil when there is none or the reading is too old to repeat.
    private var current: OrderGlanceItem? {
        if case .reading(let g, let age, _) = entry.state, age != .expired { return g.focus }
        return nil
    }
    private var old: Bool { if case .reading(_, .old, _) = entry.state { return true }; return false }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline:
                Label(current?.headline ?? OrderGlanceWords.ready(en), systemImage: OrderGlanceWords.symbol(current))
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .systemMedium:
                OrderStatusFace(state: entry.state, now: entry.date, wide: true, plain: mode != .fullColor, actions: AnyView(OrderWidgetButtons(state: entry.state, plain: mode != .fullColor)))
            default: OrderStatusFace(state: entry.state, now: entry.date, plain: mode != .fullColor)
            }
        }
        .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
        .privacySensitive(entry.state != .empty)
        .fieldBackground(family, at: entry.date)
    }

    @ViewBuilder private var circular: some View {
        if let o = current, o.active, o.total > 0, !old {
            Gauge(value: Double(min(o.done, o.total)), in: 0...Double(o.total)) { Image(systemName: OrderGlanceWords.symbol(o)) }
                .gaugeStyle(.accessoryCircularCapacity).widgetAccentable()
                .accessibilityLabel(Text(verbatim: OrderGlanceWords.spoken(o, english: en, now: entry.date)))
        } else {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: OrderGlanceWords.symbol(current)).font(.title3)
            }
            .accessibilityLabel(Text(verbatim: current?.headline ?? OrderGlanceWords.ready(en)))
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let o = current {
                Label(o.headline, systemImage: OrderGlanceWords.symbol(o)).font(.headline).lineLimit(1).minimumScaleFactor(0.75).widgetAccentable()
                let support = OrderGlance.support(o, english: en, now: entry.date)
                if !support.isEmpty { Text(support).font(.caption).lineLimit(1).minimumScaleFactor(0.8) }
                if old { Text(en ? "May be out of date" : "ممكن تغيّرت").font(.caption2).foregroundStyle(.secondary) }
                else if o.active, o.total > 0 { OrderSaduBand(done: o.done, total: o.total, plain: true, rightToLeft: !en) }
            } else {
                Text(entry.state == .empty ? OrderGlanceWords.ready(en) : OrderGlanceWords.expired(en)).font(.headline).lineLimit(2).minimumScaleFactor(0.8)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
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
