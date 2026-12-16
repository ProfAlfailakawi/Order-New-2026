import SwiftUI

// MARK: - The widgets' faces
//
// Plain SwiftUI, so the widget extension and the screenshot gallery draw the same thing. Palm-green ground, brass for what is
// done; the stages are one connected brass line. Colour never carries a meaning alone: every state has its word.

enum OrderGlanceState: Equatable {
    /// `checkedAt` is nil in the gallery of widgets.
    case reading(OrderGlance, age: GlanceAge, checkedAt: Date?)
    /// Never signed in, signed out, or no orders yet.
    case empty

    static func of(_ glance: OrderGlance?, checkedAt: Date, now: Date) -> OrderGlanceState {
        guard let glance, glance.focus != nil else { return .empty }
        return .reading(glance, age: glance.age(checkedAt: checkedAt, now: now), checkedAt: checkedAt)
    }
    var glance: OrderGlance? { if case .reading(let g, _, _) = self { return g }; return nil }
    var english: Bool { glance?.english ?? (Locale.preferredLanguages.first?.hasPrefix("ar") != true) }
}

enum OrderGlanceWords {
    static func ready(_ en: Bool) -> String { en ? "Ready for your order" : "جاهزين لطلبك" }
    static func expired(_ en: Bool) -> String { en ? "Open the app for your order’s latest stage" : "افتح التطبيق وشوف وين وصل طلبك" }
    static func mine(_ en: Bool) -> String { en ? "My order" : "طلبي" }
    static func recent(_ en: Bool) -> String { en ? "Recent orders" : "طلباتي الأخيرة" }
    static func symbol(_ o: OrderGlanceItem?) -> String {
        guard let o else { return "takeoutbag.and.cup.and.straw" }
        switch o.stage ?? o.kind {
        case "onTheWay": return "shippingbox"
        case "delivered": return "checkmark.circle"
        case "cancelled", "failed": return "xmark.circle"
        case "preparing": return "frying.pan"
        case "qatya": return "person.3"
        default: return "clock"
        }
    }
    static func spoken(_ o: OrderGlanceItem, english: Bool, now: Date) -> String {
        [o.headline, o.active && o.total > 0 ? (english ? "step \(o.done) of \(o.total)" : "الخطوة \(o.done) من \(o.total)") : "",
         OrderGlance.support(o, english: english, now: now)].filter { !$0.isEmpty }.joined(separator: english ? ", " : "، ")
    }
}

/// One connected brass line: a dot per stage, filled up to the one reached.
struct OrderStageLine: View {
    let done: Int
    let total: Int
    /// Tinted and clear Home Screens keep only the brightness of a colour.
    var plain = false
    var body: some View {
        let count = min(max(total, 1), 7), reached = min(max(done, 0), count)
        HStack(spacing: 0) {
            ForEach(0..<count, id: \.self) { i in
                if i > 0 { Rectangle().fill(i < reached ? on : off).frame(height: 2) }
                Circle().fill(i < reached ? on : off).frame(width: i == reached - 1 ? 9 : 6, height: i == reached - 1 ? 9 : 6)
            }
        }
        .frame(height: 10)
        .accessibilityHidden(true)
    }
    private var on: Color { plain ? .white : OrderPalette.gold }
    private var off: Color { .white.opacity(0.3) }
}

private struct OrderGlanceTitle: View {
    let text: String
    let symbol: String
    var plain = false
    var body: some View {
        Label(text, systemImage: symbol).font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
            .foregroundStyle(plain ? .white : OrderPalette.gold)
    }
}

private struct OrderGlanceAgeLine: View {
    let checkedAt: Date?
    let english: Bool
    var body: some View {
        if let checkedAt {
            (Text(english ? "Updated " : "آخر تحديث ") + Text(checkedAt, style: .time))
                .font(.caption2).foregroundStyle(.white.opacity(0.85)).lineLimit(1).minimumScaleFactor(0.8)
        }
    }
}

/// «أين وصل طلبي؟»
struct OrderStatusFace: View {
    let state: OrderGlanceState
    var now = Date()
    var wide = false
    var plain = false
    /// «تتبّع» and «المنيو», supplied by the widget (they run intents).
    var actions: AnyView? = nil

    private var en: Bool { state.english }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            switch state {
            case .reading(let g, let age, let checkedAt):
                if let o = g.focus, age != .expired {
                    HStack(spacing: 8) {
                        OrderGlanceTitle(text: OrderGlanceWords.mine(en), symbol: OrderGlanceWords.symbol(o), plain: plain)
                        Spacer(minLength: 0)
                        if wide, g.active > 1 {
                            Text(en ? "+\(g.active - 1) more" : "و\(g.active - 1) غيره").font(.caption).foregroundStyle(.white.opacity(0.85))
                        }
                    }
                    Spacer(minLength: 0)
                    Group {
                        Text(o.headline).font(wide ? .title2.weight(.bold) : .title3.weight(.bold)).foregroundStyle(.white)
                            .lineLimit(2).minimumScaleFactor(0.75)
                        let support = OrderGlance.support(o, english: en, now: now)
                        if !support.isEmpty { Text(support).font(.caption).foregroundStyle(.white.opacity(0.88)).lineLimit(wide ? 1 : 2).minimumScaleFactor(0.85) }
                    }
                    .opacity(age == .old ? 0.75 : 1)
                    if age == .old { OrderGlanceAgeLine(checkedAt: checkedAt, english: en).padding(.top, 2) }
                    else if o.active, o.total > 0 { OrderStageLine(done: o.done, total: o.total, plain: plain).padding(.top, 4) }
                } else { calm(OrderGlanceWords.expired(en)) }
            case .empty: calm(OrderGlanceWords.ready(en))
            }
            if let actions { actions.padding(.top, 4) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
    }

    @ViewBuilder private func calm(_ words: String) -> some View {
        OrderGlanceTitle(text: en ? "Alturath" : "التراث", symbol: OrderGlanceWords.symbol(nil), plain: plain)
        Spacer(minLength: 0)
        Text(words).font(wide ? .title3.weight(.bold) : .headline).foregroundStyle(.white).lineLimit(3).minimumScaleFactor(0.8)
    }
}

/// «ما طلباتي الأخيرة؟»: up to three, each opening its own order. Nothing here reorders or touches the cart.
struct OrderRecentFace: View {
    enum Size { case small, medium, large }
    let state: OrderGlanceState
    var now = Date()
    var size: Size = .medium
    var plain = false
    /// Wraps a row in the link to its order (the widget supplies it).
    var row: (OrderGlanceItem, AnyView) -> AnyView = { $1 }
    var actions: AnyView? = nil

    private var en: Bool { state.english }

    var body: some View {
        VStack(alignment: .leading, spacing: size == .large ? 12 : 6) {
            if case .reading(let g, let age, let checkedAt) = state, age != .expired {
                HStack {
                    OrderGlanceTitle(text: OrderGlanceWords.recent(en), symbol: "list.bullet", plain: plain)
                    Spacer(minLength: 0)
                    if age == .old, size != .small { OrderGlanceAgeLine(checkedAt: checkedAt, english: en) }
                }
                if size != .large { Spacer(minLength: 0) }
                ForEach(g.orders.prefix(size == .small ? 2 : 3), id: \.id) { o in
                    row(o, AnyView(line(o, old: age == .old)))
                    if size == .large, o.id != g.orders.prefix(3).last?.id { Rectangle().fill(.white.opacity(0.18)).frame(height: 1) }
                }
                Spacer(minLength: 0)
            } else {
                OrderGlanceTitle(text: OrderGlanceWords.recent(en), symbol: "list.bullet", plain: plain)
                Spacer(minLength: 0)
                Text(state == .empty ? (en ? "Your orders will appear here" : "طلباتك بتظهر هني") : OrderGlanceWords.expired(en))
                    .font(size == .small ? .headline : .title3.weight(.bold)).foregroundStyle(.white).lineLimit(3).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
            }
            if let actions { actions }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
    }

    private func line(_ o: OrderGlanceItem, old: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: OrderGlanceWords.symbol(o)).font(.footnote.weight(.semibold))
                    .foregroundStyle(o.active && !plain ? OrderPalette.gold : .white).frame(width: 18)
                VStack(alignment: .leading, spacing: 0) {
                    Text(o.headline).font(size == .large ? .headline : .subheadline.weight(.semibold)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.75)
                    if size == .small, !o.ref.isEmpty { number(o).font(.caption2) }
                }
                Spacer(minLength: 0)
                if size != .small, !o.ref.isEmpty { number(o).font(.caption) }
            }
            if size == .large, o.active, !old {
                let support = OrderGlance.support(o, english: en, now: now)
                if !support.isEmpty { Text(support).font(.caption).foregroundStyle(.white.opacity(0.85)).lineLimit(1) }
                if o.total > 0 { OrderStageLine(done: o.done, total: o.total, plain: plain) }
            }
        }
        .opacity(old ? 0.75 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: OrderGlanceWords.spoken(o, english: en, now: now)))
    }
    private func number(_ o: OrderGlanceItem) -> some View {
        Text(verbatim: o.ref).monospacedDigit().foregroundStyle(.white.opacity(0.85)).lineLimit(1).environment(\.layoutDirection, .leftToRight)
    }
}

/// For the car: the state's word and one stage, large, no number and nothing to press.
struct OrderCarFace: View {
    let state: OrderGlanceState
    var now = Date()
    var plain = false
    private var en: Bool { state.english }
    /// A reading too old to trust never says there is no order.
    private var words: String {
        if case .reading(let g, .expired, _) = state, g.active > 0 { return en ? "Status not updated" : "الحالة ما تحدّثت" }
        return en ? "No order on its way" : "ما في طلب بالطريق"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if case .reading(let g, let age, _) = state, age != .expired, let o = g.focus, o.active {
                Image(systemName: OrderGlanceWords.symbol(o)).font(.title2.weight(.semibold)).foregroundStyle(plain ? .white : OrderPalette.gold)
                Spacer(minLength: 0)
                Text(o.headline).font(.title.weight(.bold)).foregroundStyle(.white).lineLimit(2).minimumScaleFactor(0.6)
                Text(age == .old ? (en ? "May be out of date" : "ممكن تغيّرت") : o.total > 0 ? (en ? "Step \(o.done) of \(o.total)" : "الخطوة \(o.done) من \(o.total)") : "")
                    .font(.headline).foregroundStyle(.white.opacity(0.9)).lineLimit(1).minimumScaleFactor(0.7)
            } else {
                Image(systemName: OrderGlanceWords.symbol(nil)).font(.title2.weight(.semibold)).foregroundStyle(plain ? .white : OrderPalette.gold)
                Spacer(minLength: 0)
                Text(words).font(.title2.weight(.bold)).foregroundStyle(.white).lineLimit(2).minimumScaleFactor(0.7)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
        .accessibilityElement(children: .combine)
    }
}
