import SwiftUI

// MARK: - السلة والتوصيل (الدفع يبقى في الويب)

private struct DeliveryForm: Equatable {
    var phone = ""
    var name = ""
    var notes = ""
    var address = OAddress()
}

struct CartScreen: View {
    @ObservedObject private var data = OrderData.shared
    @ObservedObject private var native = OrderNative.shared
    @Environment(\.oEnglish) private var en
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var form = DeliveryForm()
    @State private var loadedForm = false
    @State private var saveTask: Task<Void, Never>?
    @State private var code = ""
    @State private var toast: String?
    @State private var problem: String?
    @State private var pickingRegion = false
    @State private var confirmSame = false
    @State private var showProblems = false
    @State private var paying = false

    var body: some View {
        OStack {
            Group {
                switch data.cart.state {
                case .idle, .loading: KitSkeletonList(rows: 3)
                case .failed(let e): KitErrorView(error: e) { Task { await reload() } }
                case .loaded(let cart, _, _):
                    if cart.items.isEmpty { emptyCart } else { filled(cart) }
                }
            }
            .navigationTitle(en ? "Cart" : "السلة")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { OMenuBar(screen: .cart) { Task { await reload() } } }
            .oToast($toast)
            .sheet(isPresented: $pickingRegion) {
                RegionPicker(selected: form.address.region) { name in form.address.region = name }
                    .environment(\.oEnglish, en).environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
                    .environment(\.locale, OLocale.locale(english: en))
            }
        }
        .task { await reload(); await data.loadRegions() }
        .task(id: native.cartRev) { await data.loadCart(); await data.loadCheckout() }
        .onChange(of: data.checkout.value) { c in adopt(c) }
        .onChange(of: form) { _ in scheduleSave() }
        .onDisappear { flush() }
    }

    private func reload() async {
        await data.loadCart(); await data.loadCheckout(); adopt(data.checkout.value)
    }

    /// The page's own values fill the form once (a remembered phone, a name it knew); after that the person is typing, not the page.
    private func adopt(_ c: OCheckoutState?) {
        guard let c else { return }
        if !loadedForm {
            form = DeliveryForm(phone: c.phone, name: c.name, notes: c.notes, address: c.address)
            loadedForm = true
        } else if form.name.isEmpty, !c.name.isEmpty { form.name = c.name }
    }

    private func scheduleSave() {
        guard loadedForm else { return }
        saveTask?.cancel()
        let snapshot = form
        saveTask = Task {
            try? await Task.sleep(nanoseconds: 550_000_000)
            guard !Task.isCancelled else { return }
            await data.saveFields(phone: snapshot.phone, name: snapshot.name, notes: snapshot.notes, address: snapshot.address)
        }
    }

    /// Leaving the screen must not drop what was just typed.
    private func flush() {
        guard loadedForm else { return }
        saveTask?.cancel()
        let snapshot = form
        Task { await data.saveFields(phone: snapshot.phone, name: snapshot.name, notes: snapshot.notes, address: snapshot.address) }
    }

    // MARK: Empty

    private var emptyCart: some View {
        ScrollView {
            VStack(spacing: KitTheme.Space.l) {
                KitEmptyView(symbol: "bag", title: en ? "Your cart is empty" : "سلتك فاضية",
                             message: en ? "Pick a dish from the menu and it will wait for you here." : "اختر من المنيو وتلقى طلبك هنا.",
                             actionTitle: en ? "Browse the menu" : "تصفّح المنيو") { native.openMenu() }
                    .frame(minHeight: 280)
                if let last = data.checkout.value?.lastOrder {
                    VStack(alignment: .leading, spacing: 8) {
                        OSectionHeader(title: en ? "Order again" : "اطلب مرة ثانية", symbol: "arrow.counterclockwise")
                        Text(en ? "Your last order: \(last.count) items, \(OMoney.format(last.total, english: true))" : "طلبك السابق: \(last.count) أصناف، \(OMoney.format(last.total))")
                            .font(.subheadline).foregroundStyle(KitTheme.textSecondary)
                        OSecondaryButton(title: en ? "Same as last time" : "نفس طلبي السابق", symbol: "arrow.counterclockwise") {
                            Task {
                                if let e = await data.sameOrder() { KitHaptics.error(); problem = e } else { KitHaptics.success(); toast = en ? "Your last order is back in the cart" : "رجّعنا طلبك السابق للسلة" }
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).kitCard()
                }
                if let problem { OProblemBanner(message: problem) }
            }
            .padding(KitTheme.Space.l).oReadable(720)
        }
        .refreshable { await reload() }
    }

    // MARK: With items

    private func filled(_ cart: OCartPayload) -> some View {
        let checkout = data.checkout.value
        return ScrollView {
            VStack(alignment: .leading, spacing: KitTheme.Space.l) {
                stepsBar
                if let checkout, checkout.locked, !checkout.name.isEmpty { greeting(checkout) }
                if let hint = OCheckout.freeDeliveryHint(itemsTotal: cart.itemsTotal, threshold: cart.freeDeliveryThreshold) { freeDeliveryCard(hint) }
                linesCard(cart)
                promoCard(cart)
                if let problem { OProblemBanner(message: problem) }
                OSectionHeader(title: en ? "Delivery" : "التوصيل", symbol: "shippingbox")
                if let last = checkout?.lastOrder { sameOrderCard(last) }
                deliveryCard(checkout)
                totalsCard(cart, checkout)
                if let checkout { pointsCard(checkout) }
                payBlock(cart, checkout)
            }
            .padding(KitTheme.Space.l).oReadable(720)
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await reload() }
        .confirmationDialog(en ? "Replace your cart with your last order?" : "نبدّل سلتك بطلبك السابق؟", isPresented: $confirmSame, titleVisibility: .visible) {
            Button(en ? "Same as last time" : "جهز نفس الطلب") {
                Task {
                    if let e = await data.sameOrder() { KitHaptics.error(); problem = e } else { KitHaptics.success(); toast = en ? "Your last order is back in the cart" : "رجّعنا طلبك السابق للسلة" }
                }
            }
            Button(en ? "Cancel" : "إلغاء", role: .cancel) {}
        }
    }

    /// The web's checkout steps: cart, delivery, payment. Payment opens on the web.
    private var stepsBar: some View {
        let steps = [(en ? "Cart" : "السلة", "bag"), (en ? "Delivery" : "التوصيل", "shippingbox"), (en ? "Payment" : "الدفع", "creditcard")]
        return HStack(spacing: 6) {
            ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                HStack(spacing: 5) {
                    Image(systemName: i < 2 ? "checkmark.circle.fill" : step.1).imageScale(.small)
                    Text(step.0).font(.caption.weight(.bold)).lineLimit(1).minimumScaleFactor(0.8)
                }
                .foregroundStyle(i < 2 ? OTheme.gold : KitTheme.textSecondary)
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(Capsule().fill(i < 2 ? OTheme.goldFill.opacity(0.14) : KitTheme.surfaceRaised))
                if i < steps.count - 1 { Rectangle().fill(KitTheme.separator).frame(height: 1).frame(maxWidth: 24) }
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(en ? "Steps: cart and delivery here, then payment on the website" : "الخطوات: السلة والتوصيل هنا، ثم الدفع في الموقع")
    }

    /// The web's «أهلاً … ذكرتنا» for a returning customer whose name the page knows.
    private func greeting(_ c: OCheckoutState) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "hand.wave.fill").foregroundStyle(OTheme.gold).font(.title3)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: en ? "Welcome back, \(c.name)" : "أهلاً \(c.name)، ذكرتنا").font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                if c.points > 0 { Text(verbatim: en ? "\(c.points) points in your balance" : "رصيدك \(c.points) نقطة").font(.caption).foregroundStyle(KitTheme.textSecondary) }
            }
            Spacer(minLength: 0)
        }
        .kitCard(padding: KitTheme.Space.m)
        .accessibilityElement(children: .combine)
    }

    /// «جهز نفس الطلب»: the web offers it in the delivery step whenever there is a history.
    private func sameOrderCard(_ last: OLastOrder) -> some View {
        Button { KitHaptics.select(); confirmSame = true } label: {
            HStack(spacing: 12) {
                Image(systemName: "arrow.counterclockwise.circle.fill").font(.title2).foregroundStyle(OTheme.gold)
                VStack(alignment: .leading, spacing: 2) {
                    Text(en ? "Same as last time" : "جهز نفس الطلب").font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                    Text(en ? "\(last.count) items, \(OMoney.format(last.total, english: true))" : "\(last.count) أصناف، \(OMoney.format(last.total))")
                        .font(.caption.monospacedDigit()).foregroundStyle(KitTheme.textSecondary)
                }
                Spacer(minLength: 6)
                if data.busy.contains("same") { ProgressView() }
            }
            .contentShape(Rectangle())
            .kitCard(padding: KitTheme.Space.m)
        }
        .buttonStyle(KitPress())
        .disabled(data.busy.contains("same"))
    }

    /// The web footer's «رصيد نقاطك» with the tier, and «النقاط المتوقعة من هذا الطلب».
    private func pointsCard(_ c: OCheckoutState) -> some View {
        VStack(spacing: 8) {
            if c.points > 0 {
                HStack(alignment: .firstTextBaseline) {
                    Text(en ? "Your points" : "رصيد نقاطك").font(.subheadline).foregroundStyle(KitTheme.textSecondary)
                    if !c.tier.isEmpty { KitChip(text: (en ? "Tier " : "مستوى ") + c.tier, tint: OTheme.gold) }
                    Spacer(minLength: 8)
                    Text(verbatim: "\(c.points) " + (en ? "pts" : "نقطة")).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                }
                .accessibilityElement(children: .combine)
            }
            HStack(alignment: .firstTextBaseline) {
                Label(en ? "Points from this order" : "النقاط المتوقعة من هذا الطلب", systemImage: "bolt.fill").font(.subheadline).foregroundStyle(KitTheme.textSecondary)
                Spacer(minLength: 8)
                Text(verbatim: "+\(c.expectedPoints)").font(.subheadline.weight(.bold).monospacedDigit()).foregroundStyle(OTheme.gold)
            }
            .accessibilityElement(children: .combine)
        }
        .kitCard(padding: KitTheme.Space.m)
    }

    /// The web's map pin (Leaflet picker with the address guess): opened in place, on the same delivery step, with what is typed saved first.
    private func openMapOnWeb() {
        saveTask?.cancel()
        let snapshot = form
        Task {
            await data.saveFields(phone: snapshot.phone, name: snapshot.name, notes: snapshot.notes, address: snapshot.address)
            try? await native.api.sendIgnoringBody("POST", "/native/checkout/step", json: ["step": "delivery"])
            native.forceWeb("cart")
        }
    }

    private func freeDeliveryCard(_ hint: (remaining: Double, progress: Double)) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(en ? "\(OMoney.format(hint.remaining, english: true)) more and delivery is on us" : "باقي لك \(OMoney.format(hint.remaining)) وتصير توصيلتك علينا",
                  systemImage: "gift").font(.subheadline.weight(.semibold)).foregroundStyle(OTheme.gold)
            ProgressView(value: hint.progress).tint(OTheme.goldFill)
        }
        .frame(maxWidth: .infinity, alignment: .leading).kitCard(padding: KitTheme.Space.m)
        .accessibilityElement(children: .combine)
    }

    private func linesCard(_ cart: OCartPayload) -> some View {
        VStack(spacing: 0) {
            ForEach(cart.items) { line in
                // Largest accessibility sizes: quantity, name, price and remove stack instead of squeezing one line.
                (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(alignment: .top, spacing: 12))) {
                    if !line.productId.isEmpty, !typeSize.isAccessibilitySize {
                        OProductImage(product: OProduct(id: line.productId, name: line.name, price: 0, hasImage: true), corner: 12).frame(width: 52, height: 52)
                    }
                    Text(verbatim: "\(line.qty)×").font(.subheadline.weight(.bold).monospacedDigit()).foregroundStyle(OTheme.gold).frame(minWidth: 34, alignment: .leading)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(verbatim: OText.isolate(line.name)).font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
                        let detail = ([line.option] + line.extras + line.addons.filter { $0.qty > 0 }.map { $0.qty > 1 ? "\($0.name) ×\($0.qty)" : $0.name }).filter { !$0.isEmpty }
                        if !detail.isEmpty { Text(verbatim: OText.isolate(detail.joined(separator: en ? ", " : "، "))).font(.caption).foregroundStyle(KitTheme.textSecondary) }
                        if !line.note.isEmpty { Label { Text(verbatim: OText.isolate(line.note)).font(.caption) } icon: { Image(systemName: "note.text") }.foregroundStyle(KitTheme.textSecondary) }
                    }
                    Spacer(minLength: 6)
                    VStack(alignment: .trailing, spacing: 4) {
                        Text(verbatim: OMoney.format(line.total, english: en)).font(.subheadline.weight(.bold).monospacedDigit()).foregroundStyle(KitTheme.textPrimary)
                        Button {
                            Task { if let e = await data.remove(lineID: line.id) { KitHaptics.error(); problem = e } else { KitHaptics.tap() } }
                        } label: {
                            Image(systemName: "trash").foregroundStyle(KitTheme.danger).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).disabled(data.busy.contains(line.id))
                        .accessibilityLabel(en ? "Remove \(line.name)" : "احذف \(line.name)")
                    }
                }
                .padding(.vertical, 8).opacity(data.busy.contains(line.id) ? 0.5 : 1)
                if line.id != cart.items.last?.id { Divider() }
            }
        }
        .kitCard(padding: KitTheme.Space.m)
    }

    // MARK: Promo

    private func promoCard(_ cart: OCartPayload) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let promo = cart.promo, !promo.code.isEmpty {
                HStack(spacing: 10) {
                    Image(systemName: "ticket.fill").foregroundStyle(KitTheme.success)
                    Text(verbatim: OText.isolate(promo.code)).font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                    Text(en ? "applied" : "مفعّل").font(.footnote).foregroundStyle(KitTheme.success)
                    Spacer(minLength: 6)
                    Button(en ? "Remove" : "إزالة") { Task { await data.clearPromo(); KitHaptics.tap() } }.font(.footnote.weight(.semibold)).foregroundStyle(KitTheme.danger).frame(minHeight: 44)
                }
            } else {
                HStack(spacing: 8) {
                    TextField("", text: $code, prompt: Text(en ? "Promo code" : "كود الخصم").foregroundColor(KitTheme.textSecondary))
                        .textInputAutocapitalization(.characters).autocorrectionDisabled().foregroundStyle(KitTheme.textPrimary)
                        .padding(.horizontal, 12).frame(minHeight: 46)
                        .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(KitTheme.surface))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(KitTheme.separator, lineWidth: 1))
                    OSecondaryButton(title: en ? "Apply" : "طبّق", symbol: "ticket") { apply() }
                        .opacity(code.trimmingCharacters(in: .whitespaces).isEmpty || data.busy.contains("promo") ? 0.4 : 1)
                        .allowsHitTesting(!code.trimmingCharacters(in: .whitespaces).isEmpty && !data.busy.contains("promo"))
                }
            }
        }
        .kitCard(padding: KitTheme.Space.m)
    }

    private func apply() {
        let c = code.trimmingCharacters(in: .whitespaces)
        guard !c.isEmpty else { return }
        problem = nil
        Task {
            if let e = await data.applyPromo(c) { KitHaptics.error(); problem = e }
            else { KitHaptics.success(); code = ""; toast = en ? "Promo code applied" : "انطبق الكود" }
        }
    }

    // MARK: Delivery form

    private func field(_ title: String, text: Binding<String>, required: Bool = false, keyboard: UIKeyboardType = .default, content: UITextContentType? = nil) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 4) {
                Text(title).font(.footnote.weight(.semibold)).foregroundStyle(KitTheme.textSecondary)
                if required { Text(verbatim: "*").font(.footnote.weight(.bold)).foregroundStyle(KitTheme.danger).accessibilityLabel(en ? "required" : "مطلوب") }
            }
            TextField("", text: text).keyboardType(keyboard).textContentType(content)
                .foregroundStyle(KitTheme.textPrimary).font(.body.weight(.medium))
                .padding(.horizontal, 12).frame(minHeight: 46)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(KitTheme.surface))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(KitTheme.separator, lineWidth: 1))
        }
    }

    private func deliveryCard(_ checkout: OCheckoutState?) -> some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            field(en ? "Phone" : "رقم التلفون", text: Binding(get: { form.phone }, set: { form.phone = OPhone.clean($0) }), required: true, keyboard: .numberPad, content: .telephoneNumber)
            if form.phone.count == 8, !OPhone.isValid(form.phone) {
                Text(en ? "Use a Kuwaiti number: 8 digits starting with 2, 4, 5, 6 or 9." : "رقم التلفون لازم يكون كويتي: 8 أرقام يبدأ بـ 2 أو 4 أو 5 أو 6 أو 9")
                    .font(.footnote).foregroundStyle(KitTheme.danger)
            }
            field(en ? "Name" : "الاسم", text: $form.name, required: true, content: .name)
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 4) {
                    Text(en ? "Area" : "المنطقة").font(.footnote.weight(.semibold)).foregroundStyle(KitTheme.textSecondary)
                    Text(verbatim: "*").font(.footnote.weight(.bold)).foregroundStyle(KitTheme.danger)
                }
                Button { KitHaptics.select(); pickingRegion = true } label: {
                    HStack {
                        Text(verbatim: form.address.region.isEmpty ? (en ? "Choose your area" : "اختر منطقتك") : form.address.region)
                            .foregroundStyle(form.address.region.isEmpty ? KitTheme.textSecondary : KitTheme.textPrimary).font(.body.weight(.medium))
                        Spacer(minLength: 6)
                        Image(systemName: "chevron.down").font(.footnote).foregroundStyle(KitTheme.textSecondary)
                    }
                    .padding(.horizontal, 12).frame(minHeight: 46)
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(KitTheme.surface))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(KitTheme.separator, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }
            HStack(alignment: .top, spacing: KitTheme.Space.m) {
                field(en ? "Block" : "القطعة", text: Binding(get: { form.address.block }, set: { form.address.block = OText.latinDigits($0) }), required: true)
                field(en ? "Street" : "الشارع", text: Binding(get: { form.address.street }, set: { form.address.street = OText.latinDigits($0) }), required: true)
            }
            HStack(alignment: .top, spacing: KitTheme.Space.m) {
                field(en ? "Avenue" : "الجادة", text: Binding(get: { form.address.avenue }, set: { form.address.avenue = OText.latinDigits($0) }))
                field(en ? "House / building" : "المنزل / المبنى", text: Binding(get: { form.address.building }, set: { form.address.building = OText.latinDigits($0) }), required: true)
            }
            HStack(alignment: .top, spacing: KitTheme.Space.m) {
                field(en ? "Floor" : "الدور", text: Binding(get: { form.address.floor }, set: { form.address.floor = OText.latinDigits($0) }))
                field(en ? "Apartment" : "الشقة", text: Binding(get: { form.address.apartment }, set: { form.address.apartment = OText.latinDigits($0) }))
            }
            field(en ? "Notes for delivery" : "ملاحظات التوصيل", text: $form.notes)
            if checkout?.hasPin == true {
                Label(en ? "A map pin was saved on the web for this order." : "تم حفظ موقعك على الخريطة من الويب.", systemImage: "mappin.circle.fill")
                    .font(.footnote).foregroundStyle(KitTheme.success)
            }
            OSecondaryButton(title: checkout?.hasPin == true ? (en ? "Change the map pin" : "عدّل موقعك على الخريطة") : (en ? "Pin your location on the map" : "حدّد موقعك على الخريطة"),
                             symbol: "map") { openMapOnWeb() }
        }
        .kitCard()
    }

    // MARK: Totals and the way to payment

    private func totalsCard(_ cart: OCartPayload, _ checkout: OCheckoutState?) -> some View {
        let items = checkout?.itemsTotal ?? cart.itemsTotal
        let discount = checkout?.discount ?? cart.discount
        let fee = checkout?.deliveryFee ?? -1
        return VStack(spacing: 8) {
            row(en ? "Items" : "الأصناف", OMoney.format(items, english: en))
            if discount > 0 { row(en ? "Discount" : "الخصم", "−" + OMoney.format(discount, english: en), tint: KitTheme.success) }
            row(en ? "Delivery" : "التوصيل", fee < 0 ? (en ? "Choose an area" : "اختر المنطقة") : fee == 0 ? (en ? "Free" : "مجاني") : OMoney.format(fee, english: en),
                tint: fee == 0 ? KitTheme.success : KitTheme.textPrimary)
            Divider()
            HStack {
                Text(fee < 0 ? (en ? "Before delivery" : "قبل التوصيل") : (en ? "Total" : "المجموع")).font(.headline)
                Spacer()
                Text(verbatim: OMoney.format(OCheckout.shownTotal(items: items, discount: discount, deliveryFee: fee, pageTotal: checkout?.total), english: en)).font(KitTheme.number(.title3)).foregroundStyle(OTheme.gold)
            }
            .accessibilityElement(children: .combine)
        }
        .kitCard()
    }

    private func row(_ title: String, _ value: String, tint: Color = KitTheme.textPrimary) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(.subheadline).foregroundStyle(KitTheme.textSecondary)
            Spacer(minLength: 8)
            Text(verbatim: value).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(tint).multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }

    private func problemText(_ p: ODelivery.Problem) -> String {
        switch p {
        case .phoneShort: return en ? "Enter a phone number of 8 digits." : "اكتب رقم تلفون صحيح من 8 أرقام"
        case .phoneInvalid: return en ? "Use a Kuwaiti number: 8 digits starting with 2, 4, 5, 6 or 9." : "رقم التلفون لازم يكون كويتي: 8 أرقام يبدأ بـ 2 أو 4 أو 5 أو 6 أو 9"
        case .region: return en ? "This area is not on our delivery list. Choose an area from the list." : "المنطقة غير مدرجة في مناطق التوصيل. اختر منطقة من القائمة."
        case .address(let missing):
            let names: [String: (String, String)] = ["region": ("المنطقة", "Area"), "block": ("القطعة", "Block"), "street": ("الشارع", "Street"), "building": ("المنزل / المبنى", "House / building")]
            let list = missing.compactMap { names[$0] }.map { en ? $0.1 : $0.0 }.joined(separator: en ? ", " : "، ")
            return (en ? "Complete the address: " : "كمل العنوان: ") + list
        case .name: return en ? "Enter your name." : "اكتب اسمك"
        case .closed(let m): return en ? "The kitchen is closed right now." : (m.isEmpty ? "المطعم مغلق حالياً" : m)
        }
    }

    private func payBlock(_ cart: OCartPayload, _ checkout: OCheckoutState?) -> some View {
        let store = checkout?.store ?? cart.store
        let issue = ODelivery.problem(phone: form.phone, name: form.name, address: form.address, deliveryFee: checkout?.deliveryFee ?? -1, store: store)
        return VStack(spacing: 10) {
            if !store.isOpen {
                OProblemBanner(message: en ? "The kitchen is closed right now, so payment is not available yet." : (store.message.isEmpty ? "المطعم مغلق حالياً" : store.message))
            } else if let issue, showProblems {
                OProblemBanner(message: problemText(issue))
            }
            OPrimaryButton(title: en ? "Continue to payment" : "ادفع الآن", symbol: "creditcard", busy: paying || data.busy.contains("pay"), enabled: issue == nil && !paying) { pay() }
            if issue != nil, store.isOpen {
                Text(en ? "Fill in the starred fields to continue." : "عبّ الحقول اللي عليها نجمة عشان تكمل.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            }
            Label(en ? "Payment opens on the website, securely." : "الدفع يفتح في الموقع بشكل آمن.", systemImage: "lock.shield")
                .font(.footnote).foregroundStyle(KitTheme.textSecondary)
        }
        .onChange(of: issue == nil) { _ in showProblems = true }
    }

    private func pay() {
        guard !paying else { return }
        paying = true
        problem = nil
        saveTask?.cancel()
        let snapshot = form
        Task {
            defer { paying = false }
            // The page must hold exactly what is on screen before it checks the form and moves to payment.
            await data.saveFields(phone: snapshot.phone, name: snapshot.name, notes: snapshot.notes, address: snapshot.address)
            if let e = await data.goToPayment() { KitHaptics.error(); problem = e; showProblems = true }
            else { KitHaptics.success(); native.forceWeb("cart") }
        }
    }
}

// MARK: - Areas the kitchen delivers to

struct RegionPicker: View {
    let selected: String
    var pick: (String) -> Void
    @ObservedObject private var data = OrderData.shared
    @Environment(\.dismiss) private var dismiss
    @Environment(\.oEnglish) private var en
    @State private var query = ""

    var body: some View {
        NavigationStack {
            KitResourceView(resource: data.regions, skeletonRows: 5, retry: { Task { await data.loadRegions() } }) { payload in
                let list = payload.regions.filter { query.isEmpty || OText.normalize($0.name).contains(OText.normalize(query)) }
                List {
                    ForEach(list) { r in
                        Button {
                            KitHaptics.select(); pick(r.name); dismiss()
                        } label: {
                            HStack {
                                Text(verbatim: OText.isolate(r.name)).foregroundStyle(KitTheme.textPrimary)
                                Spacer(minLength: 8)
                                Text(verbatim: payload.freeDelivery || r.fee == 0 ? (en ? "Free" : "مجاني") : OMoney.format(r.fee, english: en))
                                    .font(.footnote.monospacedDigit()).foregroundStyle(KitTheme.textSecondary)
                                if r.name == selected { Image(systemName: "checkmark").foregroundStyle(OTheme.gold) }
                            }
                            .frame(minHeight: 44)
                        }
                        .listRowBackground(KitTheme.surface)
                    }
                    if list.isEmpty { Text(en ? "No area matches." : "ما فيه منطقة بهالاسم.").foregroundStyle(KitTheme.textSecondary) }
                }
                .scrollContentBackground(.hidden)
                .searchable(text: $query, prompt: en ? "Search areas" : "ابحث عن منطقة")
            }
            .navigationTitle(en ? "Choose your area" : "اختر منطقتك")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(en ? "Close" : "إغلاق") { dismiss() } } }
            .background(KitBackdrop().ignoresSafeArea())
        }
        .task { await data.loadRegions() }
    }
}
