import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Starts and updates the order's Live Activity locally and registers its ActivityKit token for server status pushes.
/// It starts only while one of the person's OWN orders is on its way, and ends when that order is delivered, cancelled or gone.
/// It never carries an amount, a name or an address (see `OrderLiveState`). No audio, no speech.
@MainActor
final class OrderLive {
    static let shared = OrderLive()
    /// An order's status only refreshes when the app loads it; past this the system marks the activity as possibly out of date.
    private static let staleAfter: TimeInterval = 45 * 60
    private var tokenTasks: [String: Task<Void, Never>] = [:]
    private var registeredTokens: [String: String] = [:]
    private var followedPhone: String?
    /// After a refusal or after the attempts ran out, a sync does not ask again before this time.
    private var retryNotBefore: [String: Date] = [:]
    /// Activities the server will not take (the order's follower cap): never asked for again.
    private var refused: Set<String> = []

    /// `orders` are the person's OWN orders (the caller guarantees it).
    func sync(orders: [OOrder], english: Bool) {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { endAll(final: nil); return }
        let running = Activity<OrderLiveAttributes>.activities.filter { $0.activityState == .active }
        // Ended by the server or the system: let it go, and its kept token with it (the server is told too).
        for gone in Activity<OrderLiveAttributes>.activities where gone.activityState != .active { end(gone, final: nil) }
        // A kept token whose activity no longer exists at all (dismissed, or gone across a relaunch).
        let known = Set(Activity<OrderLiveAttributes>.activities.map(\.id))
        for id in OrderLiveTokens.load().activityIDs where !known.contains(id) { unregister(activityID: id) }
        guard let phone = OrderNative.shared.phone, phone.count == 8,
              let now = OrderLiveBuild.active(orders, english: english) else {
            // Nothing on its way any more: say how the followed order ended, then let it go.
            for a in running {
                let last = OrderLiveBuild.finished(ref: a.attributes.identity.ref, in: orders, english: english)
                end(a, final: last)
            }
            return
        }
        // The person pressed «إخفاء» for this order: no card, and no more server pushes for it, until another order.
        if OrderLiveHide.isHidden(ref: now.ref, stored: UserDefaults.standard.string(forKey: OrderLiveHide.defaultsKey)) {
            endAll(final: nil)
            return
        }
        if followedPhone != phone {
            // Only a real change of person drops the tokens. The first sync after a launch (nothing followed yet) keeps
            // the ones kept on disk: the activity still running for this person goes on receiving pushes.
            if followedPhone != nil { unregisterAll() }
            followedPhone = phone
        }
        let content = ActivityContent(state: now.state, staleDate: Date().addingTimeInterval(Self.staleAfter))
        // One activity, for the order that is on its way now; another number replaces it.
        for other in running where other.attributes.identity.ref != now.ref { end(other, final: nil) }
        if let current = running.first(where: { $0.attributes.identity.ref == now.ref }) {
            for extra in running.filter({ $0.attributes.identity.ref == now.ref }).dropFirst() { end(extra, final: nil) }
            Task { await current.update(content) }
            observeToken(for: current, orderID: now.id, phone: phone, english: english)
        } else {
            do {
                let activity = try Activity.request(attributes: OrderLiveAttributes(identity: OrderLiveIdentity(ref: now.ref)), content: content, pushType: .token)
                observeToken(for: activity, orderID: now.id, phone: phone, english: english)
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
        unregisterAll()
        followedPhone = nil
        endAll(final: nil)
        // A «إخفاء» belongs to the person who pressed it: the next person starts with a clean slate.
        UserDefaults.standard.removeObject(forKey: OrderLiveHide.defaultsKey)
        #endif
    }

    /// The Live Activity's «إخفاء» button (HideOrderLiveActivityIntent): ends the card on this device and unregisters its
    /// push token, for the order it shows. Nothing about the order itself changes.
    func hideForNow() {
        #if canImport(ActivityKit)
        guard #available(iOS 16.2, *) else { return }
        if let ref = Activity<OrderLiveAttributes>.activities.first(where: { $0.activityState == .active })?.attributes.identity.ref {
            UserDefaults.standard.set(ref, forKey: OrderLiveHide.defaultsKey)
        }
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
        unregister(activityID: a.id)
        Task {
            if let final {
                // Same as the server's end push: 15 minutes after delivery, at once after a cancel or a failure.
                let linger = final.lingerAfterEnd
                let policy: ActivityUIDismissalPolicy = linger > 0 ? .after(Date().addingTimeInterval(linger)) : .immediate
                await a.end(ActivityContent(state: final, staleDate: nil), dismissalPolicy: policy)
            } else {
                await a.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    @available(iOS 16.2, *)
    private func observeToken(for activity: Activity<OrderLiveAttributes>, orderID: String, phone: String, english: Bool) {
        let id = activity.id
        guard tokenTasks[id] == nil else { return }
        if refused.contains(id) { return }
        if let wait = retryNotBefore[id], wait > Date() { return }
        let ref = activity.attributes.identity.ref
        tokenTasks[id] = Task { [weak self] in
            guard let self else { return }
            if let token = activity.pushToken,
               !(await self.registerUntilSuccessful(token, activityID: id, ref: ref, orderID: orderID, phone: phone, english: english)) {
                self.tokenTasks[id] = nil
                return
            }
            for await token in activity.pushTokenUpdates {
                if Task.isCancelled { break }
                guard await self.registerUntilSuccessful(token, activityID: id, ref: ref, orderID: orderID, phone: phone, english: english) else {
                    self.tokenTasks[id] = nil
                    return
                }
            }
            self.tokenTasks[id] = nil
        }
    }

    private func registerUntilSuccessful(_ tokenData: Data, activityID: String, ref: String, orderID: String, phone: String, english: Bool) async -> Bool {
        let token = tokenData.map { String(format: "%02x", $0) }.joined()
        guard !token.isEmpty else { return false }
        var attempt = 0
        while !Task.isCancelled {
            do {
                try await OrderNative.shared.api.sendIgnoringBody("POST", "/native/track/live-activity/register", json: [
                    "phone": phone, "orderId": orderID, "activityId": activityID,
                    "token": token, "language": english ? "en" : "ar",
                ])
                guard !Task.isCancelled else {
                    await unregister(activityID: activityID, token: token)
                    return false
                }
                registeredTokens[activityID] = token
                var kept = OrderLiveTokens.load()
                kept.record(ref: ref, activityID: activityID, token: token)
                kept.save()
                retryNotBefore[activityID] = nil
                return true
            } catch {
                let kit = KitAPI.classify(error)
                if kit == .cancelled { return false }
                attempt += 1
                switch OrderLiveRetry.verdict(status: Self.httpStatus(of: kit), attempt: attempt) {
                case .rejected:
                    // Ownership and malformed requests will not recover by retrying; a later sync may ask again.
                    NSLog("[OrderLive] token registration rejected: %@", String(describing: kit))
                    retryNotBefore[activityID] = Date().addingTimeInterval(OrderLiveRetry.rejectedCooldown)
                    return false
                case .throttled:
                    NSLog("[OrderLive] token registration throttled; waiting out the window")
                    retryNotBefore[activityID] = Date().addingTimeInterval(OrderLiveRetry.throttledCooldown)
                    return false
                case .capped:
                    NSLog("[OrderLive] token registration refused: the order has its full set of followers")
                    refused.insert(activityID)
                    return false
                case .exhausted:
                    NSLog("[OrderLive] token registration gave up after %d attempts: %@", attempt, String(describing: kit))
                    retryNotBefore[activityID] = Date().addingTimeInterval(OrderLiveRetry.exhaustedCooldown)
                    return false
                case .retry(let after):
                    NSLog("[OrderLive] token registration failed; retry %d in %.0fs: %@", attempt, after, String(describing: kit))
                    do { try await Task.sleep(nanoseconds: UInt64(after * 1_000_000_000)) } catch { return false }
                }
            }
        }
        return false
    }

    /// The HTTP status behind a classified failure; nil when no answer came (offline, timeout, unknown transport error).
    private static func httpStatus(of error: KitError) -> Int? {
        switch error {
        case .unauthorized: return 401
        case .forbidden: return 403
        case .notFound: return 404
        case .conflict: return 409
        case .server(let code, _): return code > 0 ? code : nil
        case .decoding, .invalidURL: return 400
        case .offline, .timeout, .cancelled: return nil
        }
    }

    private func unregisterAll() {
        let ids = Set(registeredTokens.keys).union(tokenTasks.keys).union(OrderLiveTokens.load().activityIDs)
        for activityID in ids { unregister(activityID: activityID) }
    }

    private func unregister(activityID: String) {
        tokenTasks.removeValue(forKey: activityID)?.cancel()
        retryNotBefore[activityID] = nil
        // After a cold launch the in-memory list is empty: the token kept on disk still names the activity.
        var kept = OrderLiveTokens.load()
        let token = registeredTokens.removeValue(forKey: activityID) ?? kept.token(activityID: activityID)
        kept.remove(activityID: activityID)
        kept.save()
        guard let token else { return }
        Task { await unregister(activityID: activityID, token: token) }
    }

    private func unregister(activityID: String, token: String) async {
        var delay: UInt64 = 1_000_000_000
        for attempt in 0..<5 {
            do {
                try await OrderNative.shared.api.sendIgnoringBody("POST", "/native/track/live-activity/unregister", json: ["activityId": activityID, "token": token])
                return
            } catch {
                if attempt == 4 { NSLog("[OrderLive] token unregister failed: %@", String(describing: error)); return }
                do { try await Task.sleep(nanoseconds: delay) } catch { return }
                delay = min(delay * 2, 16_000_000_000)
            }
        }
    }
    #endif
}
