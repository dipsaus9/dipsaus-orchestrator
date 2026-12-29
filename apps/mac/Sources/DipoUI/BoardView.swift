import DipoKit
import SwiftUI

/// The Board: what runs and what each row waits on, what can start, and what is not ready.
struct BoardView: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    PlacePage {
      PageTitle(title: "Board", sub: "What the kitchen is doing, and what you can start.")
      if let board = session.board.value {
        content(board)
      } else if let error = session.board.error {
        ReadFailure(error: error, argv: argv)
      } else {
        Loading(argv: argv)
      }
    }
  }

  private var argv: [String] { Argv.display(["board"], office: session.officeId) }

  @ViewBuilder
  private func content(_ board: Board) -> some View {
    if let paused = board.paused {
      Banner(
        kind: "Paused",
        text: (paused.reason ?? "New starts are paused.")
          + (paused.until.map { " They resume at \(clock($0))." } ?? ""),
        trailing: "dipo daemon resume-starts")
    }
    if let held = board.held {
      Banner(kind: "Held", text: held.reason ?? "New starts are held for you.")
    }
    SectionLabel("In flight")
    if board.inFlight.isEmpty {
      Card {
        VStack(spacing: 4) {
          Text("No story in flight").font(.system(size: 18)).foregroundStyle(t.hi)
          if let slots = board.slots {
            Text(slotsLine(slots))
              .font(.system(size: 13.5)).foregroundStyle(t.dim)
          }
        }
        .frame(maxWidth: .infinity).padding(.vertical, 16)
      }
    } else {
      FlightTable(session: session, rows: board.inFlight)
    }

    HStack {
      SectionLabel("Ready to start")
      Spacer()
      if let slots = board.slots { SlotPills(slots: slots).padding(.top, 14) }
    }
    if board.ready.isEmpty {
      Text("Nothing is Ready.").foregroundStyle(t.dim).font(.system(size: 13.5))
    } else {
      StartList(session: session, ui: ui, rows: board.ready, paused: board.paused)
    }

    if !board.notReady.isEmpty {
      SectionLabel("Not ready yet")
      StartList(session: session, ui: ui, rows: board.notReady, paused: nil)
    }
    Text(
      "dipo offers the next story when a slot frees; starting one yourself is always allowed."
    )
    .font(.system(size: 13)).foregroundStyle(t.dim).padding(.top, 12)
    CommandBar(argv: argv)
  }
}

private struct SlotPills: View {
  @Environment(\.theme) private var t
  let slots: Slots
  var body: some View {
    HStack(spacing: 6) {
      if let total = slots.total, let used = slots.used, (0...12).contains(total) {
        ForEach(0..<total, id: \.self) { i in
          RoundedRectangle(cornerRadius: 4).fill(i < used ? t.acc : t.line)
            .frame(width: 22, height: 8)
        }
      }
      Text(slotsLine(slots)).font(.system(size: 12.5)).foregroundStyle(t.dim)
    }
  }
}

/// The slots as the engine gives them: its free count, else used of total, never a sum of ours.
func slotsLine(_ slots: Slots) -> String {
  let total = slots.total.map(String.init) ?? "?"
  if let free = slots.free { return "\(free) of \(total) slots free" }
  return "\(slots.used.map(String.init) ?? "?") of \(total) slots used"
}

private struct FlightTable: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let rows: [FlightRow]

  var body: some View {
    VStack(spacing: 0) {
      row(
        story: AnyView(Text("Story").font(.system(size: 11.5, weight: .medium))), build: Text("Build"), review: Text("Review"),
        ci: Text("CI"), merge: Text("Merge"), waiting: Text("Waiting on")
      )
      .font(.system(size: 11.5, weight: .medium)).foregroundStyle(t.dim)
      .padding(.vertical, 8)
      ForEach(rows) { r in
        Rectangle().fill(t.line).frame(height: 1)
        let quiet = r.waitingOn?.who == "nothing"
        row(
          story: AnyView(
            Button(r.story) { session.place = .story(r.story) }.buttonStyle(.plain)
              .font(Fonts.mono(12.5))
              .underline(!quiet)
              .help(r.title ?? "")),
          build: cell(r.cells?.build), review: cell(r.cells?.review), ci: cell(r.cells?.ci),
          merge: cell(r.cells?.merge), waiting: waiting(r.waitingOn)
        )
        .font(.system(size: 13))
        .foregroundStyle(quiet ? t.dim : t.fg)
        .padding(.vertical, 9)
      }
    }
    .background(t.card, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.line))
  }

  private func row<B: View, R: View, C: View, M: View, W: View>(
    story: AnyView, build: B, review: R, ci: C, merge: M, waiting: W
  ) -> some View {
    HStack(alignment: .top, spacing: 0) {
      story.frame(width: 130, alignment: .leading)
      build.frame(maxWidth: .infinity, alignment: .leading)
      review.frame(width: 130, alignment: .leading)
      ci.frame(width: 110, alignment: .leading)
      merge.frame(width: 100, alignment: .leading)
      waiting.frame(width: 210, alignment: .leading)
    }
    .padding(.horizontal, 11)
  }

  private func cell(_ value: ToneText?) -> Text {
    guard let value else { return Text("") }
    let glyph = toneGlyph(value.tone, text: value.text).map { $0 + " " } ?? ""
    return Text(glyph + value.text).foregroundStyle(
      value.tone == .plain || value.tone == nil ? t.fg : t.color(value.tone))
  }

  private func waiting(_ value: WaitingOn?) -> Text {
    guard let value else { return Text("unknown").foregroundStyle(t.dim) }
    let glyph = toneGlyph(value.tone, text: value.text).map { $0 + " " } ?? ""
    return Text(glyph + value.text).foregroundStyle(
      value.tone == .plain || value.tone == nil ? t.fg : t.color(value.tone))
  }
}

private struct StartList: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let rows: [StartRow]
  let paused: Paused?

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(rows.enumerated()), id: \.element.id) { i, r in
        if i > 0 { Rectangle().fill(t.line).frame(height: 1) }
        HStack(spacing: 12) {
          KindBadge(text: r.state ?? "", style: style(r.state))
          VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 6) {
              Button(r.story) { session.place = .story(r.story) }.buttonStyle(.plain)
                .fontWeight(.bold).foregroundStyle(t.hi)
              Text(r.title ?? "")
            }
            .font(.system(size: 13.5))
            if let reason = r.reason {
              Text(reason).font(.system(size: 12.5)).foregroundStyle(t.dim)
            }
          }
          Spacer(minLength: 8)
          if let paused, r.actions.isEmpty, r.state == "next" {
            KeyButton(
              label: paused.until.map { "Starts at \(clock($0))" } ?? "Starts paused",
              disabled: true
            ) {}
          }
          ForEach(r.actions) { action in
            KeyButton(
              label: action.label, key: action.key, primary: action.isPrimary,
              running: session.isRunning(action.argv)
            ) {
              ActionRunner.trigger(action, story: r.story, session: session, ui: ui)
            }
          }
          if r.actions.isEmpty, !r.after.isEmpty {
            Text("after " + r.after.map { "#" + ($0.split(separator: "-").last.map(String.init) ?? $0) }.joined(separator: ", ")).font(.system(size: 12)).foregroundStyle(t.dim)
          }
          if r.actions.isEmpty, r.state == "gate" {
            KeyButton(label: "Fix it in the chat") { ui.chatOpen = true }
          }
        }
        .padding(.horizontal, 14).padding(.vertical, 11)
        .background(r.state == "next" ? t.accbg : .clear)
      }
    }
    .background(t.card)
    .clipShape(RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(t.line))
  }

  private func style(_ state: String?) -> BadgeStyle {
    switch state {
    case "next": .acc
    case "gate": .err
    default: .quiet
    }
  }
}
