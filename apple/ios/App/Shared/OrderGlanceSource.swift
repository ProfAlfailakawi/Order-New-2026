import Foundation

extension GlanceSource where Reading == OrderGlance {
    /// The app and its widgets open the same drawer of the shared keychain group.
    static var order: GlanceSource<OrderGlance> {
        GlanceSource(vault: GlanceVault(service: OrderShared.service, accessGroup: OrderShared.accessGroup),
                     baseURL: URL(string: "https://alturathkw.shop")!, path: "/api/widget")
    }
}
