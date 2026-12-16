#if canImport(SwiftUI)
import SwiftUI

// MARK: - The faces of Order's Live Activity (plan 4: one hero, the app's identity, every surface)
//
// Built on LiveActivityKit's patterns and shapes. Foundation and SwiftUI only (no ActivityKit, no WidgetKit), so the widget
// extension, the app and the screenshot gallery on the Mac draw the very same views.
//
// What reaches a screen: the status words the person's own «طلباتي» already shows, a count of shares, a time, a few fixed
// phrases. Never an amount, a name, an address, a phone or a dish. No payment action, no payment link, no loyalty. No image:
// the glyphs are SF Symbols and the colours are the store's own (DESIGN.md and OrderPalette); no logo.

enum OrderLiveColors {
    /// `OrderPalette.deep` (the Lock Screen's night ground) and DESIGN.md's night gold, saffron and green.
    static let deep = Color(red: 14 / 255, green: 31 / 255, blue: 23 / 255)
    static let nightGold = Color(red: 231 / 255, green: 191 / 255, blue: 94 / 255)
    static let nightSaffron = Color(red: 233 / 255, green: 185 / 255, blue: 73 / 255)
    static let nightGreen = Color(red: 127 / 255, green: 211 / 255, blue: 168 / 255)
    /// DESIGN.md's day colours: `--sd-ivory`, `--brass-ink`, `--sd-saffron`, `--rf-green`; and `--rf-red` for both.
    static let ivory = Color(red: 255 / 255, green: 250 / 255, blue: 240 / 255)
    static let dayBrass = Color(red: 118 / 255, green: 86 / 255, blue: 34 / 255)
    static let daySaffron = Color(red: 200 / 255, green: 148 / 255, blue: 47 / 255)
    static let dayGreen = Color(red: 31 / 255, green: 77 / 255, blue: 46 / 255)
    static let red = Color(red: 200 / 255, green: 64 / 255, blue: 47 / 255)
}

/// What the card is made of right now: the pattern summary, and the one thing that must keep ticking by itself.
enum OrderFaceTimer: Equatable {
    /// The share collection: counts down on its own between pushes.
    case countdown(since: Date, until: Date)
    /// The delivery appointment: a time of day in Kuwait, true until the day it names.
    case clock(Date)
}

enum OrderLiveFace {
    // MARK: Identity

    /// The store's own colours, by appearance. The symbol and the shape follow the moment: the order travels a trail of dots,
    /// a share collection drains, the draw is a short path.
    static func theme(for state: OrderLiveState, dark: Bool) -> LiveTheme {
        let accent = dark ? OrderLiveColors.nightGold : OrderLiveColors.dayBrass
        let warm = dark ? OrderLiveColors.nightSaffron : OrderLiveColors.daySaffron
        let done = dark ? OrderLiveColors.nightGreen : OrderLiveColors.dayGreen
        switch state.moment {
        case .qatya: return LiveTheme(accent: accent, symbol: "person.2.fill", progress: .drainGauge, warm: warm, hot: OrderLiveColors.red, done: done)
        case .lottery: return LiveTheme(accent: accent, symbol: "sparkles", progress: .dotsTrail, warm: warm, hot: OrderLiveColors.red, done: done)
        case .appointment: return LiveTheme(accent: accent, symbol: "clock.fill", progress: .dotsTrail, warm: warm, hot: OrderLiveColors.red, done: done)
        case .track: return LiveTheme(accent: accent, symbol: symbol(for: state), progress: .dotsTrail, warm: warm, hot: OrderLiveColors.red, done: done)
        }
    }

    /// The glyph of the stage (the same ones the card has always used).
    static func symbol(for state: OrderLiveState) -> String {
        switch state.stage ?? state.kind {
        case "paid": return "checkmark.seal.fill"
        case "qatya": return "person.2.fill"
        case "preparing": return "frying.pan.fill"
        case "onTheWay": return "car.fill"
        case "delivered": return "checkmark.circle.fill"
        case "cancelled", "failed": return "xmark.circle.fill"
        default: return "creditcard.fill"
        }
    }

    /// The Lock Screen's ground: ivory by day, the deep palm green by night (and black on the Always-On display).
    static func ground(dark: Bool) -> Color { dark ? OrderLiveColors.deep : OrderLiveColors.ivory }

    // MARK: Words

    static func chip(others: Int, english: Bool) -> String? {
        guard others > 0 else { return nil }
        let rest = (0..<others).map { LiveCandidate(key: "o\($0)", kind: "order.track", priority: .followOnly) }
        return LivePick(primary: nil, others: rest).chip(english: english)
    }

    static func shareLine(_ state: OrderLiveState) -> String? {
        let mine: String? = state.myShare.map { value in
            state.english ? (value == "paid" ? "Your share: paid" : "Your share: not paid yet") : (value == "paid" ? "حصتك مدفوعة" : "حصتك لم تُدفع")
        }
        let parts = [state.sharesLine, mine].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// The appointment's clock in Kuwait: «7:30 م» / «7:30 PM», Latin digits.
    static func clockText(_ at: Int, english: Bool) -> String {
        let f = DateFormatter()
        f.timeZone = TimeZone(secondsFromGMT: OrderLiveClock.kuwaitOffset)
        f.locale = Locale(identifier: english ? "en_US_POSIX" : "ar_KW@numbers=latn")
        f.dateFormat = "h:mm a"
        return f.string(from: Date(timeIntervalSince1970: Double(at)))
    }

    /// «19:30»: the appointment's clock in Kuwait, 24-hour, Latin digits.
    static func clock24(_ at: Int) -> String {
        let f = DateFormatter()
        f.timeZone = TimeZone(secondsFromGMT: OrderLiveClock.kuwaitOffset)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "HH:mm"
        return f.string(from: Date(timeIntervalSince1970: Double(at)))
    }

    private static func isOver(_ s: OrderLiveState, now: Date) -> Bool {
        guard let endsAt = s.endsAt else { return false }
        return s.zone == "over" || now.timeIntervalSince1970 >= Double(endsAt)
    }

    /// The thing that keeps ticking by itself, or nil when the card is plain text (the draw, the road, a finished order,
    /// a share collection whose time passed). Never a frozen 0:00: past the time the card says so in words.
    static func timer(for s: OrderLiveState, now: Date) -> OrderFaceTimer? {
        switch s.moment {
        case .qatya:
            guard let endsAt = s.endsAt, !isOver(s, now: now) else { return nil }
            let until = Date(timeIntervalSince1970: Double(endsAt))
            return .countdown(since: until.addingTimeInterval(-QatyaWindow.seconds), until: until)
        case .appointment:
            return s.appointmentAt.map { .clock(Date(timeIntervalSince1970: Double($0))) }
        case .lottery, .track:
            return nil
        }
    }

    // MARK: The summary every surface is drawn from

    static func summary(for s: OrderLiveState, now: Date, stale: Bool) -> LivePatternSummary {
        let en = s.english
        // A stale push cannot confirm the current stage or remaining time.
        if stale {
            var out = LivePatternSummary(pattern: .deadline, hero: s.english ? "Open to refresh" : "افتح للتحديث",
                                        title: s.english ? "Your order" : "طلبك", footnote: s.staleLine,
                                        compactValue: "", compactGlyph: "clock", tone: .muted, progress: LiveProgressData())
            out.isOld = true
            return out
        }
        var out = base(for: s, now: now)
        out.chip = chip(others: s.others, english: en)
        return out
    }

    private static func steps(_ s: OrderLiveState) -> LiveProgressData {
        guard s.total > 0 else { return LiveProgressData() }
        return LiveProgressData(steps: s.total, step: min(max(0, s.done), s.total - 1))
    }

    private static func base(for s: OrderLiveState, now: Date) -> LivePatternSummary {
        let en = s.english
        let order = LiveWords.pick(en, "طلبك", "Your order")
        switch s.moment {
        case .qatya:
            let endsAt = Date(timeIntervalSince1970: Double(s.endsAt ?? 0))
            if isOver(s, now: now) {
                // Between the server's two timeouts the order can still be paid before it sweeps: say the time is up, not that it failed.
                return LivePatternSummary(pattern: .deadline, hero: LiveWords.pick(en, "انتهى وقت القطّية", "Share time is up"), title: order,
                                          footnote: LiveWords.pick(en, "نراجع حالة الطلب", "Checking the order"), compactValue: "", compactGlyph: "exclamationmark", tone: .attention,
                                          progress: LiveProgressData(fraction: 0))
            }
            let deadline = LiveDeadline(since: endsAt.addingTimeInterval(-QatyaWindow.seconds), target: endsAt,
                                        policy: LiveDeadlinePolicy(nearWithin: OrderLiveClock.qatyaNear))
            var summary = deadline.summary(now: now, english: en)
            summary.title = LiveWords.pick(en, "القطّية · باقي", "Shares · left")
            summary.footnote = shareLine(s)
            summary.progress.markFraction = nil
            return summary
        case .lottery:
            let joined = max(0, s.joined ?? 0)
            if s.lottery == "ready" {
                return LivePatternSummary(pattern: .sharedCard, hero: LiveWords.pick(en, "ظهرت النتيجة", "The result is in"),
                                          title: LiveWords.pick(en, "القرعة", "The draw"), footnote: LiveWords.pick(en, "افتح لتراها", "Open to see it"),
                                          compactValue: "", compactGlyph: "sparkles", tone: .attention,
                                          progress: LiveProgressData(fraction: 1, steps: 2, step: 1))
            }
            var summary = LiveSharedCard(participants: joined, status: .open).summary(now: now, english: en)
            summary.title = LiveWords.pick(en, "القرعة · انضموا", "The draw · joined")
            summary.footnote = LiveWords.pick(en, "ننتظر القرعة", "Waiting for the draw")
            summary.progress = LiveProgressData(fraction: 0.3, steps: 2, step: 0)
            return summary
        case .appointment:
            let at = s.appointmentAt ?? 0
            // The day is worked out again at drawing time: after the appointment passed, or past midnight, the card never says
            // «arrives today» about a time that is behind it.
            let passed = now.timeIntervalSince1970 >= Double(at)
            let day = OrderLiveClock.appointmentDay(at, now: now)
            let word = day == "tomorrow" ? LiveWords.pick(en, "غداً", "tomorrow") : LiveWords.pick(en, "اليوم", "today")
            let title = passed || day == nil ? LiveWords.pick(en, "موعد التوصيل", "Delivery time") : LiveWords.pick(en, "يصلك \(word)", "Arrives \(word)")
            let clock = clockText(at, english: en)
            let short = clock24(at)   // 24-hour in the island: no AM/PM to drop
            return LivePatternSummary(pattern: .approvalPath, hero: clock, title: title,
                                      footnote: s.headline, compactValue: short, tone: .calm, progress: steps(s))
        case .track:
            switch s.kind {
            case "delivered":
                return LivePatternSummary(pattern: .approvalPath, hero: s.headline, title: order, footnote: nil, compactValue: "",
                                          compactGlyph: "checkmark", tone: .done, progress: LiveProgressData(steps: max(s.total, 1), step: max(s.total, 1) - 1))
            case "cancelled", "failed":
                return LivePatternSummary(pattern: .approvalPath, hero: s.headline, title: order, footnote: nil, compactValue: "",
                                          compactGlyph: "xmark", tone: s.kind == "failed" ? .urgent : .muted, progress: steps(s))
            default:
                let footnote = s.kind == "qatya" ? (s.sharesLine) : s.nextLine
                return LivePatternSummary(pattern: .approvalPath, hero: s.headline, title: order, footnote: footnote,
                                          compactValue: s.total > 0 ? "\(s.done)/\(s.total)" : "", tone: .calm, progress: steps(s))
            }
        }
    }
}

/// The share collection's window: the earliest of the server's two timeouts (see `QATYA_WINDOW_MS` in orderStatus.ts).
enum QatyaWindow { static let seconds: TimeInterval = 90 * 60 }

// MARK: - The card

/// One card, for every surface. Plain text moments are drawn by the kit's `LivePatternView`; the moments that must keep
/// time by themselves (a countdown, a clock) are drawn by `OrderTimedFace`, with the system's own timer text, because a
/// number written at the last push would be old before the next one.
/// `frozenAt` is for the screenshot gallery only: timers pause there so the pictures are the same on every run.
struct OrderLiveCard<Accessory: View>: View {
    let state: OrderLiveState
    var stale = false
    let surface: LiveSurface
    var now = Date()
    var frozenAt: Date? = nil
    let accessory: Accessory
    @Environment(\.colorScheme) private var scheme

    init(state: OrderLiveState, stale: Bool = false, surface: LiveSurface, now: Date = Date(), frozenAt: Date? = nil,
         @ViewBuilder accessory: () -> Accessory) {
        self.state = state; self.stale = stale; self.surface = surface; self.now = now; self.frozenAt = frozenAt; self.accessory = accessory()
    }

    var body: some View {
        let dark = scheme == .dark || surface.forcesDark
        // Ramadan only, from the kit's own table on this device; the compact and minimal islands never carry it.
        let theme = LiveSeasonedTheme(OrderLiveFace.theme(for: state, dark: dark), now: now, enabled: OrderLiveBeauty.seasonsEnabled)
        let summary = OrderLiveFace.summary(for: state, now: now, stale: stale)
        Group {
            if !stale, let timer = OrderLiveFace.timer(for: state, now: now) {
                OrderTimedFace(summary: summary, theme: theme, surface: surface, timer: timer, english: state.english,
                               frozenAt: frozenAt, stale: stale, accessory: accessory.opacity(surface == .alwaysOn ? 0.55 : 1))
            } else {
                // On the Always-On display the buttons are dimmed with everything else.
                LivePatternView(summary: summary, theme: theme, surface: surface, english: state.english) { accessory.opacity(surface == .alwaysOn ? 0.55 : 1) }
            }
        }
        .liveCardLanguage(english: state.english)
    }
}

extension OrderLiveCard where Accessory == EmptyView {
    init(state: OrderLiveState, stale: Bool = false, surface: LiveSurface, now: Date = Date(), frozenAt: Date? = nil) {
        self.init(state: state, stale: stale, surface: surface, now: now, frozenAt: frozenAt) { EmptyView() }
    }
}

/// The two island regions beside the camera and the minimal island, from the same summary.
struct OrderLiveCompactLeading: View {
    let state: OrderLiveState
    var stale = false
    var now = Date()
    var body: some View {
        LiveCompactLeading(summary: OrderLiveFace.summary(for: state, now: now, stale: stale), theme: OrderLiveFace.theme(for: state, dark: true))
    }
}

struct OrderLiveCompactTrailing: View {
    let state: OrderLiveState
    var stale = false
    var now = Date()
    var frozenAt: Date? = nil

    var body: some View {
        let theme = OrderLiveFace.theme(for: state, dark: true)
        let summary = OrderLiveFace.summary(for: state, now: now, stale: stale)
        if stale {
            Image(systemName: "clock.badge.exclamationmark").font(.system(size: 16, weight: .bold)).foregroundStyle(theme.color(.muted))
        } else if case let .countdown(since, until)? = OrderLiveFace.timer(for: state, now: now) {
            OrderTimerText(since: since, until: until, frozenAt: frozenAt)
                .font(.system(size: 16, weight: .semibold, design: .rounded)).foregroundStyle(theme.color(summary.tone))
                .lineLimit(1).minimumScaleFactor(0.6).monospacedDigit().frame(maxWidth: 56)
        } else {
            LiveCompactTrailing(summary: summary, theme: theme)
        }
    }
}

struct OrderLiveMinimal: View {
    let state: OrderLiveState
    var stale = false
    var now = Date()
    var body: some View {
        LiveMinimal(summary: OrderLiveFace.summary(for: state, now: now, stale: stale), theme: OrderLiveFace.theme(for: state, dark: true))
    }
}

/// The system's own countdown text; paused at `frozenAt` only in the gallery.
struct OrderTimerText: View {
    let since: Date
    let until: Date
    var frozenAt: Date? = nil
    /// A range whose start never passes its end, whatever the clock says (a range the other way round would crash).
    static func range(since: Date, until: Date, frozenAt: Date?) -> ClosedRange<Date> {
        min(frozenAt ?? max(Date(), since), until)...until
    }
    var body: some View {
        Text(timerInterval: Self.range(since: since, until: until, frozenAt: frozenAt), pauseTime: frozenAt, countsDown: true, showsHours: false)
            .multilineTextAlignment(.leading)
    }
}

// MARK: - The face with a clock or a countdown in it

struct OrderTimedFace<Accessory: View>: View {
    let summary: LivePatternSummary
    let theme: LiveTheme
    let surface: LiveSurface
    let timer: OrderFaceTimer
    let english: Bool
    var frozenAt: Date? = nil
    var stale = false
    let accessory: Accessory

    var body: some View {
        OrderTimedBody(summary: summary, theme: theme, surface: surface, timer: timer, frozenAt: frozenAt, stale: stale, accessory: accessory)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: summary.spoken(english: english)))
    }
}

struct OrderTimedBody<Accessory: View>: View {
    let summary: LivePatternSummary
    let theme: LiveTheme
    let surface: LiveSurface
    let timer: OrderFaceTimer
    var frozenAt: Date? = nil
    var stale = false
    let accessory: Accessory

    @Environment(\.colorScheme) private var scheme
    @Environment(\.layoutDirection) private var direction
    @ScaledMetric(relativeTo: .body) private var unit: CGFloat = 1

    private var dimmed: Bool { surface == .alwaysOn }
    private var s: CGFloat { min(unit, 1.6) }
    private var tint: Color { dimmed ? theme.color(summary.tone).opacity(0.65) : theme.color(summary.tone) }
    private var primary: Color { dimmed ? Color.white.opacity(0.75) : (surface.forcesDark ? .white : .primary) }
    private var secondary: Color { dimmed ? Color.white.opacity(0.5) : (surface.forcesDark ? Color(white: 0.7) : .secondary) }
    private var track: Color { secondary.opacity(0.3) }

    var body: some View {
        switch surface {
        case .compact:
            HStack(spacing: 0) {
                LiveCompactLeading(summary: summary, theme: theme)
                Spacer(minLength: 70)
                trailing
            }
            .padding(.horizontal, 14)
        case .minimal: LiveMinimal(summary: summary, theme: theme)
        case .small:
            HStack(spacing: 10) {
                Image(systemName: theme.symbol).font(.system(size: 20 * s, weight: .semibold)).foregroundStyle(tint)
                VStack(alignment: .leading, spacing: 6) {
                    hero(size: 28 * min(s, 1.3))
                    bar(height: 10)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
        case .lockScreen, .expanded, .alwaysOn: full(scale: 1)
        case .stand: full(scale: 2.4)
        }
    }

    @ViewBuilder private var trailing: some View {
        switch timer {
        case let .countdown(since, until):
            OrderTimerText(since: since, until: until, frozenAt: frozenAt)
                .font(.system(size: 16, weight: .semibold, design: .rounded)).foregroundStyle(tint)
                .lineLimit(1).minimumScaleFactor(0.6).monospacedDigit().frame(maxWidth: 56)
        case .clock: LiveCompactTrailing(summary: summary, theme: theme)
        }
    }

    private func full(scale: CGFloat) -> some View {
        ViewThatFits(in: .vertical) {
            card(scale: scale, title: true, footnote: true)
            card(scale: scale, title: true, footnote: false)
            card(scale: scale, title: false, footnote: false)
        }
    }

    private func card(scale: CGFloat, title: Bool, footnote: Bool) -> some View {
        let pad = 14 * scale
        let text = scale * s
        let heroSize: CGFloat = surface == .stand
            ? CGFloat(LiveStandScale.heroSize(width: 640 - 2 * Double(pad) - 190, height: 360, characters: max(5, summary.hero.count), floor: 40, ceiling: 140))
            : (surface == .expanded ? 30 : 34) * min(s, 1.3)
        return VStack(alignment: .leading, spacing: 8 * scale) {
            HStack(alignment: .center, spacing: 12 * scale) {
                Image(systemName: theme.symbol).font(.system(size: 20 * scale * s, weight: .semibold)).foregroundStyle(tint)
                    .frame(width: 36 * scale * s, height: 36 * scale * s).background(Circle().fill(tint.opacity(dimmed ? 0.1 : 0.16)))
                VStack(alignment: .leading, spacing: 2 * scale) {
                    if title, let t = summary.title { Text(verbatim: t).font(.system(size: 12 * text, weight: .medium)).foregroundStyle(secondary).lineLimit(1) }
                    hero(size: heroSize)
                    if footnote, let f = summary.footnote { Text(verbatim: f).font(.system(size: 11 * text)).foregroundStyle(secondary).lineLimit(1) }
                }
                Spacer(minLength: 8 * scale)
                if let chip = summary.chip {
                    Text(verbatim: chip).font(.system(size: 11 * text, weight: .semibold)).foregroundStyle(tint)
                        .padding(.horizontal, 8 * text).padding(.vertical, 3 * text).background(Capsule().fill(tint.opacity(0.16)))
                }
            }
            bar(height: 16 * scale)
            if Accessory.self != EmptyView.self { accessory.frame(maxWidth: .infinity, alignment: .leading) }
        }
        .padding(.horizontal, pad)
        .padding(.vertical, 10 * scale)
        .frame(maxWidth: .infinity, alignment: .leading)
        .opacity(summary.isOld ? 0.85 : 1)
    }

    /// The hero: the system's timer or clock, in the same type as the kit's hero.
    @ViewBuilder private func hero(size: CGFloat) -> some View {
        let color = summary.isOld ? secondary : primary
        Group {
            switch timer {
            case let .countdown(since, until): OrderTimerText(since: since, until: until, frozenAt: frozenAt)
            case let .clock(at):
                Text(verbatim: summary.hero)
                    .accessibilityLabel(Text(at, style: .time))
            }
        }
        .font(.system(size: size, weight: .bold, design: .rounded)).foregroundStyle(color)
        .lineLimit(1).minimumScaleFactor(0.45).monospacedDigit().contentTransition(.numericText())
    }

    @ViewBuilder private func bar(height: CGFloat) -> some View {
        switch timer {
        case let .countdown(since, until):
            // The widget gauge drains by itself with the system's own timer; the gallery draws the same gauge still.
            if frozenAt == nil {
                ProgressView(timerInterval: OrderTimerText.range(since: since, until: until, frozenAt: nil), countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                    .progressViewStyle(.linear).tint(tint).frame(height: height)
            } else {
                LiveDrainGauge(fraction: summary.progress.resolvedFraction, color: tint, track: track, rtl: direction == .rightToLeft).frame(height: height)
            }
        case .clock:
            LiveDotsTrail(data: summary.progress, color: tint, track: track, symbol: theme.symbol, rtl: direction == .rightToLeft).frame(height: height)
        }
    }
}

// MARK: - The row of actions: Track, Call, Hide (none of them touches the order, the cart or a payment)

enum OrderAction: Hashable { case track, call, hide }

/// The row's look, shared by the widget (where each label is wrapped in a `Link` or a `Button(intent:)`) and the gallery.
struct OrderActionRow<Wrap: View>: View {
    let state: OrderLiveState
    let wrap: (OrderAction, AnyView) -> Wrap
    init(state: OrderLiveState, @ViewBuilder wrap: @escaping (OrderAction, AnyView) -> Wrap) { self.state = state; self.wrap = wrap }
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.colorScheme) private var scheme

    /// Which buttons the row holds: «تتبّع» only while the order still moves (a finished card has nothing to track: the simulator
    /// defect «track button on a delivered card»), «اتصل» only while moving and when the store has a number, «إخفاء» always.
    static func actions(for state: OrderLiveState) -> [OrderAction] {
        var out: [OrderAction] = []
        if !state.isFinished { out.append(.track) }
        if state.contact != nil, !state.isFinished { out.append(.call) }
        out.append(.hide)
        return out
    }

    var body: some View {
        HStack(spacing: 8) {
            ForEach(Self.actions(for: state), id: \.self) { action in
                switch action {
                case .track: wrap(.track, AnyView(label(state.english ? "Track" : "تتبّع", "location.viewfinder", prominent: true)))
                case .call: wrap(.call, AnyView(label(state.english ? "Call" : "اتصل", "phone.fill", prominent: false)))
                case .hide: wrap(.hide, AnyView(label(state.english ? "Hide" : "إخفاء", "eye.slash", prominent: false)))
                }
            }
        }
        .font(.caption2.weight(.semibold))
    }

    private func label(_ title: String, _ symbol: String, prominent: Bool) -> some View {
        let dark = scheme == .dark
        let gold = dark ? OrderLiveColors.nightGold : OrderLiveColors.dayBrass
        return Group {
            if typeSize.isAccessibilitySize {
                Image(systemName: symbol).accessibilityLabel(Text(verbatim: title))
            } else {
                Label(title, systemImage: symbol).labelStyle(.titleAndIcon).lineLimit(1)
            }
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity)
        .foregroundStyle(prominent ? (dark ? OrderLiveColors.deep : Color.white) : (dark ? Color.white : Color.primary))
        .background(prominent ? gold : Color.primary.opacity(0.1), in: Capsule())
    }
}
#endif
