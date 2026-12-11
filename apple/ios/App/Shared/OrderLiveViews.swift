#if os(iOS) && canImport(ActivityKit)
import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// MARK: - The Live Activity's views (Lock Screen, Dynamic Island regions, Apple Watch Smart Stack)
//
// Drawn from `OrderLiveState` only. No amount, name, address or dish ever reaches the Lock Screen. Colours are the app's
// own palm green and brass (OrderPalette); no logo is drawn. Every view sets its own direction and Latin digits, since
// the Dynamic Island's regions inherit neither. Kept here (not in the extension) so the app's debug gallery draws them.

@available(iOS 16.2, *)
struct OrderGlyph: View {
    let state: OrderLiveState
    var stale = false
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        Image(systemName: stale ? "clock.badge.exclamationmark" : symbol)
            .foregroundStyle(LiveDim.color(OrderPalette.gold, dimmed || stale))
    }
    private var symbol: String {
        switch state.stage ?? state.kind {
        case "paid": return "checkmark.seal.fill"
        case "qatya": return "person.2.fill"
        case "preparing": return "frying.pan.fill"
        case "onTheWay": return "car.fill"
        case "delivered": return "checkmark.circle.fill"
        case "cancelled", "failed": return "xmark.circle.fill"
        default: return "creditcard.fill"
        }
    }
}

/// «3/5», rolling to its new value; a stale card shows the clock instead of a number that may be old.
@available(iOS 16.2, *)
struct OrderCount: View {
    let state: OrderLiveState
    var stale = false
    var font: Font = .system(.title3, design: .rounded).weight(.heavy)
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        Group {
            if stale {
                Image(systemName: "clock.badge.exclamationmark").font(font)
            } else if state.total > 0 {
                Text(verbatim: "\(state.done)/\(state.total)").font(font).liveNumeric()
                    .environment(\.layoutDirection, .leftToRight)
            }
        }
        .foregroundStyle(LiveDim.color(OrderPalette.gold, dimmed || stale))
        .liveTypeCap()
        .accessibilityLabel(Text(verbatim: stale ? state.staleLine
            : (state.english ? "Step \(state.done) of \(state.total)" : "الخطوة \(state.done) من \(state.total)")))
    }
}

/// One capsule per step: brass when done, a brass outline on the current one, a quiet capsule for the rest.
@available(iOS 16.2, *)
struct OrderTrack: View {
    let state: OrderLiveState
    var height: CGFloat = 6
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        if state.total > 0 {
            HStack(spacing: 4) {
                ForEach(0..<min(state.total, 8), id: \.self) { i in
                    Capsule()
                        .fill(i < state.done ? LiveDim.color(OrderPalette.gold, dimmed) : Color.white.opacity(0.22))
                        .overlay(Capsule().stroke(LiveDim.color(OrderPalette.gold, dimmed), lineWidth: i == state.done && !state.isFinished ? 1.5 : 0))
                        .frame(height: height)
                }
            }
            .accessibilityHidden(true)
        }
    }
}

/// iOS 17+: «تتبّع», «اتصل» (only when the store's number is known) and «إخفاء» (this order's card only). None of them
/// touches the order, the cart or a payment.
@available(iOS 16.2, *)
struct OrderLiveButtons: View {
    let ref: String
    let state: OrderLiveState
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        if #available(iOS 17.0, *) {
            HStack(spacing: 8) {
                Link(destination: OrderLink.url("track", item: ref)) {
                    label(state.english ? "Track" : "تتبّع", "location.viewfinder")
                        .foregroundStyle(dimmed ? Color.white : OrderPalette.deep)
                        .background(dimmed ? Color.white.opacity(0.16) : OrderPalette.gold, in: Capsule())
                }
                if state.contact != nil, !state.isFinished {
                    Link(destination: OrderLink.url("call")) {
                        label(state.english ? "Call" : "اتصل", "phone.fill").foregroundStyle(.white).background(Color.white.opacity(0.16), in: Capsule())
                    }
                }
                Button(intent: HideOrderLiveActivityIntent(ref: ref)) {
                    label(state.english ? "Hide" : "إخفاء", "eye.slash").foregroundStyle(.white).background(Color.white.opacity(0.16), in: Capsule())
                }
                .buttonStyle(.plain)
            }
            .font(.caption.weight(.semibold))
        }
    }

    @ViewBuilder private func label(_ title: String, _ symbol: String) -> some View {
        Group {
            if typeSize.isAccessibilitySize {
                Image(systemName: symbol).accessibilityLabel(Text(verbatim: title))
            } else {
                Label(title, systemImage: symbol).labelStyle(.titleAndIcon).lineLimit(1)
            }
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity)
    }
}

/// The line under the track: that the reading may be old, else the shares of a split payment, else the next step.
@available(iOS 16.2, *)
struct OrderSubline: View {
    let state: OrderLiveState
    let stale: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Group {
            if stale { Text(verbatim: state.staleLine) }
            else if let shares = state.sharesLine { Text(verbatim: shares).privacySensitive().liveNumeric() }
            else if let next = state.nextLine, !typeSize.isAccessibilitySize { Text(verbatim: next) }
        }
        .font(.caption.weight(.medium))
        .foregroundStyle(.white.opacity(0.8))
        .lineLimit(1)
        .minimumScaleFactor(0.75)
    }
}

@available(iOS 16.2, *)
struct OrderLockScreen: View {
    let ref: String
    let state: OrderLiveState
    let stale: Bool
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            VStack(alignment: .leading, spacing: 7) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Label(state.english ? "Your order" : "طلبك", systemImage: "shippingbox.fill")
                        .font(.system(.footnote, design: .rounded).weight(.bold))
                        .foregroundStyle(LiveDim.color(OrderPalette.gold, dimmed))
                    if state.others > 0 {
                        Text(verbatim: "+\(state.others)").font(.caption2.weight(.bold)).liveNumeric().foregroundStyle(.white.opacity(0.7))
                    }
                    Spacer(minLength: 8)
                    if !ref.isEmpty {
                        Text(verbatim: "#\(ref)").font(.system(.footnote, design: .rounded).weight(.semibold).monospacedDigit())
                            .foregroundStyle(.white.opacity(0.8)).privacySensitive()
                    }
                }
                .lineLimit(1)
                HStack(spacing: 10) {
                    OrderGlyph(state: state).font(.title2)
                    Text(verbatim: state.headline)
                        .font(.system(.title3, design: .rounded).weight(.bold))
                        .foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.7)
                    Spacer(minLength: 0)
                    OrderCount(state: state, stale: stale, font: .system(.callout, design: .rounded).weight(.heavy))
                }
                OrderTrack(state: state)
                OrderSubline(state: state, stale: stale)
            }
            .liveSpoken(state.spoken(stale: stale))
            OrderLiveButtons(ref: ref, state: state)
        }
        .padding(14)
        .liveTypeCap()
        .liveDirection(english: state.english)
        .activityBackgroundTint(LiveDim.background(OrderPalette.deep, dimmed))
        .activitySystemActionForegroundColor(OrderPalette.gold)
    }
}

/// Apple Watch Smart Stack and CarPlay: the one thing that matters, designed for the small space.
@available(iOS 16.2, *)
struct OrderSmall: View {
    let state: OrderLiveState
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                OrderGlyph(state: state, stale: stale)
                Text(verbatim: state.headline).font(.headline).lineLimit(1).minimumScaleFactor(0.6)
            }
            if stale { Text(verbatim: state.english ? "May be old" : "قد تكون قديمة").font(.caption2).foregroundStyle(.secondary) }
            else {
                HStack(spacing: 6) {
                    OrderTrack(state: state, height: 4)
                    OrderCount(state: state, font: .caption2.weight(.bold))
                }
            }
        }
        .padding(8)
        .liveTypeCap()
        .liveDirection(english: state.english)
        .liveSpoken(state.spoken(stale: stale))
    }
}

// MARK: Dynamic Island regions

@available(iOS 16.2, *)
struct OrderIslandCenter: View {
    let ref: String
    let state: OrderLiveState
    let stale: Bool

    var body: some View {
        VStack(spacing: 1) {
            Text(verbatim: state.headline).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
            if stale { Text(verbatim: state.english ? "May be out of date" : "قد لا تكون محدّثة").font(.caption2).foregroundStyle(.secondary) }
            else if !ref.isEmpty { Text(verbatim: "#\(ref)").font(.caption2.monospacedDigit()).foregroundStyle(.secondary).privacySensitive() }
        }
        .liveTypeCap()
        .liveDirection(english: state.english)
        .liveSpoken(state.spoken(stale: stale))
    }
}

@available(iOS 16.2, *)
struct OrderIslandBottom: View {
    let ref: String
    let state: OrderLiveState
    let stale: Bool

    var body: some View {
        VStack(spacing: 7) {
            OrderTrack(state: state, height: 5)
            OrderSubline(state: state, stale: stale)
            OrderLiveButtons(ref: ref, state: state)
        }
        .liveTypeCap()
        .liveDirection(english: state.english)
    }
}
#endif
