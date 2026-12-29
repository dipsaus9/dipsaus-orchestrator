import DipoKit
import SwiftUI

// The palette (⌘K), the offices switcher, the chat inspector (⌘J) and the action sheet.

/// ⌘K: a story number jumps to its page; text finds places, stories and actions, each with its
/// command.
struct Palette: View {
  @Environment(\.theme) private var t
  @Environment(\.isSnapshot) private var isSnapshot
  let session: DipoSession
  let ui: AppUI
  @FocusState private var focused: Bool

  struct Entry: Identifiable {
    let id: String
    let group: String
    let key: String
    let title: String
    let detail: String
    let badge: String?
    let run: @MainActor () -> Void
  }

  var body: some View {
    let entries = self.entries
    ZStack(alignment: .top) {
      t.overlay.onTapGesture { ui.paletteOpen = false }
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 2) {
          if isSnapshot {
            Text(ui.paletteQuery).foregroundStyle(t.hi)
            Rectangle().fill(t.acc).frame(width: 2, height: 22)
            Spacer()
          } else {
            TextField("Jump to #535, a place or an action", text: Bindable(ui).paletteQuery)
              .textFieldStyle(.plain)
              .focused($focused)
              .onSubmit { activate(entries) }
              .onKeyPress(.downArrow) {
                ui.paletteIndex = min(ui.paletteIndex + 1, max(entries.count - 1, 0))
                return .handled
              }
              .onKeyPress(.upArrow) {
                ui.paletteIndex = max(ui.paletteIndex - 1, 0)
                return .handled
              }
          }
        }
        .font(.system(size: 20))
        .padding(.horizontal, 10).padding(.top, 8).padding(.bottom, 12)
        .overlay(alignment: .bottom) { Rectangle().fill(t.line).frame(height: 1) }
        ForEach(groups(entries), id: \.self) { group in
          Text(group).font(.system(size: 11, weight: .semibold)).foregroundStyle(t.dim)
            .padding(.horizontal, 8).padding(.top, 10).padding(.bottom, 4)
          ForEach(entries.filter { $0.group == group }) { entry in
            let index = entries.firstIndex { $0.id == entry.id } ?? 0
            Button {
              entry.run()
              ui.paletteOpen = false
            } label: {
              HStack(spacing: 10) {
                Text(entry.key).font(Fonts.mono(12.5)).frame(width: 82, alignment: .leading)
                Text(entry.title).lineLimit(1)
                Spacer(minLength: 8)
                if let badge = entry.badge {
                  KindBadge(text: badge, style: KindBadge.style(forKind: badge))
                }
                Text(entry.detail).font(Fonts.mono(11)).foregroundStyle(t.dim).lineLimit(1)
              }
              .font(.system(size: 13.5))
              .padding(.horizontal, 10).padding(.vertical, 8)
              .background(
                index == ui.paletteIndex ? t.accbg : .clear, in: RoundedRectangle(cornerRadius: 8)
              )
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
          }
        }
        if entries.isEmpty {
          Text("Nothing matches. A story number such as #535 opens its page.")
            .font(.system(size: 13)).foregroundStyle(t.dim).padding(10)
        }
      }
      .padding(10)
      .frame(width: 640)
      .background(t.card, in: RoundedRectangle(cornerRadius: 14))
      .overlay(RoundedRectangle(cornerRadius: 14).stroke(t.line))
      .shadow(color: .black.opacity(0.5), radius: 30, y: 20)
      .padding(.top, 70)
    }
    .onAppear {
      ui.paletteIndex = 0
      focused = true
    }
    .onChange(of: ui.paletteQuery) { ui.paletteIndex = 0 }
  }

  private func groups(_ entries: [Entry]) -> [String] {
    var seen: [String] = []
    for e in entries where !seen.contains(e.group) { seen.append(e.group) }
    return seen
  }

  private func activate(_ entries: [Entry]) {
    guard entries.indices.contains(ui.paletteIndex) else { return }
    entries[ui.paletteIndex].run()
    ui.paletteOpen = false
  }

  /// Every story the app has seen, with its title, from the desk, the board and pinned pages.
  private var knownStories: [(id: String, title: String, badge: String?)] {
    var list: [(String, String, String?)] = []
    var seen = Set<String>()
    func add(_ id: String?, _ title: String?, _ badge: String?) {
      guard let id, !seen.contains(id) else { return }
      seen.insert(id)
      list.append((id, title ?? "", badge))
    }
    for item in session.desk.value?.items ?? [] { add(item.story, item.headline, item.kind) }
    if let board = session.board.value {
      for r in board.inFlight { add(r.story, r.title, "running") }
      for r in board.ready { add(r.story, r.title, r.state) }
      for r in board.notReady { add(r.story, r.title, r.state) }
    }
    for id in session.pinned {
      let page = session.story(id).value
      add(id, page?.title, page?.diagnosis?.state ?? page?.lifecycle)
    }
    return list
  }

  private var entries: [Entry] {
    let query = ui.paletteQuery.trimmingCharacters(in: .whitespaces)
    let lower = query.lowercased()
    var out: [Entry] = []
    let stories = knownStories
    let digits = lower.hasPrefix("#") ? String(lower.dropFirst()) : lower
    if let id = JumpQuery.storyId(query, knownIds: stories.map(\.id)) {
      let known = stories.first { $0.id == id }
      out.append(
        Entry(
          id: "open-\(id)", group: "Stories", key: id, title: known?.title ?? "Open \(id)",
          detail: "dipo story \(id)", badge: known?.badge
        ) { session.place = .story(id) })
      out.append(
        Entry(
          id: "why-\(id)", group: "Actions", key: "", title: "Why did \(id) stop?",
          detail: "dipo why \(id)", badge: nil
        ) { session.place = .story(id) })
    }
    for s in stories {
      let number = s.id.split(separator: "-").last.map(String.init) ?? ""
      let hit =
        lower.isEmpty || s.title.lowercased().contains(lower) || s.id.lowercased().contains(lower)
        || (!digits.isEmpty && number.hasPrefix(digits))
      if hit, !out.contains(where: { $0.id == "open-\(s.id)" }) {
        out.append(
          Entry(
            id: "open-\(s.id)", group: "Stories", key: s.id, title: s.title,
            detail: "", badge: s.badge
          ) { session.place = .story(s.id) })
      }
    }
    let places: [(Place, String, String)] = [
      (.desk, "⌘1", "dipo desk"), (.board, "⌘2", "dipo board"), (.shape, "⌘3", "later"),
      (.plan, "⌘4", "dipo plan"), (.insights, "⌘5", "dipo insights"),
      (.health, "⌘6", "dipo doctor"), (.briefing, "", "dipo briefing"),
    ]
    for (place, key, cmd) in places
    where lower.isEmpty || place.title.lowercased().contains(lower) || cmd.contains(lower) {
      out.append(
        Entry(
          id: "place-\(place.title)", group: "Places", key: key, title: place.title, detail: cmd,
          badge: nil
        ) { session.place = place })
    }
    for entry in KeyContext.actions(session: session)
    where lower.isEmpty || entry.action.label.lowercased().contains(lower)
      || entry.action.commandLine.lowercased().contains(lower)
    {
      let action = entry.action
      let story = entry.story
      out.append(
        Entry(
          id: "act-\(action.id)", group: "Actions", key: action.key ?? "",
          title: action.label + (story.map { " · \($0)" } ?? ""),
          detail: action.commandLine, badge: nil
        ) {
          ActionRunner.trigger(
            action, story: story, session: session, ui: ui, forceConfirm: entry.forceConfirm)
        })
    }
    if lower.isEmpty || "health check doctor".contains(lower) {
      out.append(
        Entry(
          id: "doctor", group: "Actions", key: "", title: "Run the health check",
          detail: "dipo doctor", badge: nil
        ) { session.place = .health })
    }
    return Array(out.prefix(12))
  }
}

/// The offices, each with what waits in it; picking one switches every place.
struct OfficesPopover: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text("Offices").font(.system(size: 11, weight: .semibold)).foregroundStyle(t.dim)
        .padding(.horizontal, 8).padding(.bottom, 4)
      ForEach(session.offices.value?.offices ?? []) { office in
        Button {
          ui.officesOpen = false
          Task { await session.selectOffice(office.id) }
        } label: {
          HStack(alignment: .top, spacing: 8) {
            Text(office.id == session.officeId ? "✓" : "").frame(width: 18)
            VStack(alignment: .leading, spacing: 1) {
              Text(office.name).bold().foregroundStyle(t.hi)
              Text(line(office)).font(.system(size: 12)).foregroundStyle(t.dim)
            }
            Spacer(minLength: 0)
          }
          .font(.system(size: 13.5))
          .padding(.horizontal, 10).padding(.vertical, 8)
          .background(
            office.id == session.officeId ? t.accbg : .clear, in: RoundedRectangle(cornerRadius: 8)
          )
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
      }
      if let error = session.offices.error {
        Text(error.message).font(.system(size: 12)).foregroundStyle(t.err).padding(8)
      }
      if let all = session.offices.value?.spendTodayAll {
        Text("\(usd(all)) today across offices").font(.system(size: 12)).foregroundStyle(t.dim)
          .padding(.horizontal, 8).padding(.top, 8)
      }
      CommandBar("dipo offices --json").padding(.horizontal, 4)
    }
    .padding(8)
    .frame(width: 300)
    .background(t.card, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.line))
    .shadow(color: .black.opacity(0.5), radius: 24, y: 14)
    .padding(.leading, 96).padding(.top, 4)
  }

  private func line(_ o: Office) -> String {
    let waits: String =
      switch o.forYou {
      case nil: "? for you"
      case 0?: "✓ nothing for you"
      case let n?: "▲ \(n) for you"
      }
    let runs: String =
      switch o.running {
      case nil: "? running"
      case 0?: "nothing running"
      case let n?: "\(n) running"
      }
    return "\(waits) · \(runs)"
  }
}

/// ⌘J: the chat lives in the TUI until the CLI has a chat command.
struct ChatInspector: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        Text(chatTitle).font(.system(size: 13, weight: .semibold)).foregroundStyle(t.hi)
        Spacer()
        Button("Close") { ui.chatOpen = false }.buttonStyle(DipoButtonStyle(compact: true))
      }
      .padding(.horizontal, 14).padding(.vertical, 10)
      .overlay(alignment: .bottom) { Rectangle().fill(t.line).frame(height: 1) }
      VStack(alignment: .leading, spacing: 12) {
        KindBadge(text: "Later", style: .quiet)
        Text("The chat lives in the TUI for now")
          .font(.system(size: 17, weight: .semibold)).foregroundStyle(t.hi)
        Text(
          "The app is a shell on the CLI, and the CLI has no chat command yet. Open the chat in the TUI to ask about what you see here; it reads the same views."
        )
        .font(.system(size: 13.5)).fixedSize(horizontal: false, vertical: true)
        CommandBar(argv: ["tui"] + (session.officeId.map { ["--office", $0] } ?? []))
      }
      .padding(14)
      Spacer()
    }
    .frame(width: 340)
    .frame(maxHeight: .infinity)
    .background(t.card)
    .overlay(alignment: .leading) { Rectangle().fill(t.line).frame(width: 1) }
  }

  private var chatTitle: String {
    if case .story(let id) = session.place { return "Chat · about \(id)" }
    return "Chat"
  }
}

/// The sheet for an action that takes text (send back, a resume note), a choice (a top-up's
/// `--budget`) or asks to confirm. It shows the exact command that will run, and runs nothing
/// until the maintainer presses its button.
struct ActionSheetView: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let pending: PendingAction

  var body: some View {
    let action = pending.action
    let text = Binding(get: { ui.sheet?.text ?? "" }, set: { ui.sheet?.text = $0 })
    let chosen = ui.sheet?.choice
    let ready = Argv.action(action, text: text.wrappedValue, choice: chosen)
    let preview = ready ?? previewArgv(action, text: text.wrappedValue, choice: chosen)
    ZStack(alignment: .top) {
      t.overlay.onTapGesture { ui.sheet = nil }
      VStack(alignment: .leading, spacing: 0) {
        Text(title).font(.system(size: 15, weight: .bold)).foregroundStyle(t.hi)
        Text(explanation).font(.system(size: 13)).foregroundStyle(t.dim)
          .padding(.top, 6).padding(.bottom, 10)
          .fixedSize(horizontal: false, vertical: true)
        if !pending.confirmOnly {
          if let choice = action.choice {
            ForEach(Array(choice.options.enumerated()), id: \.offset) { _, option in
              OptionRow(
                label: option.label.isEmpty ? option.value : option.label, detail: option.detail,
                selected: chosen == option.value)
              {
                ui.sheet?.choice = option.value
              }
              .padding(.bottom, 7)
            }
          }
          if action.needsText {
            TextBox(
              placeholder: action.textRequired ? "Your note (required)" : "Your note (optional)",
              text: text, height: 74)
          }
        }
        CommandBar(argv: preview)
        HStack(spacing: 8) {
          Spacer()
          KeyButton(label: "Cancel") { ui.sheet = nil }
          KeyButton(
            label: buttonLabel, key: "⌘⏎", primary: true,
            running: session.isRunning(preview), disabled: ready == nil
          ) {
            let typed = text.wrappedValue
            ui.sheet = nil
            Task { await session.perform(action, text: typed, choice: chosen) }
          }
          .keyboardShortcut(.return, modifiers: .command)
        }
        .padding(.top, 14)
      }
      .padding(.horizontal, 20).padding(.vertical, 18)
      .frame(width: 560)
      .background(
        t.card, in: UnevenRoundedRectangle(bottomLeadingRadius: 12, bottomTrailingRadius: 12)
      )
      .overlay(
        UnevenRoundedRectangle(bottomLeadingRadius: 12, bottomTrailingRadius: 12).stroke(t.line)
      )
      .shadow(color: .black.opacity(0.6), radius: 25, y: 24)
    }
  }

  /// The command with a placeholder for what is still missing.
  private func previewArgv(_ action: DipoAction, text: String, choice: String?) -> [String] {
    var argv = action.argv
    if let flag = action.choice?.flag { argv += [flag, choice ?? "…"] }
    if action.needsText {
      let typed = text.trimmingCharacters(in: .whitespacesAndNewlines)
      let shown = typed.isEmpty ? "…" : typed
      if let flag = action.text?.flag { argv += [flag, shown] } else { argv.append(shown) }
    }
    return argv
  }

  /// A fix from an older binary has only its line as label; the button then just says Run.
  private var labelIsNote: Bool { pending.action.note != nil && pending.action.label == pending.action.note }

  private var buttonLabel: String {
    labelIsNote ? "Run" : pending.action.label.replacingOccurrences(of: "…", with: "")
  }

  private var title: String {
    let label = labelIsNote ? "Run this fix" : pending.action.label.replacingOccurrences(of: "…", with: "")
    return [label, pending.story].compactMap { $0 }.joined(separator: " · ")
  }

  private var explanation: String {
    if let consequence = pending.action.consequence { return consequence }
    if let note = pending.action.note { return note }
    if pending.confirmOnly { return "This runs the command below. Go ahead?" }
    if pending.action.choice != nil {
      return "Choose one; the command below shows what runs."
    }
    return "Your text goes with the command below, as your words."
  }
}
