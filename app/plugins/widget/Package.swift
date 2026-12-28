// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "JarvisWidget",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "JarvisWidget", targets: ["WidgetPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "9.0.0")
    ],
    targets: [
        .target(
            name: "WidgetPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/WidgetPlugin")
    ]
)
