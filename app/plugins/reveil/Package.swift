// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "JarvisReveil",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "JarvisReveil", targets: ["ReveilPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "9.0.0")
    ],
    targets: [
        .target(
            name: "ReveilPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/ReveilPlugin")
    ]
)
