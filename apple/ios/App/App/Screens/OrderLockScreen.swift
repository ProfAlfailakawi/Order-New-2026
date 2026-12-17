import SwiftUI

/// «شاشة القفل» (الخيار الوحيد: تتبّع الطلب). The page is LiveActivityKit's; the picture is the real lock-screen card with
/// made-up words: no name, no amount, no address.
struct OrderLockScreenPage: View {
    @ObservedObject private var native = OrderNative.shared
    @State private var on = OrderLiveCalm().isOn
    @State private var hasCard = false

    var body: some View {
        if #available(iOS 16.2, *) {
            let english = native.english
            LiveScreenPage(
                english: english,
                tint: Color("ShellAccent"),
                summary: english ? "Shows while your order is under way, from payment or the shared split until it arrives."
                                 : "تظهر ما دام طلبك جارياً، من الدفع أو القطية حتى وصوله.",
                privacy: english ? "No name, amount or address appears on the card." : "لا يظهر على البطاقة اسم ولا مبلغ ولا عنوان.",
                isOn: Binding(get: { on }, set: { value in
                    on = value
                    OrderLive.shared.setOn(value)
                    hasCard = value && OrderLive.shared.hasCard
                }),
                hideToday: hasCard ? { Task { await OrderLive.shared.hideAll() } } : nil
            ) {
                OrderLiveCard(state: Self.sample(english: english), surface: .lockScreen)
                    .background(OrderLiveFace.ground(dark: true), in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    .environment(\.layoutDirection, english ? .leftToRight : .rightToLeft)
            }
            .onAppear { on = OrderLiveCalm().isOn; hasCard = OrderLive.shared.hasCard }
        }
    }

    private static func sample(english: Bool) -> OrderLiveState {
        OrderLiveState(headline: english ? "On the way" : "في الطريق", kind: "paid", stepLabel: english ? "On the way" : "في الطريق",
                       done: 3, total: 5, others: 0, english: english, stage: "onTheWay", next: english ? "Delivered" : "تم التوصيل")
    }

    /// Where a Live Activity can appear: an iPhone on 16.2, an iPad on 17, never the app running on a Mac.
    static var available: Bool {
        if ProcessInfo.processInfo.isiOSAppOnMac { return false }
        if UIDevice.current.userInterfaceIdiom == .pad { if #available(iOS 17.0, *) { return true } else { return false } }
        if #available(iOS 16.2, *) { return true }
        return false
    }
}
