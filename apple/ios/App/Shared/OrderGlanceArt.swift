import SwiftUI

// MARK: - The kitchen's own signature (no logo, no image files: drawn here)
//
// A copper pot that tells the stage at a glance, a sadu band woven one piece per stage, and the light of the day on the palm green.
// Every state also has its word beside it, so none of this carries a meaning alone.

enum OrderPotMood: Equatable {
    case waiting, cooking, road, served, stopped, resting

    static func of(_ o: OrderGlanceItem?) -> OrderPotMood {
        guard let o else { return .resting }
        switch o.stage ?? o.kind {
        case "preparing", "paid": return .cooking
        case "onTheWay": return .road
        case "delivered": return .served
        case "cancelled", "failed": return .stopped
        default: return .waiting
        }
    }
}

struct OrderPot: View {
    let mood: OrderPotMood
    /// Tinted and clear Home Screens keep only the brightness of a colour.
    var plain = false

    var body: some View {
        Canvas { context, size in
            let u = min(size.width, size.height) / 100
            var g = context
            g.translateBy(x: (size.width - 100 * u) / 2, y: (size.height - 100 * u) / 2)
            g.scaleBy(x: u, y: u)
            let dim = mood == .resting || mood == .stopped
            let copper: GraphicsContext.Shading = plain ? .color(.white.opacity(dim ? 0.45 : 0.95)) : .linearGradient(
                Gradient(colors: dim ? [Self.copper.opacity(0.5), Self.shade.opacity(0.5)] : [Self.light, Self.copper, Self.shade]),
                startPoint: CGPoint(x: 18, y: 36), endPoint: CGPoint(x: 82, y: 92))

            // Belly, rim and the two ring handles.
            var belly = Path()
            belly.move(to: CGPoint(x: 18, y: 52))
            belly.addCurve(to: CGPoint(x: 34, y: 88), control1: CGPoint(x: 16, y: 70), control2: CGPoint(x: 22, y: 86))
            belly.addQuadCurve(to: CGPoint(x: 66, y: 88), control: CGPoint(x: 50, y: 93))
            belly.addCurve(to: CGPoint(x: 82, y: 52), control1: CGPoint(x: 78, y: 86), control2: CGPoint(x: 84, y: 70))
            belly.closeSubpath()
            g.fill(belly, with: copper)
            g.fill(Path(roundedRect: CGRect(x: 14, y: 46, width: 72, height: 7), cornerRadius: 3.5), with: copper)
            for x in [7.0, 81.0] { g.stroke(Path(ellipseIn: CGRect(x: x, y: 52, width: 12, height: 12)), with: copper, lineWidth: 3.5) }
            // Hammered dots along the shoulder.
            for i in 0..<7 {
                g.fill(Path(ellipseIn: CGRect(x: 27 + Double(i) * 7.4, y: 61, width: 2.6, height: 2.6)), with: .color(.black.opacity(0.28)))
            }

            // The lid: shut on the way and at rest, lifted while cooking, set aside once served.
            var lid = g
            if mood == .cooking { lid.translateBy(x: 0, y: -6) }
            if mood == .served { lid.translateBy(x: 30, y: -12); lid.rotate(by: .degrees(18)) }
            var dome = Path()
            dome.move(to: CGPoint(x: 20, y: 45))
            dome.addQuadCurve(to: CGPoint(x: 80, y: 45), control: CGPoint(x: 50, y: 18))
            dome.closeSubpath()
            lid.fill(dome, with: copper)
            lid.fill(Path(ellipseIn: CGRect(x: 45, y: 24, width: 10, height: 10)), with: copper)

            let cream: GraphicsContext.Shading = .color(plain ? .white.opacity(0.8) : Self.cream.opacity(0.85))
            let pen = StrokeStyle(lineWidth: 3, lineCap: .round)
            switch mood {
            case .cooking:
                for (x, top) in [(34.0, 8.0), (50.0, 0.0), (66.0, 8.0)] {
                    var steam = Path()
                    steam.move(to: CGPoint(x: x, y: top + 17))
                    steam.addCurve(to: CGPoint(x: x, y: top), control1: CGPoint(x: x - 8, y: top + 12), control2: CGPoint(x: x + 8, y: top + 5))
                    g.stroke(steam, with: cream, style: pen)
                }
            case .road:
                for (y, w) in [(18.0, 22.0), (28.0, 14.0)] {
                    var wind = Path(); wind.move(to: CGPoint(x: 2, y: y)); wind.addLine(to: CGPoint(x: 2 + w, y: y))
                    g.stroke(wind, with: cream, style: pen)
                }
            case .served:
                for (a, b) in [(CGPoint(x: 28, y: 36), CGPoint(x: 22, y: 26)), (CGPoint(x: 42, y: 32), CGPoint(x: 40, y: 19))] {
                    var spark = Path(); spark.move(to: a); spark.addLine(to: b); g.stroke(spark, with: cream, style: pen)
                }
            case .waiting, .stopped, .resting: break
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    static let light = Color(red: 0.95, green: 0.70, blue: 0.49)
    static let copper = Color(red: 0.78, green: 0.48, blue: 0.29)
    static let shade = Color(red: 0.49, green: 0.26, blue: 0.16)
    static let cream = Color(red: 0.96, green: 0.91, blue: 0.80)
}

/// One woven piece per stage: a finished piece is full sadu, the next ones are only its threads.
struct OrderSaduBand: View {
    let done: Int
    let total: Int
    var plain = false
    var rightToLeft = true

    var body: some View {
        Canvas { context, size in
            let count = min(max(total, 1), 7), reached = min(max(done, 0), count)
            let gap = 3.0, w = (size.width - gap * Double(count - 1)) / Double(count), h = size.height
            let gold = plain ? Color.white : OrderPalette.gold
            let cream = plain ? Color.white.opacity(0.7) : OrderPot.cream
            let red = plain ? Color.white.opacity(0.45) : Color(red: 0.66, green: 0.23, blue: 0.19)
            for i in 0..<count {
                let x = Double(rightToLeft ? count - 1 - i : i) * (w + gap)
                let box = CGRect(x: x, y: 0, width: w, height: h)
                guard i < reached else {
                    for y in [h * 0.3, h * 0.7] {
                        var thread = Path(); thread.move(to: CGPoint(x: x, y: y)); thread.addLine(to: CGPoint(x: x + w, y: y))
                        context.stroke(thread, with: .color(.white.opacity(0.28)), style: StrokeStyle(lineWidth: 1, dash: [3, 2]))
                    }
                    continue
                }
                context.fill(Path(roundedRect: box, cornerRadius: 2), with: .color(red))
                let teeth = max(2, Int((w / (h * 0.8)).rounded())), t = w / Double(teeth)
                var top = Path(), bottom = Path()
                for k in 0..<teeth {
                    let at = x + Double(k) * t
                    top.addLines([CGPoint(x: at, y: 0), CGPoint(x: at + t, y: 0), CGPoint(x: at + t / 2, y: h * 0.42)]); top.closeSubpath()
                    bottom.addLines([CGPoint(x: at, y: h), CGPoint(x: at + t, y: h), CGPoint(x: at + t / 2, y: h * 0.58)]); bottom.closeSubpath()
                    var eye = Path()
                    eye.addLines([CGPoint(x: at + t / 2, y: h * 0.34), CGPoint(x: at + t * 0.72, y: h * 0.5), CGPoint(x: at + t / 2, y: h * 0.66), CGPoint(x: at + t * 0.28, y: h * 0.5)])
                    eye.closeSubpath()
                    context.fill(eye, with: .color(cream))
                }
                context.fill(top, with: .color(gold)); context.fill(bottom, with: .color(gold))
            }
        }
        .frame(height: 12)
        .accessibilityHidden(true)
    }
}

/// The palm green under the light of the hour in Kuwait: morning, noon, sunset, night. Text stays on a dark ground in all four.
struct OrderDaylight: View {
    let date: Date
    /// The next moments the light changes (05, 10, 16 and 19 in Kuwait).
    static func changes(after now: Date) -> [Date] {
        let offset = Double(OrderLiveClock.kuwaitOffset)
        let midnight = ((now.timeIntervalSince1970 + offset) / 86_400).rounded(.down) * 86_400 - offset
        return [5, 10, 16, 19, 29].map { Date(timeIntervalSince1970: midnight + Double($0) * 3600) }.filter { $0 > now }
    }
    var body: some View {
        let hour = (Int(date.timeIntervalSince1970) + OrderLiveClock.kuwaitOffset) % 86_400 / 3600
        let sky: Color
        switch hour {
        case 5..<10: sky = Color(red: 0.86, green: 0.62, blue: 0.36)
        case 10..<16: sky = Color(red: 0.34, green: 0.62, blue: 0.40)
        case 16..<19: sky = Color(red: 0.80, green: 0.38, blue: 0.22)
        default: sky = Color(red: 0.16, green: 0.27, blue: 0.45)
        }
        return ZStack {
            OrderPalette.field
            RadialGradient(colors: [sky.opacity(0.48), .clear], center: .topLeading, startRadius: 0, endRadius: 230)
        }
    }
}
