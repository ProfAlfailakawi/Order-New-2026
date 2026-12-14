import SwiftUI

// MARK: - One screen (level ج)
//
// The hero is one word (the stage) or one count (a share collection's time). Under it at most two plain lines (steps,
// shares in) and one button that opens the iPhone. Nothing redraws each second except the system's own count; on the
// dimmed Always-On display the count becomes a still word. Follow only: «ادفع حصتي» opens the iPhone, it never pays.

struct OrderRootView: View {
    @ObservedObject private var receiver = WatchReceiver.shared
    @ObservedObject private var inbox = OrderAlertInbox.shared
    @Environment(\.scenePhase) private var scenePhase
    private let text = OrderWristText.current

    var body: some View {
        NavigationStack {
            TimelineView(.everyMinute) { context in
                OrderPage(snapshot: receiver.snapshot, now: context.date, text: text)
            }
        }
        .containerBackground(OrderWristStyle.field, for: .navigation)
        .tint(OrderWristStyle.gold)
        .watchKitTheme(OrderWristStyle.theme)
        .watchLanguage(arabic: text.arabic)
        .sheet(item: Binding(get: { inbox.route.map(AlertCard.init) }, set: { inbox.route = $0?.route })) { card in
            AlertSheet(route: card.route, text: text)
                .watchKitTheme(OrderWristStyle.theme)
                .watchLanguage(arabic: text.arabic)
        }
        .onAppear { receiver.ask(); OrderWristHaptics.shared.watchWhileVisible() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { receiver.ask(); OrderWristHaptics.shared.watchWhileVisible() } else { OrderWristHaptics.shared.stopWatching() }
        }
        .onChange(of: receiver.snapshot) { _, _ in Task { await OrderWristHaptics.shared.runDue() } }
    }
}

private struct AlertCard: Identifiable {
    let route: OrderAlerts.Route
    var id: String { route.rawValue }
}

private struct OrderPage: View {
    let snapshot: WatchSnapshot?
    let now: Date
    let text: OrderWristText

    var body: some View {
        let face = OrderWrist.face(snapshot, at: now)
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                switch face {
                case .order(let f):
                    StageCard(facts: f, text: text)
                    PhoneButton(label: text.openOnPhone, route: "track")
                case .qatya(let f, let end):
                    QatyaCard(facts: f, end: end, now: now, text: text)
                    PhoneButton(label: f.myShare == "unpaid" ? text.payMyShare : text.openOnPhone, route: "track")
                case .delivered:
                    DeliveredCard(text: text)
                case .state(let day):
                    if let lines = text.card(for: day, now: now, zone: snapshot?.timeZone ?? .current) {
                        WatchKitStateCard(symbol: OrderWristStyle.symbol(for: day), lines: lines)
                    }
                }
                if let s = snapshot, s.status == .signedIn, case .order = face {
                    WatchKitUpdatedLine(readAt: s.readAt, now: now, zone: s.timeZone, words: text.kit)
                } else if let s = snapshot, s.status == .signedIn, case .qatya = face {
                    WatchKitUpdatedLine(readAt: s.readAt, now: now, zone: s.timeZone, words: text.kit)
                }
                WatchKitQuietHoursLink(arabic: text.kit.arabic)
            }
            .padding(.horizontal, 2)
        }
        .navigationTitle(text.appName)
    }
}

private struct Card<Content: View>: View {
    @Environment(\.watchKitTheme) private var theme
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 4) { content }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background { RoundedRectangle(cornerRadius: 16, style: .continuous).fill(theme.card) }
            .overlay { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(theme.accent.opacity(0.4), lineWidth: 1) }
    }
}

private struct StageCard: View {
    let facts: OrderWristFacts
    let text: OrderWristText
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        Card {
            Label(text.yourOrder, systemImage: OrderWristStyle.symbol(for: .order(facts)))
                .font(.caption2.weight(.semibold))
                .foregroundStyle(theme.accent)
            Text(facts.moment == "lottery" ? (facts.lottery == "ready" ? text.drawReady : text.drawWaiting) : text.stage(facts.stage))
                .font(.system(.title2, design: .rounded).weight(.semibold))
                .foregroundStyle(theme.highlight)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
            if facts.stepsTotal > 0 {
                Text(text.steps(facts.stepsDone, of: facts.stepsTotal)).font(.footnote).foregroundStyle(.secondary)
            }
            if facts.others > 0 {
                Text(text.others(facts.others)).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

private struct QatyaCard: View {
    let facts: OrderWristFacts
    let end: Date
    let now: Date
    let text: OrderWristText
    @Environment(\.isLuminanceReduced) private var dimmed
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        Card {
            Label(text.sharesLeft, systemImage: OrderWristStyle.qatyaSymbol)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(theme.accent)
            if end <= now {
                Text(text.shareTimeUp).font(.headline).foregroundStyle(theme.near)
            } else if dimmed {
                Text(WatchDeadline.coarse(end.timeIntervalSince(now), words: text.kit))
                    .font(.system(.title2, design: .rounded).weight(.semibold))
                    .foregroundStyle(theme.highlight)
            } else {
                Text(timerInterval: now...end, countsDown: true)
                    .font(.system(.title2, design: .rounded).weight(.semibold).monospacedDigit())
                    .foregroundStyle(end.timeIntervalSince(now) <= OrderWrist.qatyaNear ? theme.near : theme.highlight)
                    .clockDirection()
            }
            if let all = facts.sharesTotal {
                Text(text.paid(facts.sharesPaid ?? 0, of: all)).font(.footnote)
            }
            if let mine = facts.myShare {
                Text(mine == "paid" ? text.mySharePaid : text.myShareUnpaid).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

private struct DeliveredCard: View {
    let text: OrderWristText
    @Environment(\.watchKitTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.isLuminanceReduced) private var dimmed
    @State private var shown = false

    var body: some View {
        Card {
            Image(systemName: "checkmark.circle.fill")
                .font(.title2)
                .foregroundStyle(theme.accent)
                .scaleEffect(shown || reduceMotion || dimmed ? 1 : 0.6)
                .animation(reduceMotion ? nil : .spring(duration: 0.6), value: shown)
            Text(text.delivered).font(.headline)
        }
        .onAppear { shown = true }
    }
}

/// «افتح على الآيفون» with the app's own label: offers the iPhone a handoff to one screen name (never a record).
private struct PhoneButton: View {
    let label: String
    let route: String
    @State private var active = false
    private let activityType = WatchHandoff.activityType(bundleID: "com.dralfailakawi.alturath")

    var body: some View {
        Button {
            active = true
            Task { try? await Task.sleep(nanoseconds: 30_000_000_000); active = false }
        } label: {
            Label(label, systemImage: "iphone")
        }
        .userActivity(activityType, isActive: active) { activity in
            activity.isEligibleForHandoff = true
            activity.userInfo = [WatchHandoff.routeKey: WatchHandoff.route(route) ?? ""]
            activity.title = label
        }
    }
}

/// A notification opened on the wrist: one fixed card in the watch's own words, and the way to the iPhone.
private struct AlertSheet: View {
    let route: OrderAlerts.Route
    let text: OrderWristText

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                switch route {
                case .diwaniya:
                    WatchKitStateCard(symbol: OrderWristStyle.qatyaSymbol, lines: .init(title: text.joinWaiting, detail: text.joinDetail, footnote: nil))
                case .reorder:
                    WatchKitStateCard(symbol: "arrow.clockwise", lines: .init(title: text.reorderTitle, detail: text.reorderDetail, footnote: nil))
                case .track, .open:
                    WatchKitStateCard(symbol: OrderWristStyle.orderSymbol, lines: .init(title: text.yourOrder, detail: text.trackDetail, footnote: nil))
                }
                PhoneButton(label: text.openOnPhone, route: OrderAlerts.handoff(route))
            }
        }
    }
}
