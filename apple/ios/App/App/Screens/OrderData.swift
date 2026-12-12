import SwiftUI
import Combine

// MARK: - What each screen reads: one copy each, shared by every tab and every window

/// A nested resource must forward its own changes, or a screen watching only this object would never redraw.
@MainActor
final class OrderData: ObservableObject {
    static let shared = OrderData()

    @Published private(set) var menu = KitResource<OMenuPayload>()
    @Published private(set) var cart = KitResource<OCartPayload>()
    @Published private(set) var checkout = KitResource<OCheckoutState>()
    @Published private(set) var regions = KitResource<ORegionsPayload>()
    @Published private(set) var track = KitResource<OTrackPayload>()
    @Published private(set) var profile = KitResource<OProfile>()
    /// Search answer: the ids of the page's own smart match, for the term it was asked for.
    @Published private(set) var searchIDs: [String]?
    @Published private(set) var searching = false
    /// Writes in flight (a row rests meanwhile).
    @Published private(set) var busy: Set<String> = []
    private var bag: [AnyCancellable] = []
    private var searchTask: Task<Void, Never>?
    private var native: OrderNative { OrderNative.shared }

    init() { forward() }

    private func forward() {
        bag = [menu.objectWillChange, cart.objectWillChange, checkout.objectWillChange, regions.objectWillChange, track.objectWillChange, profile.objectWillChange]
            .map { $0.sink { [weak self] _ in self?.objectWillChange.send() } }
    }

    // MARK: Reads

    func loadMenu(force: Bool = false) async {
        await menu.load(key: "menu", store: native.store, force: force) { [native] in
            try await native.api.get("/native/menu", as: OMenuPayload.self)
        }
        if let m = menu.value { OrderCompanion.shared.indexMenu(m, english: native.english) }
    }

    /// The cart and the checkout belong to this moment, not to the disk: never cached.
    func loadCart(force: Bool = true) async {
        await cart.load(key: "cart", store: nil, force: force) { [native] in
            try await native.api.get("/native/cart", as: OCartPayload.self)
        }
    }

    func loadCheckout(force: Bool = true) async {
        await checkout.load(key: "checkout", store: nil, force: force) { [native] in
            try await native.api.get("/native/checkout/state", as: OCheckoutState.self)
        }
    }

    func loadRegions() async {
        await regions.load(key: "regions", store: native.store) { [native] in
            try await native.api.get("/native/regions", as: ORegionsPayload.self)
        }
    }

    func loadTrack(phone: String, force: Bool = false) async {
        guard phone.count == 8 else { return }
        await track.load(key: "track-" + phone, store: native.store, force: force) { [native] in
            try await native.api.get("/native/track", query: ["phone": phone], as: OTrackPayload.self)
        }
        // The widget and Spotlight show the person's OWN orders only: a lookup of another number never reaches them.
        // `fresh`: a reading shown from the offline cache must not move the card back over a newer push.
        if phone == native.phone, let orders = track.value?.orders {
            var fresh = false
            if case .loaded(_, false, _) = track.state { fresh = true }
            OrderCompanion.shared.update(orders: orders, english: native.english, fresh: fresh)
        }
    }

    func loadProfile(phone: String, force: Bool = false) async {
        guard phone.count == 8 else { return }
        await profile.load(key: "profile-" + phone, store: native.store, force: force) { [native] in
            try await native.api.get("/native/track/profile", query: ["phone": phone], as: OProfile.self)
        }
    }

    /// Another phone is another person: nothing of the previous lookup stays on screen.
    func resetTrack() {
        track = KitResource<OTrackPayload>(); profile = KitResource<OProfile>(); forward(); objectWillChange.send()
    }

    // MARK: Search (the page's own smart search decides what matches)

    func search(_ term: String) {
        searchTask?.cancel()
        let t = term.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { searchIDs = nil; searching = false; return }
        searching = true
        searchTask = Task { [native] in
            try? await Task.sleep(nanoseconds: 280_000_000)
            guard !Task.isCancelled else { return }
            let ids = try? await native.api.get("/native/menu/search", query: ["q": t], as: OIDList.self).ids
            guard !Task.isCancelled else { return }
            if let ids { self.searchIDs = ids }
            else if let products = self.menu.value?.products {
                // The page could not be asked: match what is already here, so the field never goes dead.
                self.searchIDs = products.filter { OText.matches($0, query: t) }.map(\.id)
            }
            self.searching = false
        }
    }

    // MARK: Writes. Each answers nil on success, or the sentence the person should read.

    private func friendly(_ error: Error) -> String {
        let en = native.english
        let kit = KitAPI.classify(error)
        switch kit {
        case .offline, .timeout: return kit.message
        case .notFound: return en ? "That item is no longer available. Refresh the menu." : "هذا الصنف ما عاد متوفر. حدّث المنيو."
        case .forbidden(let m): return en ? "The restaurant is closed right now." : (m ?? "المطعم مغلق حالياً")
        case .conflict(let m, let code) where code == "OUT_OF_STOCK":
            return en ? "Sold out. This dish cannot be added right now." : (m ?? "نفذت الكمية")
        case .server(let status, let m):
            if status == 422 { return en ? "Please check the details and try again." : (m ?? "تأكد من البيانات وحاول مرة ثانية.") }
            return en ? "Something went wrong. Try again." : (m ?? kit.message)
        default: return kit.message
        }
    }

    func quote(productId: String, state: OSelection? = nil, action: [String: Any]? = nil) async throws -> OSelectionView {
        var body: [String: Any] = ["productId": productId]
        if let state { body["state"] = state.json }
        if let action { body["action"] = action }
        return try await native.api.send("POST", "/native/product/quote", json: body, as: OSelectionView.self)
    }

    func add(productId: String, state: OSelection) async -> String? {
        // A second tap while the first is on its way is the same tap: one line in the cart, not two.
        guard !busy.contains("add-" + productId) else { return nil }
        busy.insert("add-" + productId); defer { busy.remove("add-" + productId) }
        do {
            try await native.api.sendIgnoringBody("POST", "/native/cart/add", json: ["productId": productId, "state": state.json])
            return nil
        } catch { return friendly(error) }
    }

    func remove(lineID: String) async -> String? {
        guard !busy.contains(lineID) else { return nil }
        busy.insert(lineID); defer { busy.remove(lineID) }
        do {
            try await native.api.sendIgnoringBody("POST", "/native/cart/remove", json: ["id": lineID])
            await loadCart(); await loadCheckout()
            return nil
        } catch { return friendly(error) }
    }

    func applyPromo(_ code: String) async -> String? {
        // One code at a time: a second tap while the first is on its way is the same tap (cart only; nothing here pays).
        guard !busy.contains("promo") else { return nil }
        busy.insert("promo"); defer { busy.remove("promo") }
        do {
            try await native.api.sendIgnoringBody("POST", "/native/cart/promo", json: ["code": code])
            await loadCart(); await loadCheckout()
            return nil
        } catch {
            if case .server(422, let m) = KitAPI.classify(error) { return native.english ? "That code is not valid." : (m ?? "الكوبون مو صحيح") }
            return friendly(error)
        }
    }

    func clearPromo() async {
        try? await native.api.sendIgnoringBody("POST", "/native/cart/promo/clear", json: [:])
        await loadCart(); await loadCheckout()
    }

    /// The delivery form's fields travel to the page as typed; the page keeps them (and prices the delivery from them).
    func saveFields(phone: String? = nil, name: String? = nil, notes: String? = nil, address: OAddress? = nil) async {
        var body: [String: Any] = [:]
        if let phone { body["phone"] = phone }
        if let name { body["name"] = name }
        if let notes { body["notes"] = notes }
        if let address { body["address"] = address.json }
        guard !body.isEmpty else { return }
        try? await native.api.sendIgnoringBody("POST", "/native/checkout/fields", json: body)
        await loadCheckout()
    }

    func sameOrder() async -> String? {
        guard !busy.contains("same") else { return nil }
        busy.insert("same"); defer { busy.remove("same") }
        do {
            try await native.api.sendIgnoringBody("POST", "/native/checkout/same-order", json: [:])
            await loadCart(); await loadCheckout()
            return nil
        } catch { return friendly(error) }
    }

    /// Payment is the web's. The page checks the form once more before it moves to that step.
    func goToPayment() async -> String? {
        guard !busy.contains("pay") else { return nil }
        busy.insert("pay"); defer { busy.remove("pay") }
        do {
            try await native.api.sendIgnoringBody("POST", "/native/checkout/step", json: ["step": "payment"])
            return nil
        } catch { return friendly(error) }
    }

    func repay(orderID: String) async -> String? {
        // One payment link per tap: a second tap never asks the page for another.
        guard !busy.contains("repay-" + orderID) else { return nil }
        busy.insert("repay-" + orderID); defer { busy.remove("repay-" + orderID) }
        do { try await native.api.sendIgnoringBody("POST", "/native/track/repay", json: ["id": orderID]); return nil }
        catch {
            if case .server(422, let m) = KitAPI.classify(error) { return native.english ? "We could not create a new payment link." : (m ?? "ما قدرنا ننشئ رابط دفع جديد.") }
            return friendly(error)
        }
    }

    func reorder(orderID: String) async -> String? {
        // One «order again» per tap: a second tap never adds the same order to the cart twice.
        guard !busy.contains("reorder-" + orderID) else { return nil }
        busy.insert("reorder-" + orderID); defer { busy.remove("reorder-" + orderID) }
        do { try await native.api.sendIgnoringBody("POST", "/native/track/reorder", json: ["id": orderID]); return nil }
        catch { return friendly(error) }
    }

    func openOnWeb(orderID: String) async {
        try? await native.api.sendIgnoringBody("POST", "/native/track/open-web", json: ["id": orderID])
    }
}
