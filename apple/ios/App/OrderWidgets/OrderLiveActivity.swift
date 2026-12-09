import WidgetKit
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit

// MARK: - Live Activity: the order on its way (Lock Screen + Dynamic Island)
//
// Drawn from `OrderLiveState` only: the order's number, the page's own status words and the step it is on. No amount, name,
// address or dish ever reaches the Lock Screen. Colours are the app's own palm green and brass (OrderPalette); no logo is drawn.
// Digits are Latin; the layout follows the language the words were written in (RTL for Arabic).

@available(iOS 16.2, *)
struct OrderLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: OrderLiveAttributes.self) { context in
            OrderLockScreen(ref: context.attributes.identity.ref, state: context.state, stale: context.isStale)
                .activityBackgroundTint(OrderPalette.deep)
                .activitySystemActionForegroundColor(OrderPalette.gold)
                .widgetURL(OrderLink.url("track", item: context.attributes.identity.ref))
        } dynamicIsland: { context in
            let s = context.state
            let ref = context.attributes.identity.ref
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    OrderGlyph(kind: s.kind).font(.title2).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    OrderCount(state: s).padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(spacing: 1) {
                        Text(s.headline).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                        if !ref.isEmpty { Text(verbatim: "#\(ref)").font(.caption2.monospacedDigit()).foregroundStyle(.secondary).privacySensitive() }
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 8) {
                        OrderTrack(state: s, compact: true)
                        OrderLiveButtons(ref: ref, english: s.english)
                    }
                    .environment(\.layoutDirection, s.english ? .leftToRight : .rightToLeft)
                }
            } compactLeading: {
                OrderGlyph(kind: s.kind)
            } compactTrailing: {
                Text(verbatim: s.total > 0 ? "\(s.done)/\(s.total)" : "")
                    .font(.system(.caption, design: .rounded).weight(.bold).monospacedDigit())
                    .foregroundStyle(OrderPalette.gold)
                    .environment(\.layoutDirection, .leftToRight)
            } minimal: {
                OrderGlyph(kind: s.kind)
            }
            .keylineTint(OrderPalette.gold)
            .widgetURL(OrderLink.url("track", item: context.attributes.identity.ref))
        }
    }
}

@available(iOS 16.2, *)
private struct OrderGlyph: View {
    let kind: String
    var body: some View {
        Image(systemName: symbol).foregroundStyle(OrderPalette.gold)
    }
    private var symbol: String {
        switch kind {
        case "paid": return "checkmark.seal.fill"
        case "qatya": return "person.2.fill"
        case "delivered": return "checkmark.circle.fill"
        case "cancelled", "failed": return "xmark.circle.fill"
        default: return "shippingbox.fill"
        }
    }
}

@available(iOS 16.2, *)
private struct OrderCount: View {
    let state: OrderLiveState
    var body: some View {
        if state.total > 0 {
            Text(verbatim: "\(state.done)/\(state.total)")
                .font(.system(.title3, design: .rounded).weight(.heavy).monospacedDigit())
                .foregroundStyle(OrderPalette.gold)
                .environment(\.layoutDirection, .leftToRight)
        }
    }
}

/// One capsule per step: brass when done, a brass outline on the current one, a quiet capsule for the rest.
@available(iOS 16.2, *)
private struct OrderTrack: View {
    let state: OrderLiveState
    var compact = false
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if state.total > 0 {
                HStack(spacing: 4) {
                    ForEach(0..<min(state.total, 8), id: \.self) { i in
                        Capsule()
                            .fill(i < state.done ? OrderPalette.gold : Color.white.opacity(0.22))
                            .overlay(Capsule().stroke(OrderPalette.gold, lineWidth: i == state.done && !state.isFinished ? 1.5 : 0))
                            .frame(height: compact ? 5 : 7)
                    }
                }
                .accessibilityElement()
                .accessibilityLabel(Text(verbatim: state.english ? "Step \(state.done) of \(state.total)" : "الخطوة \(state.done) من \(state.total)"))
            }
            if !state.stepLabel.isEmpty {
                Text(state.stepLabel).font(.caption.weight(.medium)).foregroundStyle(.white.opacity(0.85)).lineLimit(1).minimumScaleFactor(0.8)
            }
        }
    }
}

@available(iOS 16.2, *)
private struct OrderLockScreen: View {
    let ref: String
    let state: OrderLiveState
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Label(state.english ? "Your order" : "طلبك", systemImage: "shippingbox.fill")
                    .font(.system(.footnote, design: .rounded).weight(.bold))
                    .foregroundStyle(OrderPalette.gold)
                Spacer(minLength: 8)
                if !ref.isEmpty {
                    Text(verbatim: "#\(ref)").font(.system(.footnote, design: .rounded).weight(.semibold).monospacedDigit())
                        .foregroundStyle(.white.opacity(0.8)).privacySensitive()
                }
            }
            HStack(alignment: .center, spacing: 10) {
                OrderGlyph(kind: state.kind).font(.title)
                Text(state.headline)
                    .font(.system(.title3, design: .rounded).weight(.bold))
                    .foregroundStyle(.white).lineLimit(2).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
            }
            OrderTrack(state: state)
            OrderLiveButtons(ref: ref, english: state.english)
            if state.others > 0 {
                Text(verbatim: state.english ? "+\(state.others) more on their way" : "+\(state.others) طلبات أخرى بالطريق")
                    .font(.caption2.weight(.medium)).foregroundStyle(.white.opacity(0.75))
            }
            if stale {
                Text(state.english ? "May be out of date. Open the app to refresh." : "قد لا تكون الحالة محدّثة. افتح التطبيق لتحديثها.")
                    .font(.caption2).foregroundStyle(.white.opacity(0.7)).lineLimit(2)
            }
        }
        .padding(16)
        .environment(\.layoutDirection, state.english ? .leftToRight : .rightToLeft)
    }
}

/// iOS 17+: «تتبّع» (the order's tracking screen) and «إخفاء» (this order's card only). Neither touches the order,
/// the cart or a payment.
@available(iOS 16.2, *)
private struct OrderLiveButtons: View {
    let ref: String
    let english: Bool

    var body: some View {
        if #available(iOS 17.0, *) {
            HStack(spacing: 8) {
                Link(destination: OrderLink.url("track", item: ref)) {
                    Label(english ? "Track" : "تتبّع", systemImage: "location.viewfinder").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent).tint(OrderPalette.gold)
                Button(intent: HideOrderLiveActivityIntent()) {
                    Label(english ? "Hide" : "إخفاء", systemImage: "eye.slash").frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered).tint(.white)
            }
            .font(.caption.weight(.semibold))
            .labelStyle(.titleAndIcon)
        }
    }
}
#endif
