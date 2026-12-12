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
            OrderLiveLockCard(ref: ref, state: context.state, stale: context.isStale)
                .widgetURL(OrderLink.url("track", item: ref))
        } dynamicIsland: { context in
            let s = context.state
            let ref = context.attributes.identity.ref
            let stale = context.isStale
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    OrderLiveExpanded(ref: ref, state: s, stale: stale)
                }
            } compactLeading: {
                OrderLiveCompactLeading(state: s, stale: stale)
            } compactTrailing: {
                OrderLiveCompactTrailing(state: s, stale: stale)
            } minimal: {
                OrderLiveMinimal(state: s, stale: stale)
            }
            .keylineTint(OrderPalette.gold)
            .widgetURL(OrderLink.url("track", item: ref))
        }
        .liveSmallFamily()
    }
}
#endif
