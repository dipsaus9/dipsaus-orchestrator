import DipoKit
import SwiftUI

/// The focused Desk: one ask large, the rest dimmed below it, the later lane folded to one line.
struct DeskView: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    PlacePage(maxWidth: 700) {
      if let desk = session.desk.value {
        content(desk)
      } else if let error = session.desk.error {
        ReadFailure(error: error, argv: Argv.read(["desk"], office: session.officeId))
      } else {
        Loading(argv: Argv.read(["desk"], office: session.officeId))
      }
    }
  }

  @ViewBuilder
  private func content(_ desk: Desk) -> some View {
    let items = desk.focused
    if let calm = session.pulse.value?.calm { CalmPill(text: calm) }
    if let ask = session.deskFocus.current(in: items) ?? items.first {
      let index = items.firstIndex(of: ask) ?? 0
      Text("\(index + 1) of \(items.count) for you · \(ask.laneText ?? ask.lane?.rawValue ?? "")")
        .font(.system(size: 12.5)).foregroundStyle(t.dim)
        .padding(.top, 22).padding(.bottom, 8)
      AskHero(session: session, ui: ui, ask: ask)
      laterList(items: items, current: ask, folded: desk.folded)
    } else {
      NothingNeedsYou(session: session, folded: desk.folded)
    }
    if let error = session.desk.error {
      ReadFailure(error: error, argv: Argv.read(["desk"], office: session.officeId))
        .padding(.top, 14)
    }
  }

  @ViewBuilder
  private func laterList(items: [DeskItem], current: DeskItem, folded: [DeskItem]) -> some View {
    let rest = items.enumerated().filter { $0.element != current }
    VStack(alignment: .leading, spacing: 0) {
      if !rest.isEmpty || !folded.isEmpty {
        Text("Then").font(.system(size: 12)).foregroundStyle(t.dim).padding(.bottom, 4)
      }
      ForEach(rest, id: \.element.id) { pair in
        AskLine(ask: pair.element) { session.deskFocus.focus(pair.offset, in: items) }
      }
      if !folded.isEmpty {
        Button {
          ui.laterOpen.toggle()
        } label: {
          HStack {
            Text(foldedSummary(folded))
            Spacer()
            Text(ui.laterOpen ? "hide" : "show").font(.system(size: 12))
          }
          .font(.system(size: 13.5)).foregroundStyle(t.dim)
          .padding(.horizontal, 10).padding(.vertical, 9)
          .overlay(alignment: .top) { Rectangle().fill(t.line).frame(height: 1) }
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        if ui.laterOpen {
          ForEach(folded) { ask in
            LaterCard(session: session, ui: ui, ask: ask)
          }
        }
      }
    }
    .padding(.top, 26)
    .opacity(ui.laterOpen ? 0.9 : 0.42)
  }

  private func foldedSummary(_ folded: [DeskItem]) -> String {
    var order: [String] = []
    var counts: [String: Int] = [:]
    for item in folded {
      if counts[item.kind] == nil { order.append(item.kind) }
      counts[item.kind, default: 0] += 1
    }
    let kinds = order.map { "\($0.lowercased()) \(counts[$0] ?? 0)" }.joined(separator: " · ")
    return "\(folded.count) when you have a moment · \(kinds)"
  }
}

/// One dimmed line below the focused ask.
private struct AskLine: View {
  @Environment(\.theme) private var t
  let ask: DeskItem
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(alignment: .firstTextBaseline, spacing: 10) {
        KindBadge(text: ask.kind, style: KindBadge.style(forKind: ask.kind))
        if let story = ask.story { Text(story).font(Fonts.mono(12.5)) }
        Text(ask.headline).lineLimit(1)
        Spacer(minLength: 8)
        Text(ask.laneText ?? "").font(.system(size: 12)).foregroundStyle(t.dim)
      }
      .font(.system(size: 13.5))
      .padding(.horizontal, 10).padding(.vertical, 9)
      .overlay(alignment: .top) { Rectangle().fill(t.line).frame(height: 1) }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }
}

/// The ask in focus: what it is, why, its options, its buttons, and "More" with the proof and
/// the commands.
struct AskHero: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let ask: DeskItem

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: 10) {
        KindBadge(text: ask.kind, style: KindBadge.style(forKind: ask.kind))
        if let story = ask.story {
          Button(story) { session.place = .story(story) }
            .buttonStyle(.plain).font(Fonts.mono(12.5)).underline()
        }
        Spacer()
        if let since = ask.sinceMs {
          Text("since \(clock(since))").font(.system(size: 12)).foregroundStyle(t.dim)
        }
      }
      Text(ask.headline)
        .font(.system(size: 23, weight: .semibold)).foregroundStyle(t.hi)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, 12).padding(.bottom, 6)
      if let why = ask.why {
        Text(why).font(.system(size: 14.5)).fixedSize(horizontal: false, vertical: true)
      }
      if let textAction = ask.textAction, !ask.options.isEmpty || ask.kind == "QUESTION" {
        AnswerBlock(session: session, ui: ui, ask: ask, action: textAction)
      } else {
        buttons
      }
      if let rec = ask.recommended, let rule = rec.rule {
        Text("Recommended by rule\(rec.key.map { " (\($0))" } ?? ""): \(rule)")
          .font(.system(size: 12.5)).foregroundStyle(t.dim).padding(.top, 10)
      }
      more
    }
    .padding(.horizontal, 24).padding(.vertical, 22)
    .background(t.card, in: RoundedRectangle(cornerRadius: 16))
    .overlay(RoundedRectangle(cornerRadius: 16).stroke(t.line))
    .shadow(color: .black.opacity(t.isDark ? 0.35 : 0.12), radius: 18, y: 16)
  }

  private var buttons: some View {
    FlowRow {
      ForEach(ask.actions) { action in
        KeyButton(
          label: action.label, key: action.key, primary: action.isPrimary,
          running: session.isRunning(action.argv)
        ) {
          ActionRunner.trigger(action, story: ask.story, session: session, ui: ui)
        }
      }
      KeyButton(label: "Ask about it") { ui.chatOpen = true }
    }
    .padding(.top, 14)
  }

  private var more: some View {
    let open = ui.moreOpen.contains(ask.id)
    return VStack(alignment: .leading, spacing: 0) {
      Button {
        if open { ui.moreOpen.remove(ask.id) } else { ui.moreOpen.insert(ask.id) }
      } label: {
        Text((open ? "▼ " : "▶ ") + "More").font(.system(size: 13.5)).foregroundStyle(t.dim)
      }
      .buttonStyle(.plain)
      if open {
        if !ask.rows.isEmpty {
          LabelRows(rows: ask.rows.map { ($0.label, $0.text, $0.tone.map(t.color)) })
            .padding(.top, 10)
        }
        ForEach(ask.actions) { action in
          CommandBar(argv: action.argv + (action.needsText ? ["…"] : []))
        }
        CommandBar(argv: Argv.read(["desk"], office: session.officeId))
      }
    }
    .padding(.top, 14)
  }
}

/// The options of an answer, plus your own text; the choice goes with the answer action.
private struct AnswerBlock: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let ask: DeskItem
  let action: DipoAction

  var body: some View {
    let choice = ui.answerChoice[ask.id] ?? (ask.options.isEmpty ? -1 : 0)
    VStack(alignment: .leading, spacing: 7) {
      ForEach(Array(ask.options.enumerated()), id: \.offset) { i, option in
        OptionRow(label: option.label, detail: option.detail, selected: choice == i) {
          ui.answerChoice[ask.id] = i
        }
      }
      OptionRow(label: "Type your own answer", selected: choice == -1) {
        ui.answerChoice[ask.id] = -1
      }
      if choice == -1 {
        TextBox(
          placeholder: "Your answer; the worker gets it as your words",
          text: Binding(
            get: { ui.answerText[ask.id] ?? "" }, set: { ui.answerText[ask.id] = $0 }),
          height: 74)
      }
      FlowRow {
        KeyButton(
          label: action.label, key: action.key ?? "⌘⏎", primary: true,
          running: session.isRunning(action.argv)
        ) { send(choice) }
        .keyboardShortcut(.return, modifiers: .command)
        ForEach(ask.actions.filter { $0 != action }) { other in
          KeyButton(label: other.label, key: other.key, primary: false) {
            ActionRunner.trigger(other, story: ask.story, session: session, ui: ui)
          }
        }
        KeyButton(label: "Ask about it") { ui.chatOpen = true }
        Text("The worker gets it as your words.").font(.system(size: 12.5)).foregroundStyle(t.dim)
      }
      .padding(.top, 7)
    }
    .padding(.top, 14)
  }

  private func send(_ choice: Int) {
    let text =
      choice >= 0 && ask.options.indices.contains(choice)
      ? ask.options[choice].label : (ui.answerText[ask.id] ?? "")
    Task {
      if await session.perform(action, text: text) { ui.answerText[ask.id] = nil }
    }
  }
}

/// A folded later ask, opened: its line and its buttons.
private struct LaterCard: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let ask: DeskItem

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 10) {
        KindBadge(text: ask.kind, style: KindBadge.style(forKind: ask.kind))
        Text(ask.headline).font(.system(size: 13.5)).foregroundStyle(t.hi)
      }
      if let why = ask.why { Text(why).font(.system(size: 12.5)).foregroundStyle(t.dim) }
      FlowRow {
        ForEach(ask.actions) { action in
          KeyButton(label: action.label, key: action.key, primary: action.isPrimary) {
            ActionRunner.trigger(action, story: ask.story, session: session, ui: ui)
          }
        }
      }
    }
    .padding(.horizontal, 10).padding(.vertical, 10)
    .overlay(alignment: .top) { Rectangle().fill(t.line).frame(height: 1) }
  }
}

/// The empty counter: it says so, and what ran today.
private struct NothingNeedsYou: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let folded: [DeskItem]

  var body: some View {
    VStack(spacing: 0) {
      if let calm = session.pulse.value?.calm { CalmPill(text: calm).padding(.top, 70) }
      Text("Nothing needs you.")
        .font(.system(size: 34, weight: .semibold)).foregroundStyle(t.hi)
        .padding(.top, 28).padding(.bottom, 6)
      Text("When something waits on you, it shows here, one thing at a time.")
        .font(.system(size: 15)).foregroundStyle(t.dim)
      CommandBar(argv: Argv.read(["desk"], office: session.officeId)).padding(.top, 30)
    }
    .frame(maxWidth: .infinity)
  }
}

/// Lays its children out in rows that wrap.
struct FlowRow: Layout {
  var spacing: CGFloat = 8

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? .infinity
    var x: CGFloat = 0
    var y: CGFloat = 0
    var lineHeight: CGFloat = 0
    var maxX: CGFloat = 0
    for view in subviews {
      let size = view.sizeThatFits(.unspecified)
      if x > 0, x + size.width > width {
        x = 0
        y += lineHeight + spacing
        lineHeight = 0
      }
      x += size.width + spacing
      maxX = max(maxX, x - spacing)
      lineHeight = max(lineHeight, size.height)
    }
    return CGSize(width: proposal.width ?? maxX, height: y + lineHeight)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    var x = bounds.minX
    var y = bounds.minY
    var lineHeight: CGFloat = 0
    var line: [(LayoutSubview, CGSize, CGFloat)] = []
    func flush() {
      for (view, size, px) in line {
        view.place(
          at: CGPoint(x: px, y: y + (lineHeight - size.height) / 2), proposal: ProposedViewSize(size))
      }
      line = []
    }
    for view in subviews {
      let size = view.sizeThatFits(.unspecified)
      if x > bounds.minX, x + size.width > bounds.maxX {
        flush()
        x = bounds.minX
        y += lineHeight + spacing
        lineHeight = 0
      }
      line.append((view, size, x))
      x += size.width + spacing
      lineHeight = max(lineHeight, size.height)
    }
    flush()
  }
}
