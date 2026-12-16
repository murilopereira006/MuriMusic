// swift-tools-version:5.9
import PackageDescription

// Foundation-only core of the iOS audio engine (queue + state machine). It has no AVFoundation or UIKit
// dependency on purpose, so its XCTest suite also runs on Linux (see docker/ios/README.md). The same source
// file is compiled into the App target (App.xcodeproj references it), so there is a single copy.
let package = Package(
    name: "MuriAudioCore",
    products: [.library(name: "MuriAudioCore", targets: ["MuriAudioCore"])],
    targets: [
        .target(name: "MuriAudioCore"),
        .testTarget(name: "MuriAudioCoreTests", dependencies: ["MuriAudioCore"]),
    ]
)
