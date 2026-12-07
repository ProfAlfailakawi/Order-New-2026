import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Starts, updates and ends the order's Live Activity from the app only: no push token, no server, no App Group.
/// It starts only while one of the person's OWN orders is on its way, and ends when that order is delivered, cancelled or gone.
/// It never carries an amount, a name or an address (see `OrderLiveState`). No audio, no speech.
@MainActor
final class OrderLive {
    static let shared = OrderLive()
    /// An order's status only refreshes when the app loads it; past this the system marks the activity as possibly out of date.
    private static let staleAfter: TimeInterval = 45 * 60
    /// A delivered order's last word stays on the Lock Screen this long.
    private static let lingerAfterDelivery: TimeInterval = 15 * 60

    /// `orders` are the person's OWN orders (the caller guarantees it).
    func sync(orders: [OOrder], english: Bool) {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { endAll(final: nil); return }
        let running = Activity<OrderLiveAttributes>.activities.filter { $0.activityState == .active }
        for gone in Activity<OrderLiveAttributes>.activities where gone.activityState != .active {
            Task { await gone.end(nil, dismissalPolicy: .immediate) }
        }
        guard let now = OrderLiveBuild.active(orders, english: english) else {
            // Nothing on its way any more: say how the followed order ended, then let it go.
            for a in running {
                let last = OrderLiveBuild.finished(ref: a.attributes.identity.ref, in: orders, english: english)
                end(a, final: last)
            }
            return
        }
        let content = ActivityContent(state: now.state, staleDate: Date().addingTimeInterval(Self.staleAfter))
        // One activity, for the order that is on its way now; another number replaces it.
        for other in running where other.attributes.identity.ref != now.ref { end(other, final: nil) }
        if let current = running.first(where: { $0.attributes.identity.ref == now.ref }) {
            for extra in running.filter({ $0.attributes.identity.ref == now.ref }).dropFirst() { end(extra, final: nil) }
            Task { await current.update(content) }
        } else {
            do {
                _ = try Activity.request(attributes: OrderLiveAttributes(identity: OrderLiveIdentity(ref: now.ref)), content: content, pushType: nil)
            } catch {
                NSLog("[OrderLive] request failed: %@", String(describing: error))
            }
        }
        #endif
    }

    /// Another person, or nobody: nothing of the last person stays on the Lock Screen.
    func forget() {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        endAll(final: nil)
        #endif
    }

    #if canImport(ActivityKit)
    @available(iOS 16.2, *)
    private func endAll(final: OrderLiveState?) {
        for a in Activity<OrderLiveAttributes>.activities { end(a, final: final) }
    }

    @available(iOS 16.2, *)
    private func end(_ a: Activity<OrderLiveAttributes>, final: OrderLiveState?) {
        Task {
            if let final {
                let linger: ActivityUIDismissalPolicy = final.kind == "delivered" ? .after(Date().addingTimeInterval(Self.lingerAfterDelivery)) : .default
                await a.end(ActivityContent(state: final, staleDate: nil), dismissalPolicy: linger)
            } else {
                await a.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
    #endif
}
