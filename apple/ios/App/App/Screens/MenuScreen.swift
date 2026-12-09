import SwiftUI

// MARK: - المنيو

extension OProduct {
    func displayName(english: Bool) -> String { english && !nameEn.isEmpty ? nameEn : name }
}

struct MenuScreen: View {
    @ObservedObject private var data = OrderData.shared
    @ObservedObject private var native = OrderNative.shared
    @Environment(\.oEnglish) private var en
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var query = ""
    @State private var category: String?
    @State private var chosen: OProduct?
    @State private var toast: String?
    @State private var problem: String?
    @State private var showLegal = false

    var body: some View {
        OStack {
            KitResourceView(resource: data.menu, skeletonRows: 4, retry: { Task { await data.loadMenu(force: true) } }) { menu in
                ScrollView {
                    VStack(alignment: .leading, spacing: KitTheme.Space.l) {
                        hero(menu)
                        OSearchField(text: $query, prompt: en ? "Search the menu" : "ابحث في المنيو", focusTick: native.searchTick)
                        if !menu.store.isOpen { closedBanner(menu.store) }
                        if let problem { OProblemBanner(message: problem) }
                        if query.trimmingCharacters(in: .whitespaces).isEmpty { categoryRow(menu) } else { aiSearchLink }
                        if query.trimmingCharacters(in: .whitespaces).isEmpty, category == nil { diwaniyaCard }
                        content(menu)
                    }
                    .padding(KitTheme.Space.l).oReadable(1000)
                }
                .scrollDismissesKeyboard(.interactively)
                .refreshable { await data.loadMenu(force: true) }
            }
            .navigationTitle(en ? "Menu" : "المنيو")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { OMenuBar(screen: .menu) { Task { await data.loadMenu(force: true) } } }
            .safeAreaInset(edge: .bottom) { if native.cartCount > 0 { CartBar() } }
            .oToast($toast, bottomInset: native.cartCount > 0 ? 84 : 20)
            .sheet(item: $chosen) { product in
                ProductSheet(product: product, storeOpen: data.menu.value?.store.isOpen ?? native.storeOpen) { name in
                    toast = en ? "Added \(name) to your cart" : "أضفنا \(name) للسلة"
                }
                .environment(\.oEnglish, en)
                .environment(\.layoutDirection, en ? .leftToRight : .rightToLeft)
                .environment(\.locale, OLocale.locale(english: en))
            }
        }
        .task { await data.loadMenu() }
        .task(id: native.cartRev) { await data.loadCart() }
        .onChange(of: query) { data.search($0) }
        .onChange(of: native.searchSeed) { seed in
            if let seed { query = seed; native.searchSeed = nil }
        }
        .onAppear { if let seed = native.searchSeed { query = seed; native.searchSeed = nil } }
    }

    // MARK: Hero

    private func hero(_ menu: OMenuPayload) -> some View {
        OHero {
            VStack(alignment: .leading, spacing: 8) {
                Text(menu.company.isEmpty ? (en ? "Heritage Kitchen" : "مطبخ التراث") : menu.company)
                    .font(.system(.title2, design: .serif).weight(.bold)).fixedSize(horizontal: false, vertical: true)
                Text(en ? "Home-style Kuwaiti dishes, cooked fresh to order." : "أكلات كويتية بنفس البيت، تنطبخ لك طازجة.")
                    .font(.subheadline).foregroundStyle(Color.white.opacity(0.88)).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 6) {
                    Circle().fill(menu.store.isOpen ? Color(kitHex: "#7CCBA0") : Color(kitHex: "#F4908A")).frame(width: 8, height: 8)
                    Text(menu.store.isOpen ? (en ? "Open now" : "مفتوح الحين") : (en ? "Closed now" : "مغلق حالياً"))
                        .font(.footnote.weight(.semibold))
                }
                .padding(.horizontal, 10).padding(.vertical, 5)
                .background(Capsule().fill(Color.white.opacity(0.14)))
                .accessibilityElement(children: .combine)
                if let legal = menu.legal {
                    // The web header's «بيانات السجل التجاري» (i) button.
                    Button { withAnimation(.easeOut(duration: 0.2)) { showLegal.toggle() } } label: {
                        Label(en ? "Commercial registration" : "بيانات السجل التجاري", systemImage: "info.circle")
                            .font(.caption.weight(.semibold)).foregroundStyle(Color.white.opacity(0.85))
                            .frame(minHeight: 44, alignment: .leading)
                    }
                    .buttonStyle(.plain)
                    .accessibilityValue(showLegal ? (en ? "shown" : "ظاهرة") : "")
                    if showLegal {
                        VStack(alignment: .leading, spacing: 2) {
                            if !legal.tradeName.isEmpty { Text(verbatim: (en ? "Trade name: " : "الاسم التجاري: ") + legal.tradeName) }
                            if !legal.registration.isEmpty { Text(verbatim: (en ? "Commercial registration no.: " : "رقم السجل التجاري: ") + legal.registration) }
                        }
                        .font(.caption).foregroundStyle(Color.white.opacity(0.85)).fixedSize(horizontal: false, vertical: true)
                        .transition(.opacity)
                    }
                }
            }
        }
        .kitReveal()
    }

    // MARK: Web-only extras, opened inside the app

    /// The web's AI mood search («شنو مزاجك اليوم؟»): offered beside the native search, it opens the web menu in place.
    private var aiSearchLink: some View {
        Button { native.openWebPage("menu") } label: {
            Label(en ? "Ask the smart search on the website" : "جرّب البحث الذكي حسب مزاجك في الموقع", systemImage: "sparkles")
                .font(.footnote.weight(.semibold)).foregroundStyle(OTheme.gold)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
        .buttonStyle(.plain)
        .accessibilityHint(en ? "Opens the website menu inside the app" : "يفتح منيو الموقع داخل التطبيق")
    }

    /// The web's diwaniya banner: your diwaniya, the leaderboard, join or start one. The hub itself stays on the web.
    private var diwaniyaCard: some View {
        Button { native.openWebPage("menu") } label: {
            HStack(spacing: 12) {
                Image(systemName: "person.3.fill").font(.title3).foregroundStyle(OTheme.gold).frame(width: 46, height: 46)
                    .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(OTheme.goldFill.opacity(0.16)))
                VStack(alignment: .leading, spacing: 2) {
                    Text(en ? "The diwaniya" : "الديوانية").font(.system(.subheadline, design: .serif).weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                    Text(en ? "Your diwaniya, the leaderboard, or start one with your friends" : "ديوانيتك والترتيب، أو أسس ديوانية مع ربعك")
                        .font(.caption).foregroundStyle(KitTheme.textSecondary).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 6)
                Image(systemName: en ? "chevron.right" : "chevron.left").font(.footnote.weight(.bold)).foregroundStyle(KitTheme.textSecondary)
            }
            .contentShape(Rectangle())
            .kitCard(padding: KitTheme.Space.m)
        }
        .buttonStyle(KitPress())
        .accessibilityHint(en ? "Opens the diwaniya on the website inside the app" : "يفتح الديوانية من الموقع داخل التطبيق")
    }

    private func closedBanner(_ store: OStore) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "clock.badge.exclamationmark").foregroundStyle(KitTheme.warning)
            VStack(alignment: .leading, spacing: 2) {
                Text(en ? "The kitchen is closed right now" : "المطبخ مغلق حالياً").font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
                if !store.message.isEmpty, !en { Text(store.message).font(.footnote).foregroundStyle(KitTheme.textSecondary) }
                Text(en ? "You can browse, but ordering opens with the kitchen." : "تقدر تتصفح، والطلب يفتح مع فتح المطبخ.").font(.footnote).foregroundStyle(KitTheme.textSecondary)
            }
            Spacer(minLength: 0)
        }
        .padding(KitTheme.Space.m)
        .background(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).fill(KitTheme.warning.opacity(0.12)))
        .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).strokeBorder(KitTheme.warning.opacity(0.4), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    // MARK: Categories

    private func categoryRow(_ menu: OMenuPayload) -> some View {
        OHScroll {
            HStack(spacing: 8) {
                OPill(title: (en ? "All " : "الكل ") + "\(menu.products.count)", selected: category == nil) { category = nil }
                ForEach(menu.categories) { c in
                    OPill(title: "\(c.name) \(c.count)", selected: category == c.name) { category = category == c.name ? nil : c.name }
                }
            }.padding(.vertical, 2)
        }
    }

    // MARK: Products

    @ViewBuilder
    private func content(_ menu: OMenuPayload) -> some View {
        let searching = !query.trimmingCharacters(in: .whitespaces).isEmpty
        if searching, data.searchIDs == nil {
            HStack(spacing: 10) { ProgressView(); Text(en ? "Searching…" : "نبحث لك…").foregroundStyle(KitTheme.textSecondary) }
                .frame(maxWidth: .infinity).padding(.vertical, 30)
        } else {
            let groups = OMenu.groups(menu, category: searching ? nil : category, onlyIDs: searching ? data.searchIDs : nil)
            if groups.isEmpty {
                emptyResult(searching)
            } else {
                if !searching, category == nil {
                    let top = OMenu.topProducts(menu)
                    if !top.isEmpty { topRow(top) }
                }
                ForEach(Array(groups.enumerated()), id: \.element.id) { i, g in
                    VStack(alignment: .leading, spacing: KitTheme.Space.m) {
                        OSectionHeader(title: g.category, detail: "\(g.items.count)")
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 300 : 165), spacing: 12, alignment: .top)], spacing: 12) {
                            ForEach(g.items) { p in card(p, open: menu.store.isOpen) }
                        }
                    }
                    .kitReveal(delay: Double(min(i, 4)) * 0.04)
                }
            }
        }
    }

    private func emptyResult(_ searching: Bool) -> some View {
        KitEmptyView(symbol: searching ? "magnifyingglass" : "fork.knife",
                     title: searching ? (en ? "Nothing matches your search" : "ما لقينا شي يطابق بحثك") : (en ? "The menu is empty right now" : "المنيو فاضي حالياً"),
                     message: searching ? (en ? "Try another word, or clear the search." : "جرّب كلمة ثانية أو امسح البحث.") : nil,
                     actionTitle: searching ? (en ? "Clear search" : "امسح البحث") : nil, action: searching ? { query = "" } : nil)
            .frame(minHeight: 260)
    }

    private func topRow(_ top: [OProduct]) -> some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.m) {
            OSectionHeader(title: en ? "Most ordered" : "الأكثر طلباً", symbol: "flame")
            OHScroll {
                HStack(spacing: 12) {
                    ForEach(top) { p in
                        card(p, open: data.menu.value?.store.isOpen ?? true).frame(width: typeSize.isAccessibilitySize ? 260 : 170)
                    }
                }.padding(.vertical, 12).padding(.horizontal, 2)
            }
        }
        .kitReveal(delay: 0.05)
    }

    private func card(_ p: OProduct, open: Bool) -> some View {
        Button { KitHaptics.select(); chosen = p } label: {
            VStack(alignment: .leading, spacing: 8) {
                Color.clear.aspectRatio(1.35, contentMode: .fit)
                    .overlay(OProductImage(product: p).grayscale(p.outOfStock ? 0.5 : 0))
                    .overlay(alignment: .topLeading) {
                        if p.isNew, !p.outOfStock { KitChip(text: en ? "New" : "جديد", tint: OTheme.goldFill, filled: true).foregroundStyle(Color(kitHex: "#14291F")).padding(6) }
                    }
                    .overlay { if p.outOfStock { soldOutBadge } }
                Text(verbatim: OText.isolate(p.displayName(english: en))).font(.subheadline.weight(.semibold)).foregroundStyle(KitTheme.textPrimary)
                    .multilineTextAlignment(.leading).lineLimit(3).fixedSize(horizontal: false, vertical: true)
                HStack(alignment: .center, spacing: 6) {
                    Text(verbatim: p.priceLabel(english: en))
                        .font(.footnote.weight(.bold).monospacedDigit()).foregroundStyle(OTheme.gold)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    addButton(p, open: open)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .kitCard(padding: 10)
            .opacity(p.outOfStock ? 0.75 : 1)
        }
        .buttonStyle(KitPress())
        // Same as the page: a sold-out dish stays on the menu but does not open or go into the cart.
        .disabled(p.outOfStock)
        .accessibilityElement(children: .combine)
        .accessibilityValue(p.outOfStock ? (en ? "Sold out" : "نفذت الكمية") : "")
        .accessibilityHint(p.outOfStock ? "" : (en ? "Opens the dish" : "يفتح تفاصيل الطبق"))
    }

    /// The page's red «نفذت الكمية» stamp.
    private var soldOutBadge: some View {
        Text(en ? "Sold out" : "نفذت الكمية")
            .font(.footnote.weight(.black)).foregroundStyle(.white)
            .padding(.horizontal, 14).padding(.vertical, 5)
            .background(Capsule().fill(Color.red.opacity(0.9)))
            .overlay(Capsule().strokeBorder(.white.opacity(0.5), lineWidth: 1))
            .rotationEffect(.degrees(-6))
            .shadow(color: .black.opacity(0.2), radius: 6, y: 3)
    }

    @ViewBuilder
    private func addButton(_ p: OProduct, open: Bool) -> some View {
        if p.isQuickAdd {
            Button { quickAdd(p) } label: {
                Group {
                    if data.busy.contains("add-" + p.id) { ProgressView().tint(OTheme.onAction) } else { Image(systemName: "plus").font(.subheadline.weight(.bold)) }
                }
                .foregroundStyle(OTheme.onAction).frame(width: 36, height: 36)
                .background(Circle().fill(OTheme.action)).opacity(open ? 1 : 0.35)
            }
            .buttonStyle(KitPress())
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
            .disabled(!open)
            .accessibilityLabel(en ? "Add \(p.displayName(english: true)) to cart" : "أضف \(p.name) للسلة")
        } else if p.outOfStock {
            Image(systemName: "plus").font(.subheadline.weight(.bold)).foregroundStyle(KitTheme.textSecondary.opacity(0.5))
                .frame(width: 36, height: 36).background(Circle().fill(KitTheme.surfaceRaised)).accessibilityHidden(true)
        } else {
            Image(systemName: "slider.horizontal.3").font(.subheadline).foregroundStyle(KitTheme.textSecondary).frame(width: 36, height: 36).accessibilityHidden(true)
        }
    }

    private func quickAdd(_ p: OProduct) {
        problem = nil
        Task {
            if let e = await data.add(productId: p.id, state: OSelection()) { KitHaptics.error(); problem = e }
            else { KitHaptics.success(); toast = en ? "Added \(p.displayName(english: true)) to your cart" : "أضفنا \(p.name) للسلة" }
        }
    }
}

// MARK: - The bar over the menu: your cart

struct CartBar: View {
    @ObservedObject private var native = OrderNative.shared
    @ObservedObject private var data = OrderData.shared
    @Environment(\.oEnglish) private var en
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Button { native.openCart() } label: {
            HStack(spacing: 12) {
                ZStack {
                    Circle().fill(OTheme.onAction.opacity(0.18)).frame(width: 34, height: 34)
                    Text(verbatim: "\(native.cartCount)").font(.footnote.weight(.bold).monospacedDigit())
                }
                Text(en ? "View cart" : "عرض السلة").font(.headline)
                Spacer(minLength: 8)
                if let total = data.cart.value?.itemsTotal, total > 0 { Text(verbatim: OMoney.format(total, english: en)).font(.subheadline.weight(.bold).monospacedDigit()) }
                Image(systemName: en ? "chevron.right" : "chevron.left").font(.footnote.weight(.bold))
            }
            .foregroundStyle(OTheme.onAction)
            .padding(.horizontal, 16).frame(minHeight: 56)
            .background(Capsule().fill(OTheme.action))
            .overlay(Capsule().strokeBorder(Color(kitHex: "#E7BF5E").opacity(0.45), lineWidth: 0.8))
            .shadow(color: .black.opacity(0.25), radius: 14, y: 6)
        }
        .buttonStyle(KitPress())
        .padding(.horizontal, KitTheme.Space.l).padding(.bottom, 8)
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        .accessibilityLabel(en ? "View cart, \(native.cartCount) items" : "عرض السلة، \(native.cartCount) أصناف")
    }
}

// MARK: - The dish: options, extras, add-ons, note. Prices and rules come from the page, tap by tap.

struct ProductSheet: View {
    let product: OProduct
    let storeOpen: Bool
    var added: (String) -> Void
    @ObservedObject private var data = OrderData.shared
    @Environment(\.dismiss) private var dismiss
    @Environment(\.oEnglish) private var en
    @State private var view: OSelectionView?
    @State private var failure: String?
    @State private var working = false
    @State private var note = ""
    @State private var adding = false

    var body: some View {
        NavigationStack {
            Group {
                if let view { sheetBody(view) }
                else if let failure {
                    KitEmptyView(symbol: "exclamationmark.triangle", title: failure, actionTitle: en ? "Try again" : "أعد المحاولة") { Task { await start() } }
                } else { KitSkeletonList(rows: 3) }
            }
            .navigationTitle(Text(verbatim: product.displayName(english: en)))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(en ? "Close" : "إغلاق") { dismiss() } }
            }
            .background(KitBackdrop().ignoresSafeArea())
        }
        .presentationDetents([.large])
        .task { await start() }
    }

    private func start() async {
        failure = nil
        do { view = try await data.quote(productId: product.id); note = view?.state.note ?? "" }
        catch { failure = KitAPI.classify(error).message }
    }

    private func act(_ action: [String: Any]) {
        guard let current = view, !working else { return }
        working = true
        KitHaptics.select()
        Task {
            defer { working = false }
            if let next = try? await data.quote(productId: product.id, state: current.state, action: action) { view = next }
            else { failure = nil }
        }
    }

    private func sheetBody(_ v: OSelectionView) -> some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: KitTheme.Space.l) {
                    Color.clear.aspectRatio(1.9, contentMode: .fit).overlay(OProductImage(product: product, corner: KitTheme.Radius.l))
                    HStack(alignment: .firstTextBaseline) {
                        Text(verbatim: OText.isolate(product.displayName(english: en))).font(.system(.title3, design: .serif).weight(.bold)).foregroundStyle(KitTheme.textPrimary)
                        Spacer(minLength: 8)
                        Text(verbatim: product.marketPrice && !(v.unit > 0) ? product.priceLabel(english: en) : OMoney.format(v.unit, english: en))
                            .font(.headline.monospacedDigit()).foregroundStyle(OTheme.gold)
                    }
                    if !product.prep.isEmpty {
                        Label { Text(verbatim: OText.isolate(product.prep)).font(.footnote) } icon: { Image(systemName: "info.circle") }
                            .foregroundStyle(KitTheme.textSecondary)
                    }
                    if product.outOfStock {
                        OProblemBanner(message: en ? "Sold out. This dish cannot be added right now." : "نفذت الكمية، ما نقدر نضيف هذا الطبق حالياً.")
                    } else if !storeOpen {
                        OProblemBanner(message: en ? "The kitchen is closed right now, so this cannot be added yet." : "المطبخ مغلق حالياً، ما نقدر نضيف الطبق للسلة.")
                    }
                    if let sheetError { OProblemBanner(message: sheetError) }
                    if !product.options.isEmpty { optionsBlock(v) }
                    if !product.extras.isEmpty { extrasBlock(v) }
                    if !v.addons.isEmpty { addonsBlock(v) }
                    noteBlock
                }
                .padding(KitTheme.Space.l).oReadable(700)
            }
            .scrollDismissesKeyboard(.interactively)
            footer(v)
        }
    }

    private func optionsBlock(_ v: OSelectionView) -> some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.s) {
            OSectionHeader(title: en ? "Choose one" : "اختر واحد")
            OHScroll {
                HStack(spacing: 8) {
                    ForEach(product.options, id: \.self) { o in
                        OPill(title: o, selected: v.state.option == o) { act(["type": "option", "value": o]) }
                    }
                }.padding(.vertical, 2)
            }
        }
    }

    private func extrasBlock(_ v: OSelectionView) -> some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.s) {
            OSectionHeader(title: en ? "Extras" : "إضافات")
            VStack(spacing: 0) {
                ForEach(product.extras) { e in
                    let on = v.state.extras.contains(e.name)
                    Button { act(["type": "extra", "name": e.name]) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: on ? "checkmark.circle.fill" : "circle").foregroundStyle(on ? OTheme.gold : KitTheme.textSecondary).imageScale(.large)
                            Text(verbatim: OText.isolate(e.name)).foregroundStyle(KitTheme.textPrimary).multilineTextAlignment(.leading)
                            Spacer(minLength: 8)
                            if e.price > 0 { Text(verbatim: "+" + OMoney.format(e.price, english: en)).font(.footnote.monospacedDigit()).foregroundStyle(KitTheme.textSecondary) }
                        }
                        .frame(minHeight: 48).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(on ? [.isSelected] : [])
                    if e.id != product.extras.last?.id { Divider() }
                }
            }
            .padding(.horizontal, KitTheme.Space.m).background(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).fill(KitTheme.surface))
        }
    }

    private func addonsBlock(_ v: OSelectionView) -> some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.s) {
            OSectionHeader(title: en ? "Add-ons" : "الإضافات والتجهيزات")
            VStack(spacing: 0) {
                ForEach(v.addons) { a in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 12) {
                            Button { if !a.required, a.available { act(["type": "addon", "id": a.key]) } } label: {
                                Image(systemName: a.selected ? "checkmark.square.fill" : "square")
                                    .foregroundStyle(a.available ? (a.selected ? OTheme.gold : KitTheme.textSecondary) : KitTheme.textSecondary.opacity(0.5)).imageScale(.large)
                                    .frame(minWidth: 44, minHeight: 44)
                            }
                            .buttonStyle(.plain).disabled(a.required || !a.available)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(verbatim: OText.isolate(a.name)).foregroundStyle(a.available ? KitTheme.textPrimary : KitTheme.textSecondary)
                                if a.required { Text(en ? "Required" : "مطلوب").font(.caption).foregroundStyle(OTheme.gold) }
                                if !a.hiddenPrice, a.price > 0 { Text(verbatim: OMoney.format(a.price, english: en)).font(.caption.monospacedDigit()).foregroundStyle(KitTheme.textSecondary) }
                            }
                            Spacer(minLength: 8)
                            if a.selected, a.available, a.max > a.min || a.max > 1 {
                                HStack(spacing: 4) {
                                    stepperButton("minus", enabled: a.qty > a.min) { act(["type": "addonQty", "id": a.key, "delta": -1]) }
                                    Text(verbatim: "\(a.qty)").font(.subheadline.weight(.bold).monospacedDigit()).frame(minWidth: 24)
                                    stepperButton("plus", enabled: a.qty < a.max) { act(["type": "addonQty", "id": a.key, "delta": 1]) }
                                }
                            }
                        }
                        if !a.available, !a.message.isEmpty {
                            // The page's own sentence for why this add-on is not offered with this quantity.
                            Text(verbatim: a.message).font(.caption).foregroundStyle(KitTheme.warning).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(.vertical, 4)
                    if a.id != v.addons.last?.id { Divider() }
                }
            }
            .padding(.horizontal, KitTheme.Space.m).background(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).fill(KitTheme.surface))
        }
    }

    private var noteBlock: some View {
        VStack(alignment: .leading, spacing: KitTheme.Space.s) {
            OSectionHeader(title: en ? "Note for the kitchen" : "ملاحظة للمطبخ")
            TextField("", text: $note, prompt: Text(en ? "Anything we should know?" : "أي شي تبينا نعرفه؟").foregroundColor(KitTheme.textSecondary), axis: .vertical)
                .lineLimit(2...4).padding(KitTheme.Space.m)
                .background(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).fill(KitTheme.surface))
                .overlay(RoundedRectangle(cornerRadius: KitTheme.Radius.m, style: .continuous).strokeBorder(KitTheme.separator, lineWidth: 1))
                .onChange(of: note) { if $0.count > 500 { note = String($0.prefix(500)) } }
        }
    }

    private func stepperButton(_ symbol: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.footnote.weight(.bold)).frame(width: 32, height: 32)
                .background(Circle().fill(KitTheme.surfaceRaised)).overlay(Circle().strokeBorder(KitTheme.separator, lineWidth: 1))
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).foregroundStyle(KitTheme.textPrimary).opacity(enabled ? 1 : 0.35).disabled(!enabled || working)
        .accessibilityLabel(symbol == "plus" ? (en ? "Increase" : "زيادة") : (en ? "Decrease" : "تقليل"))
    }

    private func footer(_ v: OSelectionView) -> some View {
        let canAdd = v.canAdd && storeOpen && !product.outOfStock
        return VStack(spacing: 8) {
            if !v.canAdd, storeOpen, !product.outOfStock {
                Text(en ? "Complete the required choices to add this dish." : "كمّل الاختيارات المطلوبة عشان تضيف الطبق.")
                    .font(.footnote).foregroundStyle(KitTheme.warning).multilineTextAlignment(.center)
            }
            HStack(spacing: 12) {
                HStack(spacing: 4) {
                    stepperButton("minus", enabled: v.state.quantity > 1) { act(["type": "quantity", "value": v.state.quantity - 1]) }
                    Text(verbatim: "\(v.state.quantity)").font(.headline.monospacedDigit()).frame(minWidth: 28)
                    stepperButton("plus", enabled: v.state.quantity < 99) { act(["type": "quantity", "value": v.state.quantity + 1]) }
                }
                OPrimaryButton(title: v.total > 0 ? (en ? "Add · " : "أضف · ") + OMoney.format(v.total, english: en) : (en ? "Add" : "أضف"), symbol: "bag.badge.plus", busy: adding, enabled: canAdd) { add(v) }
            }
        }
        .padding(.horizontal, KitTheme.Space.l).padding(.vertical, KitTheme.Space.m)
        .background(.regularMaterial)
        .overlay(alignment: .top) { Divider() }
    }

    private func add(_ v: OSelectionView) {
        var state = v.state; state.note = note
        adding = true
        Task {
            defer { adding = false }
            if let e = await data.add(productId: product.id, state: state) { KitHaptics.error(); failure = nil; sheetError = e; return }
            KitHaptics.success()
            added(product.displayName(english: en))
            dismiss()
        }
    }

    @State private var sheetError: String?
}
