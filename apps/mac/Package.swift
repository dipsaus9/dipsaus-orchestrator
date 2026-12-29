// swift-tools-version:6.0
// The dipo Mac app (0030): a SwiftUI shell on the dipo CLI. Built with Swift Package Manager only,
// so it builds with the Command Line Tools and without Xcode.
import PackageDescription

let package = Package(
  name: "DipoMac",
  platforms: [.macOS(.v15)],
  products: [
    .executable(name: "DipoApp", targets: ["DipoApp"]),
    .executable(name: "DipoSnapshots", targets: ["DipoSnapshots"]),
    .library(name: "DipoKit", targets: ["DipoKit"]),
  ],
  targets: [
    // Models of the CLI's JSON, the runner that calls `dipo`, and the polling stores.
    .target(name: "DipoKit"),
    // The SwiftUI views, shared by the app and the snapshot tool.
    .target(name: "DipoUI", dependencies: ["DipoKit"]),
    .executableTarget(name: "DipoApp", dependencies: ["DipoKit", "DipoUI"]),
    .executableTarget(name: "DipoSnapshots", dependencies: ["DipoKit", "DipoUI"]),
    // Run through scripts/test.sh, which adds the flags swift-testing needs without Xcode.
    .testTarget(name: "DipoKitTests", dependencies: ["DipoKit"]),
  ],
  swiftLanguageModes: [.v6]
)
