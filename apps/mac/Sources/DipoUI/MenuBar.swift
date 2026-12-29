import AppKit
import DipoKit
import SwiftUI

/// The menu bar item: the count from the pulse.
public struct MenuBarLabel: View {
  let session: DipoSession
  public init(session: DipoSession) { self.session = session }

  public var body: some View {
    if session.daemonDown {
      Text("✗ dipo")
    } else if let n = session.pulse.value?.forYou {
      Text(n > 0 ? "▲ \(n)" : "✓ dipo")
    } else {
      Text("dipo")
    }
  }
}

/// The menu bar window: the office's calm line and the asks, each opening its card.
public struct MenuBarContent: View {
  let session: DipoSession
  let ui: AppUI
  let open: () -> Void

  public init(session: DipoSession, ui: AppUI, open: @escaping () -> Void) {
    self.session = session
    self.ui = ui
    self.open = open
  }

  public var body: some View {
    Themed(content: Panel(session: session, ui: ui, open: open))
  }

  private struct Panel: View {
    @Environment(\.theme) private var t
    let session: DipoSession
    let ui: AppUI
    let open: () -> Void

    var body: some View {
      VStack(alignment: .leading, spacing: 4) {
        Text("dipo · \(session.currentOffice?.name ?? session.pulse.value?.office ?? "")")
          .bold().foregroundStyle(t.hi)
        if session.daemonDown {
          Text("The daemon is stopped.").font(.system(size: 12)).foregroundStyle(t.err)
        } else if let calm = session.pulse.value?.calm {
          Text(calm).font(.system(size: 12)).foregroundStyle(t.dim)
        }
        let items = session.desk.value?.focused ?? []
        if items.isEmpty, !session.daemonDown {
          Text("Nothing needs you.").font(.system(size: 13)).padding(.vertical, 6)
        }
        ForEach(items) { ask in
          Button {
            session.deskFocus.focus(id: ask.id, in: items)
            session.place = .desk
            open()
          } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
              KindBadge(text: ask.kind, style: KindBadge.style(forKind: ask.kind))
              Text([ask.story, ask.headline].compactMap { $0 }.joined(separator: " "))
                .lineLimit(2)
              Spacer(minLength: 0)
            }
            .padding(.horizontal, 6).padding(.vertical, 7)
            .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
        }
        HStack {
          KeyButton(label: "Open dipo", primary: true) { open() }
          Spacer()
          Button("Quit") { NSApp.terminate(nil) }.buttonStyle(DipoButtonStyle(compact: true))
        }
        .padding(.top, 6)
      }
      .font(.system(size: 13))
      .padding(12)
      .frame(width: 340)
      .background(t.card)
      .task { await session.desk.refresh() }
    }
  }
}

/// The app's settings: where the dipo binary is.
public struct SettingsView: View {
  @AppStorage("dipoPath") private var dipoPath = ""
  let session: DipoSession

  public init(session: DipoSession) { self.session = session }

  public var body: some View {
    Form {
      Section {
        TextField("Path to dipo", text: $dipoPath, prompt: Text("found on your login shell's PATH"))
        Text(
          "Leave empty to use dipo from your login shell's PATH, else ~/.local/bin/dipo. The app runs it for every read and action."
        )
        .font(.caption).foregroundStyle(.secondary)
        Button("Use this path") {
          Task {
            if let runner = session.client.runner as? ProcessCLIRunner {
              await runner.resolver.reset()
            }
            await session.bootstrap()
            await session.refreshPlace(force: true)
          }
        }
      }
      Section {
        Text(
          "Away rules, night quiet and alerts are later: they have no dipo command yet. The daemon's own banner stays the one notifier."
        )
        .font(.caption).foregroundStyle(.secondary)
      }
    }
    .formStyle(.grouped)
    .frame(width: 480)
    .padding()
  }
}

/// The menu commands: ⌘1 to ⌘6 move between places, ⌘K jumps, ⌘J opens the chat.
public struct DipoCommands: Commands {
  let session: DipoSession
  let ui: AppUI

  public init(session: DipoSession, ui: AppUI) {
    self.session = session
    self.ui = ui
  }

  public var body: some Commands {
    CommandMenu("Go") {
      ForEach(Array(Place.numbered.enumerated()), id: \.offset) { i, place in
        Button(place.title) { session.place = place }
          .keyboardShortcut(KeyEquivalent(Character("\(i + 1)")), modifiers: .command)
      }
      Button("Briefing") { session.place = .briefing }
      Divider()
      Button("Jump…") {
        ui.paletteQuery = ""
        ui.paletteOpen = true
      }
      .keyboardShortcut("k", modifiers: .command)
      Button("Chat") { ui.chatOpen.toggle() }.keyboardShortcut("j", modifiers: .command)
      Button("Offices…") { ui.officesOpen.toggle() }.keyboardShortcut("0", modifiers: .command)
      Divider()
      Button("Read Again") { Task { await session.refreshPlace(force: true) } }
        .keyboardShortcut("r", modifiers: .command)
    }
  }
}
