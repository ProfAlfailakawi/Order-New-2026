import Foundation

// MARK: - The wrist's words (التراث)
//
// Arabic first, with English; short lines for a glance; Latin digits. Every line here is a fixed word or a count:
// no order number, no amount, no name, no address, no dish, and none of the page's own status text (the iPhone sends a
// stage code and the watch says it in its own words).

struct OrderWristText {
    let arabic: Bool

    static var current: OrderWristText {
        let language = UserDefaults.standard.stringArray(forKey: "AppleLanguages")?.first
            ?? Locale.preferredLanguages.first
            ?? Bundle.main.preferredLocalizations.first
            ?? "ar"
        return OrderWristText(arabic: language.lowercased().hasPrefix("ar"))
    }

    var appName: String { arabic ? "التراث" : "Alturath" }

    var kit: WatchKitWords {
        WatchKitWords(arabic: arabic, appName: appName, nothingToday: noOrder, nothingShort: noOrderShort,
                      dayDone: delivered, holiday: "")
    }

    // States
    var noOrder: String { arabic ? "لا طلب في الطريق" : "No order on its way" }
    var noOrderShort: String { arabic ? "لا طلب" : "No order" }
    var waiting: String { arabic ? "افتح التراث على الآيفون" : "Open Alturath on your iPhone" }
    var waitingDetail: String { arabic ? "يصل طلبك إلى الساعة بعد أول فتح." : "Your order comes over after you open it once." }
    var stale: String { arabic ? "لم تصل حالة طلبك بعد" : "Your order's status hasn't arrived" }
    var staleDetail: String { arabic ? "افتح التراث على الآيفون لتصل." : "Open Alturath on your iPhone to bring it over." }
    func lastUpdate(_ when: String) -> String { kit.lastUpdate(when) }

    func card(for day: WatchDay, now: Date, zone: TimeZone) -> WatchKitWords.Lines? {
        switch day {
        case .waiting: return .init(title: waiting, detail: waitingDetail, footnote: nil)
        case .stale(let read): return .init(title: stale, detail: staleDetail, footnote: lastUpdate(kit.when(read, now: now, zone: zone)))
        case .empty, .weekend, .finished: return .init(title: noOrder, detail: nil, footnote: nil)
        default: return kit.card(for: day, now: now, zone: zone)
        }
    }

    func shortLine(for day: WatchDay) -> String {
        switch day {
        case .waiting, .stale, .partial: return kit.openPhoneShort
        case .signedOut: return arabic ? "سجّل الدخول" : "Sign in"
        default: return noOrderShort
        }
    }

    // The order, in one word (section 6.11: «يُجهَّز»، «في الطريق»)
    func stage(_ code: String) -> String {
        switch code {
        case "pending": return arabic ? "بانتظار إكماله" : "Not complete yet"
        case "qatya": return arabic ? "القطّية" : "Shares"
        case "paid": return arabic ? "استلمناه" : "Received"
        case "preparing": return arabic ? "يُجهَّز" : "Preparing"
        case "onTheWay": return arabic ? "في الطريق" : "On the way"
        case "delivered": return delivered
        default: return arabic ? "طلبك" : "Your order"
        }
    }
    var delivered: String { arabic ? "وصل طلبك" : "Your order arrived" }
    var deliveredShort: String { arabic ? "وصل" : "Arrived" }
    var yourOrder: String { arabic ? "طلبك" : "Your order" }
    func steps(_ done: Int, of total: Int) -> String { kit.step(done, of: total) }
    func others(_ n: Int) -> String { arabic ? "و\(n) غيره" : "+\(n) more" }

    // The draw (never who lost)
    var drawWaiting: String { arabic ? "القرعة" : "The draw" }
    var drawReady: String { arabic ? "ظهرت النتيجة" : "The result is in" }

    // The share collection (قطّية): counts and time only
    var sharesLeft: String { arabic ? "باقي على القطّية" : "Shares close in" }
    func paid(_ paid: Int, of total: Int) -> String { arabic ? "دفع \(paid) من \(total)" : "\(paid) of \(total) paid" }
    var shareTimeUp: String { arabic ? "انتهى وقت القطّية" : "Share time is up" }
    var myShareUnpaid: String { arabic ? "حصتك لم تُدفع" : "Your share: not paid yet" }
    var mySharePaid: String { arabic ? "حصتك مدفوعة" : "Your share: paid" }
    /// The button: it opens the iPhone, never pays from the wrist.
    var payMyShare: String { arabic ? "ادفع حصتي على الآيفون" : "Pay my share on iPhone" }

    // Buttons and lines
    var openOnPhone: String { kit.openOnPhone }
    func updated(_ when: String) -> String { kit.lastUpdate(when) }

    // A notification opened on the wrist: the watch says what it was about in its own fixed words.
    var joinWaiting: String { arabic ? "طلب انضمام ينتظرك" : "A join request is waiting" }
    var joinDetail: String { arabic ? "راجعه على الآيفون." : "Review it on your iPhone." }
    var trackDetail: String { arabic ? "تابع طلبك على الآيفون." : "Follow your order on your iPhone." }
    var reorderTitle: String { arabic ? "اطلب مرة أخرى" : "Order again" }
    var reorderDetail: String { arabic ? "أكمل الطلب على الآيفون." : "Finish the order on your iPhone." }

    // Siri (section 6.11: «وين طلبي؟»)
    func whereIsMyOrder(_ face: OrderFace, now: Date) -> String {
        switch face {
        case .order(let f):
            if f.lottery == "ready" { return drawReady }
            return arabic ? "طلبك \(stage(f.stage))." : "Your order: \(stage(f.stage))."
        case .qatya(let f, let end):
            let shares = f.sharesTotal.map { paid(f.sharesPaid ?? 0, of: $0) } ?? ""
            if end <= now { return [shareTimeUp, shares].filter { !$0.isEmpty }.joined(separator: " · ") }
            return [sharesLeft + " " + kit.duration(end.timeIntervalSince(now)), shares].filter { !$0.isEmpty }.joined(separator: " · ")
        case .delivered: return delivered + "."
        case .state(.signedOut): return kit.signIn
        case .state(.waiting), .state(.stale): return waiting
        case .state: return noOrder
        }
    }

    // Widget gallery
    var faceName: String { arabic ? "طلبي" : "My order" }
    var faceDescription: String { arabic ? "حالة طلبك بكلمة واحدة. لا شيء حين لا طلب." : "Your order's status in a word. Nothing when there is no order." }
    var stackName: String { arabic ? "القطّية والطلب" : "Shares and order" }
    var stackDescription: String { arabic ? "تصعد في المجموعة الذكية أثناء القطّية وحين يكون طلبك في الطريق." : "Rises in the Smart Stack during a share collection and while your order is on its way." }
}
