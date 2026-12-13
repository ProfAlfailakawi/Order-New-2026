import SwiftUI
import UserNotifications
import WatchKit

// MARK: - التراث on Apple Watch (level ج: the notification, the Live Activity, one face)
//
// A companion of the iPhone app: the stage of the person's one followed order in a word, a share collection's time and
// count, the notification's buttons. Follow only: no paying, ordering or cart from the wrist. No sign-in and no network:
// the iPhone hands over a ready reading (`OrderWatchLink` there, the kit's `WatchReceiver` here). See apple/watch/README.md.
// The Live Activity reaches the wrist by itself (its small Smart Stack view, apple/ios/App/OrderWidgets); nothing here draws it.

@main
struct OrderWatchApp: App {
    @WKApplicationDelegateAdaptor(OrderWatchDelegate.self) private var delegate

    init() {
        WatchKitConfig.relevanceKinds = [OrderWristKinds.face, OrderWristKinds.stack]
        #if DEBUG
        // `-OrderWristSample onTheWay|preparing|qatya|qatyaNear|draw|delivered|none|stale|signedout`: a reading for review on a simulator.
        WatchKitConfig.debugSeed = {
            guard let name = UserDefaults.standard.string(forKey: "OrderWristSample") else { return nil }
            return OrderWristSample.snapshot(name, at: Date())
        }
        #endif
        WatchReceiver.shared.activate()
    }

    var body: some Scene {
        WindowGroup {
            OrderRootView()
        }
        // The system wakes the app for data from the iPhone (a complication transfer) and for the refresh a cue asks for.
        .backgroundTask(.watchConnectivity) {
            await WatchReceiver.shared.drain()
            await OrderWristHaptics.shared.runDue()
        }
        .backgroundTask(.appRefresh) { _ in
            await OrderWristHaptics.shared.runDue()
        }
    }
}

/// Registers the notification buttons on the watch (the same table as the iPhone, `OrderAlerts`) and answers them.
final class OrderWatchDelegate: NSObject, WKApplicationDelegate, UNUserNotificationCenterDelegate {
    func applicationDidFinishLaunching() {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        let arabic = OrderWristText.current.arabic
        let categories = OrderAlerts.all.map { id in
            UNNotificationCategory(identifier: id,
                                   actions: OrderAlerts.buttons(id).map { UNNotificationAction(identifier: $0.id, title: $0.title(arabic: arabic), options: [.foreground]) },
                                   intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: OrderAlerts.placeholder(arabic: arabic), options: [])
        }
        center.setNotificationCategories(Set(categories))
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    /// A button or a tap: the app opens on one fixed card with «افتح على الآيفون». The notification's own text is not kept.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let category = response.notification.request.content.categoryIdentifier
        let action = response.actionIdentifier == UNNotificationDefaultActionIdentifier ? nil : response.actionIdentifier
        guard let route = OrderAlerts.route(category: category, action: action) else { return }
        await MainActor.run { OrderAlertInbox.shared.route = route }
    }
}

/// The route a notification asked for, shown once as a card.
@MainActor
final class OrderAlertInbox: ObservableObject {
    static let shared = OrderAlertInbox()
    @Published var route: OrderAlerts.Route?
}
