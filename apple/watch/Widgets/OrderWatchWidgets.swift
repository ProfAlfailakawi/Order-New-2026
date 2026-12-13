import RelevanceKit
import SwiftUI
import WidgetKit

// MARK: - The one face, and the Smart Stack card
//
// Both read the reading the watch app keeps in the shared keychain item (WatchVault): no network, no App Group.
// The face says one word: the order's stage («يُجهَّز», «في الطريق»), a share collection's time, or nothing at all when
// there is no order (only the app's glyph). The Smart Stack card rises during a share collection («باقي 40:00 · دفع 3 من 5»)
// and while the order is on its way; it has no relevance at all otherwise.

@main
struct OrderWatchWidgets: WidgetBundle {
    var body: some Widget {
        OrderFaceComplication()
        OrderStackWidget()
    }
}

struct OrderEntry: TimelineEntry {
    let date: Date
    let snapshot: WatchSnapshot?
    let relevance: TimelineEntryRelevance?
}

struct OrderProvider: TimelineProvider {
    func placeholder(in context: Context) -> OrderEntry {
        OrderEntry(date: Date(), snapshot: OrderWristSample.placeholder(at: Date()), relevance: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (OrderEntry) -> Void) {
        let now = Date()
        let kept = WatchVault.read()
        completion(OrderEntry(date: now, snapshot: context.isPreview && kept == nil ? OrderWristSample.placeholder(at: now) : kept, relevance: nil))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<OrderEntry>) -> Void) {
        let now = Date()
        guard let s = WatchVault.read() else {
            completion(Timeline(entries: [OrderEntry(date: now, snapshot: nil, relevance: nil)], policy: .never))
            return
        }
        let entries = OrderWrist.timelineDates(s, from: now).map { date in
            OrderEntry(date: date, snapshot: s, relevance: TimelineEntryRelevance(score: OrderWrist.relevance(s, at: date)))
        }
        completion(Timeline(entries: entries, policy: .atEnd))
    }

    func relevance() async -> WidgetRelevance<Void> {
        WidgetRelevance(OrderWrist.relevantSpans(WatchVault.read(), from: Date()).map { span in
            if #available(watchOS 26.0, *) { return WidgetRelevanceAttribute(context: .date(interval: span, kind: .scheduled)) }
            return WidgetRelevanceAttribute(context: .date(from: span.start, to: span.end))
        })
    }
}

struct OrderFaceComplication: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: OrderWristKinds.face, provider: OrderProvider()) { entry in
            FaceView(entry: entry)
        }
        .configurationDisplayName(OrderWristText.current.faceName)
        .description(OrderWristText.current.faceDescription)
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
    }
}

struct OrderStackWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: OrderWristKinds.stack, provider: OrderProvider()) { entry in
            StackView(entry: entry)
        }
        .configurationDisplayName(OrderWristText.current.stackName)
        .description(OrderWristText.current.stackDescription)
        .supportedFamilies([.accessoryRectangular])
    }
}

// MARK: - What an entry says

private struct Glance {
    let face: OrderFace
    let snapshot: WatchSnapshot?
    let date: Date
    let text = OrderWristText.current

    init(_ entry: OrderEntry) {
        face = OrderWrist.face(entry.snapshot, at: entry.date)
        snapshot = entry.snapshot
        date = entry.date
    }

    /// True when there is nothing to say: the face shows the glyph alone («يختفي حين لا طلب»).
    var quiet: Bool {
        if case .state(let d) = face, d == .empty { return true }
        return false
    }

    var symbol: String { OrderWristStyle.symbol(for: face) }

    /// The one word or line a face may carry.
    var line: String {
        switch face {
        case .order(let f):
            if f.moment == "lottery" { return f.lottery == "ready" ? text.drawReady : text.drawWaiting }
            return text.stage(f.stage)
        case .qatya(let f, let end):
            if end <= date { return text.shareTimeUp }
            return f.sharesTotal.map { text.paid(f.sharesPaid ?? 0, of: $0) } ?? text.stage("qatya")
        case .delivered: return text.deliveredShort
        case .state(let d): return text.shortLine(for: d)
        }
    }

    /// A short value for the circle and the corner: shares in, or steps done.
    var number: String? {
        switch face {
        case .qatya(let f, _): return f.sharesTotal.map { "\(f.sharesPaid ?? 0)/\($0)" }
        case .order(let f): return f.stepsTotal > 0 ? "\(f.stepsDone)/\(f.stepsTotal)" : nil
        default: return nil
        }
    }

    /// The share collection's live count, only while the reading is trusted and the time has not passed.
    var countdown: ClosedRange<Date>? {
        guard case .qatya(_, let end) = face, end > date else { return nil }
        return date...end
    }

    var stale: Bool { snapshot.map { !OrderWrist.isFresh($0, at: date) } ?? false }
}

struct FaceView: View {
    let entry: OrderEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let g = Glance(entry)
        content(g)
            .watchLanguage(arabic: g.text.arabic)
            .containerBackground(for: .widget) { OrderWristStyle.field }
    }

    @ViewBuilder
    private func content(_ g: Glance) -> some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: g.symbol).font(.system(size: g.quiet ? 16 : 11)).widgetAccentable()
                    if let n = g.number {
                        Text(verbatim: n).font(.system(.footnote, design: .rounded).weight(.semibold).monospacedDigit()).minimumScaleFactor(0.6).lineLimit(1)
                    }
                }
            }
        case .accessoryCorner:
            Image(systemName: g.symbol)
                .font(.title3)
                .widgetAccentable()
                .widgetLabel { if !g.quiet { Text(g.line) } }
        case .accessoryInline:
            if g.quiet { Image(systemName: g.symbol) } else { Label(g.line, systemImage: g.symbol) }
        default:
            RectLines(g: g)
        }
    }
}

struct StackView: View {
    let entry: OrderEntry

    var body: some View {
        let g = Glance(entry)
        RectLines(g: g)
            .watchLanguage(arabic: g.text.arabic)
            .containerBackground(for: .widget) { OrderWristStyle.field }
    }
}

/// Up to three lines: what it is, the word (or the live count), and the shares in / the last update.
private struct RectLines: View {
    let g: Glance

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Label(g.text.appName, systemImage: g.symbol)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(OrderWristStyle.gold)
                .widgetAccentable()
                .lineLimit(1)
            if let r = g.countdown {
                Text(timerInterval: r, countsDown: true).font(.headline).monospacedDigit().clockDirection().fixedSize()
                Text(g.line).font(.caption2).lineLimit(1)
            } else if g.quiet {
                Text(g.text.noOrderShort).font(.headline).foregroundStyle(.secondary).lineLimit(1)
            } else {
                Text(g.line).font(.headline).lineLimit(1)
                if case .state(.stale(let read)) = g.face {
                    Text(g.text.lastUpdate(g.text.kit.when(read, now: g.date, zone: g.snapshot?.timeZone ?? .current))).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                } else if g.stale, let s = g.snapshot {
                    Text(g.text.lastUpdate(g.text.kit.when(s.readAt, now: g.date, zone: s.timeZone))).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
