import SwiftUI

// MARK: - التراث's identity on the watch
//
// The iPhone widgets' own colours (`OrderPalette` in apple/ios/App/Shared/OrderShared.swift: the site's palm green, its
// deep ground and the night gold of ShellAccent). Gold for a touch of colour on the black ground. No new colours.

enum OrderWristStyle {
    static let green = Color(red: 13 / 255, green: 58 / 255, blue: 34 / 255)
    static let deep = Color(red: 14 / 255, green: 31 / 255, blue: 23 / 255)
    static let gold = Color(red: 231 / 255, green: 191 / 255, blue: 94 / 255)

    static var field: LinearGradient {
        LinearGradient(colors: [green, deep], startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    static func symbol(stage: String) -> String {
        switch stage {
        case "pending": return "hourglass"
        case "qatya": return "person.3"
        case "paid": return "checkmark.seal"
        case "preparing": return "frying.pan"
        case "onTheWay": return "bicycle"
        case "delivered": return "checkmark.circle"
        default: return "bag"
        }
    }
    static let qatyaSymbol = "person.3"
    static let drawSymbol = "dice"
    static let orderSymbol = "bag"

    static func symbol(for day: WatchDay) -> String {
        switch day {
        case .waiting: return "iphone"
        case .signedOut: return "person.crop.circle.badge.exclamationmark"
        case .stale, .partial: return "clock.arrow.circlepath"
        default: return orderSymbol
        }
    }

    static func symbol(for face: OrderFace) -> String {
        switch face {
        case .order(let f): return f.moment == "lottery" ? drawSymbol : symbol(stage: f.stage)
        case .qatya: return qatyaSymbol
        case .delivered: return "checkmark.circle"
        case .state(let d): return symbol(for: d)
        }
    }

    static let theme = WatchKitTheme(accent: gold, highlight: gold, card: green.opacity(0.85))
}

/// The widget kinds, shared by the app (which reloads them) and the widget extension (which draws them).
enum OrderWristKinds {
    static let face = "OrderWatchFace"
    static let stack = "OrderWatchStack"
}
