#if os(iOS) && canImport(ActivityKit)
import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// MARK: - The Live Activity's regions (Lock Screen, Dynamic Island, Apple Watch Smart Stack)
//
// The faces themselves are in OrderLiveFaces.swift (shared with the screenshot gallery); this file only puts them inside the
// regions ActivityKit supplies and wires the three actions. No amount, name, address or dish ever reaches the Lock Screen.
// No logo is drawn. None of the actions touches the order, the cart or a payment.

/// iOS 17+: «تتبّع» opens the order's tracking page, «اتصل» only when the store settings hold a number, «إخفاء» ends this
/// moment's card on this device (the order itself does not change).
@available(iOS 16.2, *)
struct OrderLiveActions: View {
    let ref: String
    let state: OrderLiveState

    var body: some View {
        if #available(iOS 17.0, *) {
            OrderActionRow(state: state) { action, label in
                switch action {
                case .track: Link(destination: OrderLink.url("track", item: ref)) { label }
                case .call: Link(destination: OrderLink.url("call")) { label }
                case .hide: Button(intent: HideOrderLiveActivityIntent(ref: ref)) { label }.buttonStyle(.plain)
                }
            }
        }
    }
}

/// The Lock Screen banner, the Always-On display and (iOS 18) the Smart Stack and CarPlay small family.
@available(iOS 16.2, *)
struct OrderLiveLockCard: View {
    let ref: String
    var orderId: String? = nil
    let state: OrderLiveState
    let stale: Bool
    @Environment(\.isLuminanceReduced) private var dimmed
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        LiveFamily {
            OrderLiveCard(state: state, stale: stale, surface: .small)
                .activityBackgroundTint(dimmed ? .black : OrderLiveFace.ground(dark: true))
        } full: {
            OrderLiveCard(state: state, stale: stale, surface: dimmed ? .alwaysOn : .lockScreen) { OrderLiveActions(ref: ref, state: state) }
                .liveCelebration(OrderLiveBeauty.celebration(for: state, identity: OrderLiveIdentity(ref: ref, orderId: orderId), stale: stale),
                                 store: OrderLiveBeauty.store)
                .activityBackgroundTint(dimmed ? .black : OrderLiveFace.ground(dark: scheme == .dark))
                .activitySystemActionForegroundColor(scheme == .dark || dimmed ? OrderLiveColors.nightGold : OrderLiveColors.dayBrass)
        }
    }
}

/// The long-pressed island: the same card, in the one region that spans the island.
@available(iOS 16.2, *)
struct OrderLiveExpanded: View {
    let ref: String
    var orderId: String? = nil
    let state: OrderLiveState
    let stale: Bool
    var body: some View {
        OrderLiveCard(state: state, stale: stale, surface: .expanded) { OrderLiveActions(ref: ref, state: state) }
            .liveCelebration(OrderLiveBeauty.celebration(for: state, identity: OrderLiveIdentity(ref: ref, orderId: orderId), stale: stale, slot: "expanded"),
                             store: OrderLiveBeauty.store)
            .environment(\.colorScheme, .dark)
    }
}
#endif
