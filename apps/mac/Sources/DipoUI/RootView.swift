import AppKit
import DipoKit
import SwiftUI

/// The one window: toolbar, sidebar, the place on screen, the chat inspector and the overlays.
public struct RootView: View {
  let session: DipoSession
  let ui: AppUI
  /// Draws the window's traffic lights itself; the snapshot tool has no window around it.
  var drawsTrafficLights: Bool

  public init(session: DipoSession, ui: AppUI, drawsTrafficLights: Bool = false) {
    self.session = session
    self.ui = ui
    self.drawsTrafficLights = drawsTrafficLights
  }

  public var body: some View {
    Themed(content: Shell(session: session, ui: ui, drawsTrafficLights: drawsTrafficLights))
  }
}

private struct Shell: View {
  @Environment(\.theme) private var t
  @Environment(\.isSnapshot) private var isSnapshot
  let session: DipoSession
  let ui: AppUI
  let drawsTrafficLights: Bool
  @FocusState private var keysFocused: Bool

  var body: some View {
    VStack(spacing: 0) {
      TopBar(session: session, ui: ui, drawsTrafficLights: drawsTrafficLights)
      Rectangle().fill(t.line).frame(height: 1)
      HStack(spacing: 0) {
        Sidebar(session: session)
          .opacity(session.daemonDown || session.updating ? 0.45 : 1)
        Rectangle().fill(t.line).frame(width: 1)
        MainArea(session: session, ui: ui)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
        if ui.chatOpen {
          ChatInspector(session: session, ui: ui)
        }
      }
      .overlay(alignment: .topLeading) {
        if ui.officesOpen { OfficesPopover(session: session, ui: ui) }
      }
      .overlay {
        if ui.paletteOpen { Palette(session: session, ui: ui) }
      }
      .overlay {
        if let pending = ui.sheet { ActionSheetView(session: session, ui: ui, pending: pending) }
      }
      .overlay(alignment: .bottom) { Toast(session: session) }
    }
    .background(t.bg)
    .environment(ui)
    .focusable()
    .focusEffectDisabled()
    .focused($keysFocused)
    .onKeyPress(phases: .down) { press in handle(press) }
    .background { if !isSnapshot { WindowVisibility(session: session) } }
    .task {
      if !isSnapshot { keysFocused = true }
    }
    .task(
      id: PollKey(
        place: session.place, office: session.officeId, down: session.daemonDown,
        visible: session.windowVisible)
    ) {
      // The place polls only while the window is visible; the pulse polls for the whole app.
      guard !isSnapshot, session.windowVisible else { return }
      await session.pollPlace()
    }
  }

  private func handle(_ press: KeyPress) -> KeyPress.Result {
    if press.key == .escape { return ui.closeOverlays() ? .handled : .ignored }
    if ui.overlayOpen || ui.textFocused { return .ignored }
    if press.modifiers.contains(.command) { return .ignored }
    if session.place == .desk {
      let items = session.desk.value?.focused ?? []
      if press.key == .downArrow {
        session.deskFocus.move(1, in: items)
        return .handled
      }
      if press.key == .upArrow {
        session.deskFocus.move(-1, in: items)
        return .handled
      }
    }
    let typed = press.characters
    if typed == "#" {
      ui.paletteQuery = "#"
      ui.paletteOpen = true
      return .handled
    }
    let keyed = KeyContext.actions(session: session).map { ($0.action, $0) }
    guard
      let (action, entry) = ActionKeys.match(
        typed, in: keyed, textFocused: ui.textFocused, overlayOpen: ui.overlayOpen)
    else { return .ignored }
    ActionRunner.trigger(
      action, story: entry.story, session: session, ui: ui, forceConfirm: entry.forceConfirm)
    return .handled
  }
}

private struct PollKey: Hashable {
  var place: Place
  var office: String?
  var down: Bool
  var visible: Bool
}

/// Tells the session whether the window is on screen: not closed, minimised, hidden or covered.
private struct WindowVisibility: NSViewRepresentable {
  let session: DipoSession

  func makeNSView(context: Context) -> NSView {
    let view = Probe()
    view.onChange = { visible in
      Task { @MainActor in
        if session.windowVisible != visible { session.windowVisible = visible }
      }
    }
    return view
  }

  func updateNSView(_ nsView: NSView, context: Context) {}

  final class Probe: NSView {
    var onChange: ((Bool) -> Void)?
    private var observers: [NSObjectProtocol] = []

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      for o in observers { NotificationCenter.default.removeObserver(o) }
      observers = []
      guard let window else {
        onChange?(false)
        return
      }
      let names: [Notification.Name] = [
        NSWindow.didChangeOcclusionStateNotification, NSWindow.didMiniaturizeNotification,
        NSWindow.didDeminiaturizeNotification, NSWindow.willCloseNotification,
      ]
      for name in names {
        observers.append(
          NotificationCenter.default.addObserver(forName: name, object: window, queue: .main) {
            [weak self] note in
            let closing = note.name == NSWindow.willCloseNotification
            self?.report(closing: closing)
          })
      }
      report(closing: false)
    }

    private func report(closing: Bool) {
      guard let window, !closing else {
        onChange?(false)
        return
      }
      onChange?(window.occlusionState.contains(.visible) && !window.isMiniaturized)
    }
  }
}

/// An action the keys reach on the place on screen, with its story and whether the app always
/// confirms it.
struct KeyedAction {
  var action: DipoAction
  var story: String?
  var forceConfirm = false
}

/// The actions the keys reach on the place on screen, first match wins.
@MainActor
enum KeyContext {
  static func actions(session: DipoSession) -> [KeyedAction] {
    switch session.place {
    case .desk:
      let items = session.desk.value?.focused ?? []
      guard let ask = session.deskFocus.current(in: items) else { return [] }
      return ask.actions.map { KeyedAction(action: $0, story: ask.story) }
    case .board:
      guard let board = session.board.value else { return [] }
      return (board.ready + board.notReady).flatMap { row in
        row.actions.map { KeyedAction(action: $0, story: row.story) }
      }
    case .story(let id):
      guard let page = session.story(id).value else { return [] }
      let diag = page.diagnosis?.actions ?? []
      // All of the page's actions, the steer (M) included: it opens the sheet for its text.
      return (diag + page.actions).map { KeyedAction(action: $0, story: id) }
    case .health:
      // A doctor fix keeps the key the JSON gives (none is made up here) and is always confirmed.
      return (session.doctor.value?.parts ?? []).compactMap { part in
        part.fix.map { KeyedAction(action: $0, story: nil, forceConfirm: true) }
      }
    default:
      return []
    }
  }
}

// MARK: Toolbar

private struct TopBar: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let drawsTrafficLights: Bool

  var body: some View {
    HStack(spacing: 12) {
      if drawsTrafficLights {
        HStack(spacing: 7) {
          Circle().fill(Color(hex: 0xff5f57)).frame(width: 12, height: 12)
          Circle().fill(Color(hex: 0xfebc2e)).frame(width: 12, height: 12)
          Circle().fill(Color(hex: 0x28c840)).frame(width: 12, height: 12)
        }
        .padding(.trailing, 6)
      } else {
        Color.clear.frame(width: 64, height: 1)
      }
      Button {
        ui.officesOpen.toggle()
      } label: {
        HStack(spacing: 4) {
          Text(session.currentOffice?.name ?? session.pulse.value?.office ?? "no office")
          Text("⌄").foregroundStyle(t.dim)
        }
        .font(.system(size: 13))
        .padding(.horizontal, 9).padding(.vertical, 2)
        .background(t.card, in: RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(t.line))
      }
      .buttonStyle(.plain)
      .help("dipo offices")

      PulseLine(session: session)

      Spacer(minLength: 12)

      Button {
        ui.paletteQuery = ""
        ui.paletteOpen = true
      } label: {
        HStack(spacing: 6) {
          Text("⌕ Jump to #535 or an action").foregroundStyle(t.dim)
          KeyCap(key: "⌘K")
        }
        .font(.system(size: 13))
        .padding(.horizontal, 10).padding(.vertical, 3)
        .frame(minWidth: 170)
        .background(t.card, in: RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(t.line))
      }
      .buttonStyle(.plain)

      Button {
        ui.chatOpen.toggle()
      } label: {
        HStack(spacing: 8) {
          Text("Chat")
          KeyCap(key: "⌘J")
        }
      }
      .buttonStyle(DipoButtonStyle(compact: true))
    }
    .padding(.horizontal, 12)
    .frame(height: 42)
    .background(t.toolbar)
  }
}

/// The pulse: what waits on you, what runs, held or paused starts, spend today.
struct PulseLine: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    HStack(spacing: 11) {
      if let error = session.pulse.error, session.pulse.value == nil, !error.isDaemonStopped {
        Text("✗ \(error == .binaryNotFound ? "dipo not found" : "pulse failed")")
          .bold().foregroundStyle(t.err)
      } else if session.daemonDown {
        Text("✗ daemon stopped").bold().foregroundStyle(t.err)
      } else if session.updating {
        Text("◌ updating").bold().foregroundStyle(t.acc)
        if let running = session.pulse.value?.running {
          Text(running == 0 ? "nothing running" : "\(running) running")
        }
      } else if let p = session.pulse.value {
        if let n = p.forYou {
          if n == 0 {
            Text("✓ nothing for you").bold().foregroundStyle(t.ok)
          } else {
            Text("▲ \(n) for you").bold().foregroundStyle(t.acc)
          }
        }
        if let running = p.running {
          Text(running == 0 ? "nothing running" : "\(running) running")
        }
        if let held = p.held, let count = held.count {
          Text("‖ \(count) held").help(held.reason ?? "")
        }
        if p.paused != nil {
          Text("‖ starts paused").foregroundStyle(t.acc).help(p.paused?.reason ?? "")
        }
        if let spend = p.spendToday { Text("\(usd(spend)) today") }
      }
    }
    .font(.system(size: 13))
    .foregroundStyle(t.dim)
    .lineLimit(1)
  }
}

// MARK: Sidebar

private struct Sidebar: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      header(session.currentOffice?.name ?? session.pulse.value?.office ?? "dipo")
      item(.desk, glyph: "▲", badge: deskBadge, accent: (session.pulse.value?.forYou ?? 0) > 0)
      item(.board, glyph: "▦", badge: boardBadge)
      item(.shape, glyph: "◇", badge: "later")
      item(.plan, glyph: "◔")
      item(.insights, glyph: "▤")
      item(.health, glyph: "♡", badge: healthBadge)
      if !session.pinned.isEmpty {
        header("Pinned")
        ForEach(session.pinned, id: \.self) { id in
          item(.story(id), glyph: "#", label: pinLabel(id))
        }
      }
      header("Moments")
      item(.briefing, glyph: "☾")
      Spacer()
    }
    .padding(.horizontal, 8).padding(.vertical, 10)
    .frame(width: 196)
    .frame(maxHeight: .infinity, alignment: .top)
    .background(t.sidebar)
  }

  private var deskBadge: String? { session.pulse.value?.forYou.map(String.init) }
  private var boardBadge: String? {
    session.pulse.value?.running.map { $0 == 0 ? nil : "\($0)" } ?? nil
  }
  private var healthBadge: String? {
    guard let doctor = session.doctor.value else { return nil }
    let worst = doctor.parts.first { $0.state == doctor.worst }
    return worst?.word ?? doctor.worst
  }

  private func pinLabel(_ id: String) -> String {
    let short = "#" + (id.split(separator: "-").last.map(String.init) ?? id)
    guard let page = session.story(id).value else { return short }
    if let state = page.diagnosis?.state { return "\(short) \(state)" }
    if let now = page.timeline.first(where: { $0.state == "now" }) { return "\(short) \(now.step)" }
    return "\(short) \(page.lifecycle?.lowercased() ?? "")"
  }

  private func header(_ text: String) -> some View {
    Text(text).font(.system(size: 11, weight: .semibold)).foregroundStyle(t.dim)
      .padding(.horizontal, 8).padding(.top, 12).padding(.bottom, 4)
  }

  private func item(
    _ place: Place, glyph: String, label: String? = nil, badge: String? = nil, accent: Bool = false
  ) -> some View {
    let on = session.place == place
    return Button {
      session.place = place
    } label: {
      HStack(spacing: 8) {
        Text(glyph).foregroundStyle(t.acc).frame(width: 16)
        Text(label ?? place.title).lineLimit(1)
          .fontWeight(on ? .semibold : .regular)
          .foregroundStyle(on ? t.hi : t.fg)
        Spacer(minLength: 0)
        if let badge {
          Text(badge)
            .font(.system(size: 11))
            .foregroundStyle(accent ? Color.white : t.dim)
            .padding(.horizontal, 7)
            .background(accent ? t.acc : t.hi.opacity(0.08), in: Capsule())
        }
      }
      .font(.system(size: 13))
      .padding(.horizontal, 8)
      .frame(minHeight: 29)
      .background(on ? t.hi.opacity(0.09) : .clear, in: RoundedRectangle(cornerRadius: 6))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }
}

// MARK: Main area

private struct MainArea: View {
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    Group {
      if session.pulse.error == .binaryNotFound || session.offices.error == .binaryNotFound {
        NotFoundView(session: session)
      } else if session.noOffice, session.place != .health {
        NoOfficeView(session: session)
      } else if session.daemonDown {
        DaemonDownView(session: session, ui: ui)
      } else if session.updating {
        UpdatingView(session: session)
      } else {
        switch session.place {
        case .desk: DeskView(session: session, ui: ui)
        case .board: BoardView(session: session, ui: ui)
        case .story(let id): StoryView(session: session, ui: ui, id: id)
        case .briefing: BriefingView(session: session)
        case .health: HealthView(session: session, ui: ui)
        case .plan: PlanView(session: session)
        case .insights: InsightsView(session: session)
        case .shape: ShapeView()
        }
      }
    }
  }
}

/// Every place: a scrolling column with the design's padding.
struct PlacePage<Content: View>: View {
  var maxWidth: CGFloat? = nil
  @ViewBuilder let content: Content
  var body: some View {
    PlaceScroll {
      VStack(alignment: .leading, spacing: 0) { content }
        .frame(maxWidth: maxWidth ?? .infinity, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: .center)
        .padding(.horizontal, 30).padding(.top, 20).padding(.bottom, 40)
    }
  }
}

/// The last action's own message; a failed command's message stays until dismissed.
private struct Toast: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    Group {
      if let failure = session.lastFailure {
        bubble(kind: "Failed", style: .err, text: failure.error.message, argv: failure.argv)
      } else if let outcome = session.lastOutcome {
        bubble(kind: "Done", style: .ok, text: outcome.message, argv: outcome.argv)
          .task(id: session.actionCount) {
            try? await Task.sleep(for: .seconds(6))
            if session.lastFailure == nil { session.dismissMessage() }
          }
      }
    }
    .padding(.bottom, 18)
  }

  private func bubble(kind: String, style: BadgeStyle, text: String, argv: [String]) -> some View
  {
    HStack(alignment: .top, spacing: 10) {
      KindBadge(text: kind, style: style)
      VStack(alignment: .leading, spacing: 4) {
        Text(text).font(.system(size: 13.5)).lineLimit(6).textSelection(.enabled)
        Text("$ " + ShellLine.render(argv)).font(Fonts.mono(11.5)).foregroundStyle(t.dim)
          .lineLimit(1).truncationMode(.middle)
      }
      Button("Close") { session.dismissMessage() }.buttonStyle(DipoButtonStyle(compact: true))
    }
    .padding(12)
    .frame(maxWidth: 620)
    .background(style == .err ? t.errbg : t.card, in: RoundedRectangle(cornerRadius: 12))
    .overlay(
      RoundedRectangle(cornerRadius: 12).stroke(style == .err ? t.err.opacity(0.5) : t.line)
    )
    .shadow(color: .black.opacity(0.3), radius: 18, y: 10)
  }
}
