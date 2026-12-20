// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "JarvisDocuments",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "JarvisDocuments", targets: ["DocumentsPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "9.0.0")
    ],
    targets: [
        .target(
            name: "DocumentsPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/DocumentsPlugin")
    ]
)
