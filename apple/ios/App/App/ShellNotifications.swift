import UIKit
@preconcurrency import UserNotifications

/// Action buttons on the app's notifications («افتح»، «طلباتي»). The server marks a push with this category
/// (`aps.category`); a push without it (or an older server) shows no buttons, exactly as before.
/// Both buttons only open the app: no action here changes data, so nothing can be sent twice or without the person.
/// Capacitor's own notification handler stays the delegate: it still gets every tap and the page still opens the
/// linked address; this wrapper only answers its own «طلباتي» button.
@MainActor
final class ShellNotifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = ShellNotifications()
    static let categoryID = "ORDER_ALERT"
    static let openAction = "open"
    static let alertsAction = "destination"
    /// «طلباتي»: the shell's own destination.
    static let alertsDestination = "track"

    /// The wrapped delegate lives in a lock-protected box so the nonisolated delegate callbacks (which UserNotifications
    /// may call on any queue) never need `MainActor.assumeIsolated`, which traps off the main thread.
    private final class Box: @unchecked Sendable {
        private let lock = NSLock()
        private weak var _inner: UNUserNotificationCenterDelegate?
        var inner: UNUserNotificationCenterDelegate? { lock.lock(); defer { lock.unlock() }; return _inner }
        func set(_ d: UNUserNotificationCenterDelegate?) { lock.lock(); _inner = d; lock.unlock() }
    }
    private nonisolated let box = Box()

    /// Button words follow the device language (the shell has no page language yet at launch, when the categories are registered).
    private static var arabic: Bool { Locale.preferredLanguages.first?.hasPrefix("ar") ?? true }

    static func registerCategories() {
        let open = UNNotificationAction(identifier: openAction, title: arabic ? "افتح" : "Open", options: [.foreground])
        let alerts = UNNotificationAction(identifier: alertsAction, title: arabic ? "طلباتي" : "My orders", options: [.foreground])
        let category = UNNotificationCategory(identifier: categoryID, actions: [open, alerts], intentIdentifiers: [],
                                              hiddenPreviewsBodyPlaceholder: arabic ? "تنبيه جديد" : "New alert", options: [])
        let center = UNUserNotificationCenter.current()
        center.getNotificationCategories { existing in
            var all = existing.filter { $0.identifier != categoryID }
            all.insert(category)
            center.setNotificationCategories(all)
        }
    }

    /// Wraps Capacitor's router once it is the delegate; wraps again if something replaces us. Idempotent; safe on every page message.
    func installIfNeeded() {
        let center = UNUserNotificationCenter.current()
        guard let current = center.delegate, current !== self else { return }
        box.set(current)
        center.delegate = self
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        let target = box.inner
        if let target, target.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:willPresent:withCompletionHandler:))) {
            target.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
        } else {
            completionHandler([.banner, .list])
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        if response.actionIdentifier == Self.alertsAction {
            DispatchQueue.main.async {
                ShellModel.shared.whenSignedIn { ShellModel.shared.open(Self.alertsDestination) }
                completionHandler()
            }
            return
        }
        let target = box.inner
        if let target, target.responds(to: #selector(UNUserNotificationCenterDelegate.userNotificationCenter(_:didReceive:withCompletionHandler:))) {
            target.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
        } else { completionHandler() }
    }
}
