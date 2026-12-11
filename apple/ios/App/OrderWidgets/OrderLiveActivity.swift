import WidgetKit
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit

// MARK: - Live Activity: the order on its way (views in Shared/OrderLiveViews.swift)

@available(iOS 16.2, *)
struct OrderLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: OrderLiveAttributes.self) { context in
            let ref = context.attributes.identity.ref
            LiveFamily {
                OrderSmall(state: context.state, stale: context.isStale)
            } full: {
                OrderLockScreen(ref: ref, state: context.state, stale: context.isStale)
            }
            .widgetURL(OrderLink.url("track", item: ref))
        } dynamicIsland: { context in
            let s = context.state
            let ref = context.attributes.identity.ref
            let stale = context.isStale
            let track = OrderLink.url("track", item: ref)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Link(destination: track) { OrderGlyph(state: s, stale: stale).font(.title2).padding(.leading, 4) }
                        .accessibilityLabel(Text(verbatim: s.english ? "Track the order" : "تتبّع الطلب"))
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Link(destination: track) { OrderCount(state: s, stale: stale).padding(.trailing, 4) }
                }
                DynamicIslandExpandedRegion(.center) {
                    Link(destination: track) { OrderIslandCenter(ref: ref, state: s, stale: stale) }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    OrderIslandBottom(ref: ref, state: s, stale: stale)
                }
            } compactLeading: {
                OrderGlyph(state: s, stale: stale).accessibilityLabel(Text(verbatim: s.spoken(stale: stale)))
            } compactTrailing: {
                OrderCount(state: s, stale: stale, font: .system(.caption, design: .rounded).weight(.bold))
            } minimal: {
                OrderGlyph(state: s, stale: stale).accessibilityLabel(Text(verbatim: s.spoken(stale: stale)))
            }
            .keylineTint(OrderPalette.gold)
            .widgetURL(track)
        }
        .liveSmallFamily()
    }
}
#endif
