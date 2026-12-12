import WidgetKit
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit

// MARK: - Live Activity: the order, the share collection's time, the draw, the delivery appointment
// (the faces are in Shared/OrderLiveFaces.swift, the regions in Shared/OrderLiveViews.swift)

@available(iOS 16.2, *)
struct OrderLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: OrderLiveAttributes.self) { context in
            let ref = context.attributes.identity.ref
            // The reader passes the system's tinted/clear mode to the card (best effort: a no-op if a Live Activity never gets it).
            LiveRenderStyleReader { OrderLiveLockCard(ref: ref, orderId: context.attributes.identity.orderId, state: context.state, stale: context.isStale) }
                .widgetURL(OrderLink.url("track", item: ref))
        } dynamicIsland: { context in
            let s = context.state
            let ref = context.attributes.identity.ref
            let stale = context.isStale
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    LiveRenderStyleReader { OrderLiveExpanded(ref: ref, orderId: context.attributes.identity.orderId, state: s, stale: stale) }
                }
            } compactLeading: {
                LiveRenderStyleReader { OrderLiveCompactLeading(state: s, stale: stale) }
            } compactTrailing: {
                LiveRenderStyleReader { OrderLiveCompactTrailing(state: s, stale: stale) }
            } minimal: {
                LiveRenderStyleReader { OrderLiveMinimal(state: s, stale: stale) }
            }
            .keylineTint(OrderPalette.gold)
            .widgetURL(OrderLink.url("track", item: ref))
        }
        .liveSmallFamily()
    }
}
#endif
