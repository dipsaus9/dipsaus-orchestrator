import AppKit
import DipoKit
import DipoUI
import SwiftUI

/// The dipo Mac app (0030): a SwiftUI shell on the dipo CLI.
@main
struct DipoMacApp: App {
  @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var session: DipoSession
  @State private var ui = AppUI()

  init() {
    let env = ProcessInfo.processInfo.environment
    let fixtures = RunnerFactory.fixtureDirectory(environment: env) != nil
    // Fixture mode keeps its settings apart, so a demo never changes the real app's office or pins.
    let defaults = fixtures ? (UserDefaults(suiteName: "dipo.fixtures") ?? .standard) : .standard
    let pins = defaults.stringArray(forKey: "pinnedStories")
    let session = DipoSession(
      client: DipoClient(runner: RunnerFactory.make(environment: env)),
      defaults: defaults,
      pinned: pins ?? (fixtures ? ["DIPO-643", "DIPO-641", "DIPO-535"] : []))
    _session = State(initialValue: session)
    Self.startAppWork(session)
  }

  @MainActor private static var started = false

  /// The work that runs for as long as the app does, window or not: the offices, the pulse (so
  /// the menu bar count stays live; slower while the window is hidden) and the desk for the menu
  /// bar list.
  @MainActor private static func startAppWork(_ session: DipoSession) {
    guard !started else { return }
    started = true
    Task { @MainActor in
      await session.bootstrap()
      async let pulse: Void = session.pollPulse()
      async let background: Void = session.pollBackground()
      _ = await (pulse, background)
    }
  }

  var body: some Scene {
    Window("dipo", id: "main") {
      RootView(session: session, ui: ui)
        .frame(minWidth: 1100, minHeight: 700)
    }
    .windowStyle(.hiddenTitleBar)
    .defaultSize(width: 1440, height: 900)
    .commands { DipoCommands(session: session, ui: ui) }

    MenuBarExtra {
      MenuBarOpener(session: session, ui: ui)
    } label: {
      MenuBarLabel(session: session)
    }
    .menuBarExtraStyle(.window)

    Settings { SettingsView(session: session) }
  }
}

/// The menu bar panel, with a way to bring the window back.
private struct MenuBarOpener: View {
  @Environment(\.openWindow) private var openWindow
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    MenuBarContent(session: session, ui: ui) {
      openWindow(id: "main")
      NSApp.activate(ignoringOtherApps: true)
    }
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
  func applicationDidFinishLaunching(_ notification: Notification) {
    // `swift run` starts an unbundled executable; make it a regular app with a Dock icon and focus.
    NSApp.setActivationPolicy(.regular)
    NSApp.activate(ignoringOtherApps: true)
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
}
