// swift-tools-version:5.9
// Unit tests for the native screens' logic (cookies/session, JSON decoding, cache, models, money, phone, delivery rules, loyalty, orders).
// The sources are symlinks to the app's own files, so the tests run the code that ships.
// Run: cd apple/NativeTests && swift test
import PackageDescription

let package = Package(
    name: "NativeCore",
    platforms: [.macOS(.v13), .iOS(.v16)],
    targets: [
        .target(name: "NativeKit", path: "Sources/NativeKit"),
        .target(name: "OrderLogic", path: "Sources/OrderLogic"),
        .testTarget(name: "NativeCoreTests", dependencies: ["NativeKit", "OrderLogic"], path: "Tests/NativeCoreTests"),
    ]
)
