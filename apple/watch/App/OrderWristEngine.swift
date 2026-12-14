import AppIntents
import SwiftUI
import WatchKit
import WidgetKit

// MARK: - The two taps (section 6.11), and «وين طلبي؟»
//
// Every tap goes through the kit's single function `WatchKitHaptic.play`. The cues are `OrderWristCues`: «نداء» when the
// order arrives (only if the wrist hears of it within 90 seconds), «تذكير» at a share collection's last quarter of an hour
// (only while this phone's share is not in). They are consumed from a small ledger so one never repeats, played when the app
// is on screen, when the iPhone sends a reading, and when the system grants the background refresh asked for at the next cue
// (the system decides the moment and may be late: a cue past its window is consumed, never played).
// The Live Activity's own alerts («وصل طلبك», «باقي ربع ساعة على القطّية») are the system's and may also tap the wrist; the
// once-per-event rule here cannot see them (see the README).

@MainActor
final class OrderWristHaptics {
    static let shared = OrderWristHaptics()
    private static let takenKey = "order.wrist.taken"
    private var loop: Task<Void, Never>?

    private var taken: Set<String> {
        get { Set(UserDefaults.standard.stringArray(forKey: Self.takenKey) ?? []) }
        set { UserDefaults.standard.set(Array(newValue.sorted().suffix(100)), forKey: Self.takenKey) }
    }

    /// Plays what is due now (once each), then asks for the next wake-up.
    func runDue(now: Date = Date()) async {
        let s = WatchVault.read()
        let cues = OrderWristCues.cues(s)
        let r = OrderWristCues.resume(cues, at: now, taken: taken)
        if !r.consume.isEmpty { taken.formUnion(r.consume.map(\.id)) }
        if let play = r.play { WatchKitHaptic.fire(play.kind, eventID: play.id, at: now, zone: s?.timeZone ?? .current) }
        if let wake = OrderWristCues.nextWake(cues, after: now, taken: taken) {
            WKApplication.shared().scheduleBackgroundRefresh(withPreferredDate: wake, userInfo: nil) { _ in }
        }
    }

    /// While the app is on screen: wait for the next cue and run again.
    func watchWhileVisible() {
        loop?.cancel()
        loop = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                await self.runDue()
                let wait = OrderWristCues.nextWake(OrderWristCues.cues(WatchVault.read()), after: Date(), taken: self.taken)?.timeIntervalSinceNow ?? 60
                try? await Task.sleep(nanoseconds: UInt64(min(max(wait, 1), 300) * 1_000_000_000))
            }
        }
    }

    func stopWatching() { loop?.cancel(); loop = nil }
}

// MARK: - Siri from the wrist: «وين طلبي؟»

/// Answers in words from the reading the watch already holds: the stage, or the share collection's time and count.
/// Nothing is fetched and nothing is changed.
struct WhereIsMyOrderIntent: AppIntent {
    static let title: LocalizedStringResource = "وين طلبي؟"
    static let description = IntentDescription("حالة طلبك وفق آخر قراءة وصلت من الجهاز المقترن.")
    static let openAppWhenRun = false

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let now = Date()
        let text = OrderWristText.current
        return .result(dialog: IntentDialog(stringLiteral: text.whereIsMyOrder(OrderWrist.face(WatchVault.read(), at: now), now: now)))
    }
}

struct OrderWatchShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: WhereIsMyOrderIntent(),
                    phrases: ["وين طلبي في \(.applicationName)", "طلبي في \(.applicationName)", "Where is my order in \(.applicationName)"],
                    shortTitle: "وين طلبي؟", systemImageName: "bag")
    }
}
