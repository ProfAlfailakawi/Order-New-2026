import SwiftUI

// MARK: - طلباتي

struct OrderRoute: Hashable { let id: String }

enum OStatusTone {
    static func color(_ kind: String) -> Color {
        switch kind {
        case "delivered": return KitTheme.success
        case "cancelled", "failed": return KitTheme.danger
        case "paid": return KitTheme.info
        default: return KitTheme.warning
        }
    }
    static func symbol(_ kind: String) -> String {
        switch kind {
        case "delivered": return "checkmark.seal.fill"
        case "cancelled", "failed": return "xmark.octagon.fill"
        case "paid": return "creditcard.fill"
        case "qatya": return "clock.badge.questionmark"
        default: return "clock.fill"
        }
    }
}

struct TrackScreen: View {
    @ObservedObject private var data = OrderData.shared
    @ObservedObject private var native = OrderNative.shared
    @Environment(\.oEnglish) private var en
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var phone = ""
    @State private var searched = ""
    @State private var seeded = false
    /// An order named from outside (widget, Siri, Spotlight, Live Activity), pushed once the screen is up.
    @State private var opened: String?
    /// The web profile's tabs: «اختياراتي» / «عناويني» / «مزايا العضوية».
    @State private var profileTab = 0
    @State private var showAllProfile = false

    var body: some View {
        OStack {
            ScrollView {
                VStack(alignment: .leading, spacing: KitTheme.Space.l) {
                    lookup
                    if searched.count == 8 { results }
                    else { intro }
                }
                .padding(KitTheme.Space.l).oReadable(860)
            }
            .refreshable { await search(force: true) }
            .navigationTitle(en ? "My orders" : "طلباتي")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { OMenuBar(screen: .track) { Task { await search(force: true) } } }
            .navigationDestination(for: OrderRoute.self) { route in OrderDetailScreen(orderID: route.id, phone: searched) }
            .navigationDestination(isPresented: Binding(get: { opened != nil }, set: { if !$0 { opened = nil } })) {
                if let id = opened { OrderDetailScreen(orderID: id, phone: searched) }
            }
        }
        .onReceive(native.$trackOrderSeed) { seed in
            guard let seed else { return }
            native.trackOrderSeed = nil
            // Only the person's own orders: the number the page knows is the one looked up.
            let own = OPhone.clean(native.phone ?? "")
            if own.count == 8, searched != own { data.resetTrack(); phone = own; searched = own; Task { await search() } }
            opened = seed
        }
        .task {
            guard !seeded else { return }
            seeded = true
            let start = OPhone.clean(native.trackSeed ?? native.phone ?? "")
            native.trackSeed = nil
            if start.count == 8 { phone = start; searched = start; await search() }
        }
        .task(id: searched) { await poll() }
        .onChange(of: native.phone) { p in
            // The page learned a number (after an order, or typed on the web): look it up if the person has not asked for another.
            let clean = OPhone.clean(p ?? "")
            if clean.count == 8, searched.isEmpty { phone = clean; searched = clean; Task { await search() } }
        }
    }

    // MARK: Lookup

    private var lookup: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: "phone").foregroundStyle(OTheme.gold)
                TextField("", text: Binding(get: { phone }, set: { phone = OPhone.clean($0) }),
                          prompt: Text(en ? "Phone number (8 digits)" : "رقم التلفون (8 أرقام)").foregroundColor(KitTheme.textSecondary))
                    .keyboardType(.numberPad).textContentType(.telephoneNumber).foregroundStyle(KitTheme.textPrimary).font(.body.weight(.medium))
                    .submitLabel(.search).onSubmit { if phone.count == 8 { go() } }
                if !phone.isEmpty {
                    Button { phone = ""; KitHaptics.tap() } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(KitTheme.textSecondary) }
                        .accessibilityLabel(en ? "Clear" : "مسح")
                }
            }
            .padding(.horizontal, 14).padding(.vertical, 13)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(KitTheme.surface))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(KitTheme.separator, lineWidth: 1))
            OPrimaryButton(title: en ? "Track my orders" : "تتبّع طلباتي", symbol: "magnifyingglass", enabled: phone.count == 8) { go() }
            if phone.count > 0, phone.count < 8 {
                Text(en ? "\(8 - phone.count) more digits" : "باقي \(8 - phone.count) أرقام").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            }
        }
    }

    private func go() {
        guard phone.count == 8 else { return }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        if phone != searched { data.resetTrack(); searched = phone }
        Task { await search(force: true) }
    }

    private func search(force: Bool = false) async {
        guard searched.count == 8 else { return }
        async let t: Void = data.loadTrack(phone: searched, force: force)
        async let p: Void = data.loadProfile(phone: searched, force: force)
        _ = await (t, p)
    }

    /// Orders that are still moving refresh themselves while this screen is open, the way the web's does.
    private func poll() async {
        while !Task.isCancelled, searched.count == 8 {
            try? await Task.sleep(nanoseconds: 6_000_000_000)
            guard !Task.isCancelled else { return }
            if let orders = data.track.value?.orders, orders.contains(where: OOrders.isActive) { await data.loadTrack(phone: searched, force: true) }
        }
    }

    // MARK: Before a lookup

    private var intro: some View {
        VStack(spacing: KitTheme.Space.l) {
            OHero {
                VStack(alignment: .leading, spacing: 8) {
                    Text(en ? "Where is my order?" : "وين طلبي؟").font(.system(.title2, design: .serif).weight(.bold))
                    Text(en ? "Type the phone number you ordered with and follow every step, from the kitchen to your door." : "اكتب رقم التلفون اللي طلبت فيه وتابع كل خطوة، من المطبخ لين باب البيت.")
                        .font(.subheadline).foregroundStyle(Color.white.opacity(0.88)).fixedSize(horizontal: false, vertical: true)
                }
            }
            .kitReveal()
        }
    }

    // MARK: Results

    @ViewBuilder
    private var results: some View {
        switch data.track.state {
        case .idle, .loading: KitSkeletonList(rows: 3).frame(minHeight: 240)
        case .failed(let e): KitErrorView(error: e) { Task { await search(force: true) } }.frame(minHeight: 260)
        case .loaded(let payload, let stale, let savedAt):
            VStack(alignment: .leading, spacing: KitTheme.Space.l) {
                if stale { KitStaleBanner(savedAt: savedAt, reason: data.track.staleReason) { Task { await search(force: true) } } }
                membership
                let orders = OOrders.sorted(payload.orders)
                if !orders.isEmpty { profileCard(orders) }
                if orders.isEmpty {
                    KitEmptyView(symbol: "shippingbox", title: en ? "No orders for this number yet" : "ما لقينا طلبات لهذا الرقم",
                                 message: en ? "Check the number, or order something from the menu." : "تأكد من الرقم، أو اطلب من المنيو.",
                                 actionTitle: en ? "Browse the menu" : "تصفّح المنيو") { native.openMenu() }
                        .frame(minHeight: 240)
                } else {
                    let active = orders.filter(OOrders.isActive), past = orders.filter { !OOrders.isActive($0) }
                    if !active.isEmpty { section(en ? "In progress" : "طلباتك الجارية", symbol: "flame", active) }
                    if !past.isEmpty { section(en ? "Earlier orders" : "الطلبات السابقة", symbol: "clock.arrow.circlepath", past) }
                }
            }
        }
    }

    private func section(_ title: String, symbol: String, _ orders: [OOrder]) -> some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            OSectionHeader(title: title, detail: "\(orders.count)", symbol: symbol)
            LazyVStack(spacing: KitTheme.Space.m) {
                ForEach(Array(orders.enumerated()), id: \.element.id) { i, o in
                    NavigationLink(value: OrderRoute(id: o.id)) { OrderCard(order: o) }
                        .buttonStyle(KitPress())
                        .kitReveal(delay: Double(min(i, 5)) * 0.03)
                }
            }
        }
    }

    // MARK: Membership (only when the page's own answer carries points)

    @ViewBuilder
    private var membership: some View {
        if let profile = data.profile.value, let points = profile.points {
            let l = OLoyalty.compute(points: points, tiers: profile.tiers)
            OHero {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline) {
                        Label(l.current.name, systemImage: "crown").font(.headline)
                        Spacer(minLength: 8)
                        Text(verbatim: "\(l.points) " + (en ? "pts" : "نقطة")).font(KitTheme.number(.title3))
                    }
                    ProgressView(value: l.progress).tint(Color(kitHex: "#E7BF5E"))
                    if let next = l.next {
                        Text(en ? "\(l.pointsToNext) points to \(next.name)" : "باقي \(l.pointsToNext) نقطة وتوصل «\(next.name)»").font(.footnote).foregroundStyle(Color.white.opacity(0.88))
                    } else {
                        Text(en ? "You are at the top tier." : "وصلت لأعلى مستوى.").font(.footnote).foregroundStyle(Color.white.opacity(0.88))
                    }
                    if !l.current.benefit.isEmpty { Text(verbatim: l.current.benefit).font(.footnote).foregroundStyle(Color.white.opacity(0.88)).fixedSize(horizontal: false, vertical: true) }
                    if let squad = profile.squad, !squad.name.isEmpty {
                        Label(en ? "Squad \(squad.name) · rank \(squad.rank)" : "فريق \(squad.name) · المركز \(squad.rank)", systemImage: "person.3").font(.footnote.weight(.semibold))
                    }
                }
            }
            .accessibilityElement(children: .combine)
            .kitReveal()
        }
    }

    // MARK: Profile (the web's «اختياراتي» / «عناويني» / «مزايا العضوية» and the diwaniya call)

    private func profileCard(_ orders: [OOrder]) -> some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            Picker(en ? "Profile" : "الملف", selection: $profileTab) {
                Text(en ? "My picks" : "اختياراتي").tag(0)
                Text(en ? "My addresses" : "عناويني").tag(1)
                Text(en ? "Benefits" : "مزايا العضوية").tag(2)
            }
            .pickerStyle(.segmented)
            .onChange(of: profileTab) { _ in showAllProfile = false }
            switch profileTab {
            case 0: picksList(orders)
            case 1: addressList(orders)
            default: benefitsList
            }
            if data.profile.value?.squad?.name.isEmpty ?? true {
                // The diwaniya lives on the web's main card: the same link the web's track page uses.
                Button { native.openWebPage("menu") } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "person.3.fill").foregroundStyle(OTheme.gold).frame(width: 40, height: 40)
                            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(OTheme.goldFill.opacity(0.16)))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(en ? "Join a diwaniya" : "انضم لديوانية").font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                            Text(en ? "or start your own" : "أو أسس ديوانيتك").font(.caption).foregroundStyle(KitTheme.textSecondary)
                        }
                        Spacer(minLength: 6)
                        Image(systemName: en ? "chevron.right" : "chevron.left").font(.footnote.weight(.bold)).foregroundStyle(KitTheme.textSecondary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(KitPress())
                .accessibilityHint(en ? "Opens the diwaniya on the website inside the app" : "يفتح الديوانية من الموقع داخل التطبيق")
            }
        }
        .kitCard()
    }

    private func moreButton(_ total: Int) -> some View {
        Group {
            if total > 3 {
                Button(showAllProfile ? (en ? "Show less" : "عرض أقل") : (en ? "Show more (\(total - 3))" : "عرض المزيد (\(total - 3))")) { showAllProfile.toggle() }
                    .font(.footnote.weight(.bold)).foregroundStyle(OTheme.gold).frame(maxWidth: .infinity, minHeight: 44)
            }
        }
    }

    private func picksList(_ orders: [OOrder]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(showAllProfile ? orders : Array(orders.prefix(3))) { o in
                NavigationLink(value: OrderRoute(id: o.id)) {
                    HStack(spacing: 10) {
                        Text(verbatim: OText.isolate(OOrders.summary(o))).font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary).lineLimit(2)
                        Spacer(minLength: 6)
                        KitChip(text: o.ref, tint: KitTheme.textSecondary)
                    }
                    .padding(10).frame(minHeight: 44)
                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(KitTheme.surfaceRaised))
                }
                .buttonStyle(.plain)
            }
            moreButton(orders.count)
        }
    }

    private func addressList(_ orders: [OOrder]) -> some View {
        let all = OOrders.addresses(orders, english: en)
        return VStack(alignment: .leading, spacing: 8) {
            if all.isEmpty {
                Text(en ? "Your addresses appear after your first order." : "تظهر عناوينك بعد أول طلب مكتمل").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            }
            ForEach(showAllProfile ? all : Array(all.prefix(3)), id: \.self) { a in
                Label { Text(verbatim: OText.isolate(a)).font(.subheadline).foregroundStyle(KitTheme.textPrimary).fixedSize(horizontal: false, vertical: true) }
                    icon: { Image(systemName: "mappin").foregroundStyle(OTheme.gold) }
                    .padding(10).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(KitTheme.surfaceRaised))
            }
            moreButton(all.count)
            if let squad = data.profile.value?.squad, !squad.name.isEmpty {
                Label(en ? "Your diwaniya: \(squad.name)" : "ديوانيتك: \(squad.name)", systemImage: "person.3").font(.footnote.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
            }
        }
    }

    @ViewBuilder
    private var benefitsList: some View {
        let profile = data.profile.value
        let tiers = ((profile?.tiers.isEmpty ?? true) ? OLoyalty.fallbackTiers : profile!.tiers).sorted { $0.minPoints < $1.minPoints }
        let current = profile?.points.map { OLoyalty.compute(points: $0, tiers: profile?.tiers ?? []).current.name }
        VStack(alignment: .leading, spacing: 8) {
            ForEach(tiers, id: \.name) { t in
                let active = t.name == current
                HStack(alignment: .top, spacing: 10) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            Text(verbatim: t.name).font(.subheadline.weight(.bold))
                            if active { KitChip(text: en ? "Current" : "الحالي", tint: OTheme.goldFill, filled: true).foregroundStyle(Color(kitHex: "#14291F")) }
                        }
                        if !t.benefit.isEmpty { Text(verbatim: t.benefit).font(.caption).fixedSize(horizontal: false, vertical: true).opacity(0.8) }
                    }
                    Spacer(minLength: 6)
                    Text(verbatim: "\(Int(t.minPoints)) " + (en ? "pts" : "نقطة")).font(.caption.weight(.bold).monospacedDigit())
                }
                .foregroundStyle(active ? Color.white : KitTheme.textPrimary)
                .padding(12)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(active ? AnyShapeStyle(OTheme.action) : AnyShapeStyle(KitTheme.surfaceRaised)))
                .accessibilityElement(children: .combine)
            }
        }
    }
}

// MARK: - A row of the list

struct OrderCard: View {
    let order: OOrder
    @Environment(\.oEnglish) private var en
    var body: some View {
        let tone = OStatusTone.color(order.status.kind)
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: order.ref).font(.subheadline.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                Spacer(minLength: 8)
                Label { Text(order.status.text).font(.caption.weight(.semibold)) } icon: { Image(systemName: OStatusTone.symbol(order.status.kind)).imageScale(.small) }
                    .foregroundStyle(tone).padding(.horizontal, 9).padding(.vertical, 4).background(Capsule().fill(tone.opacity(0.14)))
            }
            Text(verbatim: OText.isolate(OOrders.summary(order))).font(.subheadline).foregroundStyle(KitTheme.textSecondary).multilineTextAlignment(.leading).lineLimit(2)
            HStack {
                Text(verbatim: ODate.format(order.createdAt, english: en)).font(.footnote).foregroundStyle(KitTheme.textSecondary)
                Spacer(minLength: 8)
                Text(verbatim: OMoney.format(order.total, english: en)).font(.subheadline.weight(.bold).monospacedDigit()).foregroundStyle(OTheme.gold)
            }
            if OOrders.isActive(order), !order.status.steps.isEmpty { StepDots(steps: order.status.steps) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .kitCard(padding: KitTheme.Space.m)
        .accessibilityElement(children: .combine)
    }
}

/// The steps as a short line of dots: what is done, where it is now.
struct StepDots: View {
    let steps: [OStep]
    var body: some View {
        HStack(spacing: 4) {
            ForEach(steps) { s in
                Capsule().fill(color(s.state)).frame(height: 5)
            }
        }
        .accessibilityHidden(true)
    }
    private func color(_ state: String) -> Color {
        switch state {
        case "done": return KitTheme.success
        case "current": return OTheme.goldFill
        case "returned": return KitTheme.danger
        default: return KitTheme.separator
        }
    }
}

// MARK: - One order, live

struct OrderDetailScreen: View {
    let orderID: String
    let phone: String
    @ObservedObject private var data = OrderData.shared
    @ObservedObject private var native = OrderNative.shared
    @Environment(\.oEnglish) private var en
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pulse = false
    @State private var toast: String?
    @State private var problem: String?

    var body: some View {
        Group {
            // By id (lists, widgets, Siri) or by number (the Live Activity knows only the number).
            if let order = data.track.value?.orders.first(where: { $0.id == orderID }) ?? data.track.value?.orders.first(where: { OrderLiveBuild.reference($0) == orderID }) { page(order) }
            else { KitEmptyView(symbol: "shippingbox", title: en ? "This order is no longer in the list" : "هذا الطلب مو موجود بالقائمة") }
        }
        .navigationTitle(en ? "Order" : "الطلب")
        .navigationBarTitleDisplayMode(.inline)
        .background(KitBackdrop().ignoresSafeArea())
        .oToast($toast)
    }

    private func page(_ o: OOrder) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: KitTheme.Space.l) {
                header(o)
                if !o.status.steps.isEmpty { stepsCard(o) }
                if let problem { OProblemBanner(message: problem) }
                itemsCard(o)
                totalsCard(o)
                if !o.splits.isEmpty { splitsCard(o) }
                if !o.notes.isEmpty { notesCard(o) }
                addressCard(o)
                if o.paid { invoiceCard(o) }
                actions(o)
            }
            .padding(KitTheme.Space.l).oReadable(720)
        }
        .refreshable { await data.loadTrack(phone: phone, force: true) }
    }

    private func header(_ o: OOrder) -> some View {
        OHero {
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: o.ref).font(.system(.title3, design: .monospaced).weight(.bold))
                Label(o.status.text, systemImage: OStatusTone.symbol(o.status.kind)).font(.headline)
                if !o.status.note.isEmpty { Text(verbatim: o.status.note).font(.footnote).foregroundStyle(Color.white.opacity(0.88)).fixedSize(horizontal: false, vertical: true) }
                Text(verbatim: ODate.format(o.createdAt, english: en)).font(.footnote).foregroundStyle(Color.white.opacity(0.78))
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func stepsCard(_ o: OOrder) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(o.status.steps.enumerated()), id: \.element.id) { i, s in
                HStack(alignment: .top, spacing: 12) {
                    VStack(spacing: 0) {
                        marker(s.state)
                        if i < o.status.steps.count - 1 { Rectangle().fill(s.state == "done" ? KitTheme.success : KitTheme.separator).frame(width: 2).frame(minHeight: 22) }
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: s.label).font(.subheadline.weight(s.state == "current" ? .bold : .medium))
                            .foregroundStyle(s.state == "pending" ? KitTheme.textSecondary : KitTheme.textPrimary)
                        if let badge = s.badge, !badge.isEmpty { Text(verbatim: badge).font(.caption).foregroundStyle(OTheme.gold) }
                    }
                    .padding(.bottom, 14)
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .combine)
                .accessibilityValue(s.state == "done" ? (en ? "done" : "تم") : s.state == "current" ? (en ? "now" : "الحين") : "")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).kitCard()
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { pulse = true }
        }
    }

    @ViewBuilder
    private func marker(_ state: String) -> some View {
        switch state {
        case "done": Image(systemName: "checkmark.circle.fill").foregroundStyle(KitTheme.success).imageScale(.large)
        case "current":
            Circle().fill(OTheme.goldFill).frame(width: 18, height: 18)
                .overlay(Circle().strokeBorder(OTheme.goldFill.opacity(0.4), lineWidth: 6).scaleEffect(pulse ? 1.5 : 1).opacity(pulse ? 0 : 1))
                .frame(width: 22, height: 22)
        case "returned": Image(systemName: "arrow.uturn.backward.circle.fill").foregroundStyle(KitTheme.danger).imageScale(.large)
        default: Image(systemName: "circle").foregroundStyle(KitTheme.separator).imageScale(.large)
        }
    }

    private func itemsCard(_ o: OOrder) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            OSectionHeader(title: en ? "Items" : "الأصناف").padding(.bottom, 8)
            ForEach(Array(o.items.enumerated()), id: \.offset) { i, item in
                HStack(alignment: .top, spacing: 12) {
                    Text(verbatim: "\(item.qty)×").font(.subheadline.weight(.bold).monospacedDigit()).foregroundStyle(OTheme.gold).frame(minWidth: 34, alignment: .leading)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(verbatim: OText.isolate(item.name)).font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
                        let detail = ([item.option] + item.extras + item.addons.filter { $0.qty > 0 }.map { $0.qty > 1 ? "\($0.name) ×\($0.qty)" : $0.name }).filter { !$0.isEmpty }
                        if !detail.isEmpty { Text(verbatim: OText.isolate(detail.joined(separator: en ? ", " : "، "))).font(.caption).foregroundStyle(KitTheme.textSecondary) }
                        if !item.note.isEmpty { Text(verbatim: OText.isolate(item.note)).font(.caption).foregroundStyle(KitTheme.textSecondary) }
                    }
                    Spacer(minLength: 6)
                    Text(verbatim: OMoney.format(item.total, english: en)).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                }
                .padding(.vertical, 8)
                if i < o.items.count - 1 { Divider() }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).kitCard()
    }

    private func totalsCard(_ o: OOrder) -> some View {
        VStack(spacing: 8) {
            line(en ? "Items" : "الأصناف", OMoney.format(o.itemsTotal, english: en))
            line(en ? "Delivery" : "التوصيل", o.deliveryFee == 0 ? (en ? "Free" : "مجاني") : OMoney.format(o.deliveryFee, english: en))
            Divider()
            HStack {
                Text(en ? "Total" : "المجموع").font(.headline)
                Spacer()
                Text(verbatim: OMoney.format(o.total, english: en)).font(KitTheme.number(.title3)).foregroundStyle(OTheme.gold)
            }
            .accessibilityElement(children: .combine)
            if o.paid { Label(en ? "Paid" : "مدفوع", systemImage: "checkmark.seal.fill").font(.footnote.weight(.semibold)).foregroundStyle(KitTheme.success).frame(maxWidth: .infinity, alignment: .leading) }
        }
        .kitCard()
    }

    private func line(_ title: String, _ value: String) -> some View {
        HStack {
            Text(title).font(.subheadline).foregroundStyle(KitTheme.textSecondary)
            Spacer(minLength: 8)
            Text(verbatim: value).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
        }
        .accessibilityElement(children: .combine)
    }

    private func splitsCard(_ o: OOrder) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            OSectionHeader(title: en ? "Shared payment" : "تقسيم الدفع", symbol: "person.2")
            ForEach(Array(o.splits.enumerated()), id: \.offset) { _, s in
                HStack {
                    Text(verbatim: OText.isolate(s.name)).font(.subheadline).foregroundStyle(KitTheme.textPrimary)
                    Spacer(minLength: 8)
                    Text(verbatim: OMoney.format(s.amount, english: en)).font(.subheadline.monospacedDigit()).foregroundStyle(KitTheme.textSecondary)
                    if !s.status.isEmpty { KitChip(text: s.status, tint: s.status.lowercased().contains("paid") || s.status.contains("مدفوع") ? KitTheme.success : KitTheme.warning) }
                }
                .accessibilityElement(children: .combine)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).kitCard()
    }

    private func notesCard(_ o: OOrder) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            OSectionHeader(title: en ? "Order notes" : "ملاحظات الطلب", symbol: "note.text")
            Text(verbatim: OText.isolate(o.notes)).font(.subheadline).foregroundStyle(KitTheme.textPrimary).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading).kitCard()
    }

    /// The web's «معلومات العميل والتوصيل»: name and phone, then the area and every labelled field.
    @ViewBuilder
    private func addressCard(_ o: OOrder) -> some View {
        let a = o.address
        let head = [a.region, a.block.isEmpty ? "" : (en ? "Block " : "قطعة ") + a.block].filter { !$0.isEmpty }.joined(separator: en ? ", " : "، ")
        let fields: [(String, String)] = [
            (en ? "Street" : "شارع", a.street), (en ? "House" : "منزل", a.building), (en ? "Avenue" : "جادة", a.avenue),
            (en ? "Floor" : "دور", a.floor), (en ? "Apartment" : "شقة", a.apartment)
        ].filter { !$0.1.isEmpty }
        if !head.isEmpty || !o.addressText.isEmpty || !o.name.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                OSectionHeader(title: en ? "Customer and delivery" : "معلومات العميل والتوصيل", symbol: "mappin.and.ellipse")
                if !o.name.isEmpty || !o.phone.isEmpty {
                    HStack {
                        Text(verbatim: OText.isolate(o.name)).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                        Spacer(minLength: 8)
                        Text(verbatim: o.phone).font(.footnote.monospaced()).foregroundStyle(KitTheme.textSecondary).environment(\.layoutDirection, .leftToRight)
                    }
                    Divider()
                }
                if !head.isEmpty || !o.addressText.isEmpty {
                    Label { Text(verbatim: OText.isolate(head.isEmpty ? o.addressText : head)).font(.subheadline).foregroundStyle(KitTheme.textPrimary).fixedSize(horizontal: false, vertical: true) }
                        icon: { Image(systemName: "mappin").foregroundStyle(OTheme.gold) }
                }
                if !fields.isEmpty {
                    LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], alignment: .leading, spacing: 6) {
                        ForEach(fields, id: \.0) { f in
                            Text(verbatim: "\(f.0): " + OText.isolate(f.1)).font(.caption).foregroundStyle(KitTheme.textSecondary)
                        }
                    }
                }
                if !o.addressExtra.isEmpty {
                    Text(verbatim: (en ? "Extras: " : "إضافات: ") + OText.isolate(o.addressExtra)).font(.caption).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading).kitCard()
        }
    }

    /// Paid orders: share the invoice from the share sheet (WhatsApp, Messages, Notes…), or open the web invoice for PDF / print.
    private func invoiceCard(_ o: OOrder) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            OSectionHeader(title: en ? "Invoice" : "الفاتورة", symbol: "doc.text")
            ShareLink(item: OOrders.invoiceText(o, english: en)) {
                Label(en ? "Share the invoice" : "مشاركة الفاتورة", systemImage: "square.and.arrow.up")
                    .font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 46)
                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(KitTheme.surfaceRaised))
            }
            .foregroundStyle(KitTheme.accent)
            OSecondaryButton(title: en ? "PDF / print on the web" : "إنشاء / طباعة PDF من الموقع", symbol: "printer") {
                Task { await data.openOnWeb(orderID: o.id) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).kitCard()
    }

    private func actions(_ o: OOrder) -> some View {
        VStack(spacing: 10) {
            if o.status.needsPayment {
                OPrimaryButton(title: en ? "Pay now" : "ادفع الآن", symbol: "creditcard", busy: data.busy.contains("repay-" + o.id)) {
                    problem = nil
                    Task {
                        if let e = await data.repay(orderID: o.id) { KitHaptics.error(); problem = e }
                        else { KitHaptics.success(); toast = en ? "Opening payment on the website" : "نفتح الدفع في الموقع" }
                    }
                }
            }
            if o.status.canReorder {
                OSecondaryButton(title: en ? "Order again" : "اطلب مرة ثانية", symbol: "arrow.counterclockwise") {
                    Task { if let e = await data.reorder(orderID: o.id) { KitHaptics.error(); problem = e } else { KitHaptics.success() } }
                }
                .disabled(data.busy.contains("reorder-" + o.id))
            }
            OSecondaryButton(title: en ? "Open this order on the web" : "افتح الطلب في الموقع", symbol: "safari") {
                Task { await data.openOnWeb(orderID: o.id) }
            }
        }
    }
}
