import AppKit
import DipoKit
import DipoUI
import SwiftUI

/// Renders each place and state of the app from the fixtures to PNG at 1440×900 (2x), so the
/// result can be laid beside docs/design/dipo-v3/frames/.
///
///   swift run DipoSnapshots <output dir> [fixtures dir] [scene name…]
@main
struct Snapshots {
  struct Scene {
    var name: String
    var state: String? = nil
    var office: String? = nil
    var place: Place
    var light = false
    var menuBar = false
    var setup: @MainActor (DipoSession, AppUI) async -> Void = { _, _ in }
  }

  static let scenes: [Scene] = [
    Scene(name: "01-desk", place: .desk),
    Scene(name: "02-board", place: .board),
    Scene(name: "03-story-643", place: .story("DIPO-643")),
    Scene(name: "04-story-641", place: .story("DIPO-641")),
    Scene(name: "05-story-535", place: .story("DIPO-535")),
    Scene(name: "06-briefing", place: .briefing),
    Scene(name: "07-health", place: .health),
    Scene(name: "08-shape", place: .shape),
    Scene(name: "09-plan", place: .plan),
    Scene(name: "10-insights", place: .insights),
    Scene(name: "11-menubar", place: .desk, menuBar: true),
    Scene(name: "12-desk-clear", state: "clear", place: .desk),
    Scene(name: "13-desk-own", place: .desk) { session, ui in
      let items = session.desk.value?.focused ?? []
      session.deskFocus.focus(1, in: items)
      if let ask = session.deskFocus.current(in: items) {
        ui.answerChoice[ask.id] = -1
        ui.answerText[ask.id] =
          "Per run on the Board, split by role on the story page. Keep the totals equal."
      }
    },
    Scene(name: "14-desk-sendback", place: .desk) { session, ui in
      let ask = session.desk.value?.focused.first
      if let action = ask?.actions.first(where: { $0.key == "B" }) {
        ui.sheet = PendingAction(
          action: action, story: ask?.story,
          text: "Q6 needs a fourth option: no files handed in at all, for a thread without sources.",
          confirmOnly: false)
      }
    },
    Scene(name: "15-desk-later-open", place: .desk) { _, ui in ui.laterOpen = true },
    Scene(name: "17-desk-light", place: .desk, light: true),
    Scene(name: "18-board-quiet", state: "board-quiet", place: .board),
    Scene(name: "19-board-paused", state: "board-paused", place: .board),
    Scene(name: "20-story-done", state: "story-done", place: .story("DIPO-641")),
    Scene(name: "21-story-budget", place: .story("DIPO-655")) { session, ui in
      if let action = session.story("DIPO-655").value?.actions.first {
        ui.sheet = PendingAction(
          action: action, story: "DIPO-655", text: "Keep going; criteria 1 and 2 are met.",
          choice: "+50%", confirmOnly: false)
      }
    },
    Scene(name: "23-chat", place: .story("DIPO-643")) { _, ui in ui.chatOpen = true },
    Scene(name: "24-palette", place: .board) { _, ui in
      ui.paletteQuery = "#535"
      ui.paletteOpen = true
    },
    Scene(name: "25-offices", place: .desk) { _, ui in ui.officesOpen = true },
    Scene(name: "26-daemon-down", state: "daemon-stopped", place: .desk),
    Scene(name: "27-updating", state: "updating", place: .desk),
    Scene(name: "28-first-run", office: "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C2P", place: .desk),
    Scene(name: "30-health-problem", state: "health-problem", place: .health),
    Scene(name: "32-action-failed", place: .board) { session, _ in
      if let action = session.board.value?.notReady.last?.actions.first {
        await session.perform(action)
      }
    },
    Scene(name: "34-health-fix-confirm", place: .health) { session, ui in
      if let fix = session.doctor.value?.part("daemon")?.fix {
        ui.sheet = PendingAction(action: fix, story: nil, confirmOnly: true)
      }
    },
    Scene(name: "35-no-office", state: "no-office", place: .desk),
    Scene(name: "33-story-535-log", place: .story("DIPO-535")) { session, ui in
      ui.showLogs.insert("DIPO-535")
      await session.logs("DIPO-535").refresh()
    },
  ]

  @MainActor
  static func main() async {
    let args = Array(CommandLine.arguments.dropFirst())
    guard let out = args.first else {
      print("usage: DipoSnapshots <output dir> [fixtures dir] [scene…]")
      exit(2)
    }
    let fixtures = URL(fileURLWithPath: args.count > 1 ? args[1] : "Fixtures").standardizedFileURL
    let only = Set(args.dropFirst(2))
    let outDir = URL(fileURLWithPath: out)
    try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
    _ = NSApplication.shared

    var failed = false
    for scene in scenes where only.isEmpty || only.contains(scene.name) {
      let runner = FixtureCLIRunner(directory: fixtures, state: scene.state)
      let defaults = UserDefaults(suiteName: "dipo.snapshots.\(scene.name)")!
      defaults.removePersistentDomain(forName: "dipo.snapshots.\(scene.name)")
      let session = DipoSession(
        client: DipoClient(runner: runner), defaults: defaults,
        pinned: ["DIPO-643", "DIPO-641", "DIPO-535"])
      let ui = AppUI()
      await session.bootstrap()
      if let office = scene.office { await session.selectOffice(office) }
      session.place = scene.place
      await session.refreshPlace(force: true)
      if scene.place != .desk { await session.desk.refresh() }
      await scene.setup(session, ui)

      let size = scene.menuBar ? CGSize(width: 340, height: 300) : CGSize(width: 1440, height: 900)
      let content: AnyView =
        scene.menuBar
        ? AnyView(MenuBarContent(session: session, ui: ui) {})
        : AnyView(RootView(session: session, ui: ui, drawsTrafficLights: true))
      let view =
        content
        .frame(width: size.width, height: scene.menuBar ? nil : size.height)
        .fixedSize(horizontal: false, vertical: scene.menuBar)
        .environment(\.isSnapshot, true)
        .environment(\.colorScheme, scene.light ? .light : .dark)
      let renderer = ImageRenderer(content: view)
      renderer.scale = 2
      guard let image = renderer.nsImage, let tiff = image.tiffRepresentation,
        let rep = NSBitmapImageRep(data: tiff),
        let png = rep.representation(using: .png, properties: [:])
      else {
        print("✗ \(scene.name): could not render")
        failed = true
        continue
      }
      let file = outDir.appendingPathComponent(scene.name + ".png")
      do {
        try png.write(to: file)
        print("✓ \(file.path)")
      } catch {
        print("✗ \(scene.name): \(error.localizedDescription)")
        failed = true
      }
    }
    exit(failed ? 1 : 0)
  }
}
