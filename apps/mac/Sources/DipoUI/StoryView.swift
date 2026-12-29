import AppKit
import DipoKit
import SwiftUI

/// One page per story: its life, its rounds against their caps, what proves each criterion, the
/// steer box, what happened and who did it, cost per role, live lines, and the diagnosis.
struct StoryView: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let id: String

  var body: some View {
    let store = session.story(id)
    PlacePage {
      if let page = store.value {
        StoryContent(session: session, ui: ui, page: page)
      } else if let error = store.error {
        PageTitle(title: id)
        ReadFailure(error: error, argv: Argv.read(["story", id], office: session.officeId))
      } else {
        PageTitle(title: id)
        Loading(argv: Argv.read(["story", id], office: session.officeId))
      }
    }
  }
}

private struct StoryContent: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let page: StoryPage

  var body: some View {
    let meta = [page.story, page.tier.map { "tier \($0)" }, page.milestone,
      page.lifecycle == "Done" ? "Done" : page.role.map { "role \($0)" }]
      .compactMap { $0 }.joined(separator: " · ")
    HStack(alignment: .firstTextBaseline) {
      Text(meta).font(Fonts.mono(13)).foregroundStyle(t.dim)
      Spacer()
      Button(session.pinned.contains(page.story) ? "Unpin" : "Pin") {
        session.togglePin(page.story)
      }
      .buttonStyle(DipoButtonStyle(compact: true))
      if let url = page.pr?.url, let number = page.pr?.number, let link = URL(string: url) {
        Button("PR #\(number)\(page.pr?.state.map { " · \($0)" } ?? "")") {
          NSWorkspace.shared.open(link)
        }
        .buttonStyle(DipoButtonStyle(compact: true))
      }
    }
    Text(page.title ?? page.story)
      .font(.system(size: 24, weight: .bold)).foregroundStyle(t.hi)
      .fixedSize(horizontal: false, vertical: true)
    if !page.timeline.isEmpty { Steps(steps: page.timeline) }
    if let now = page.now { nowCard(now) }
    if let diagnosis = page.diagnosis {
      DiagnosisCard(session: session, ui: ui, story: page.story, diagnosis: diagnosis)
    }
    if let rounds = page.rounds {
      SectionLabel("Rounds")
      RoundTiles(rounds: rounds)
    }
    HStack(alignment: .top, spacing: 18) {
      VStack(alignment: .leading, spacing: 0) { left }
        .frame(maxWidth: .infinity, alignment: .leading)
      VStack(alignment: .leading, spacing: 0) { right }
        .frame(width: 460, alignment: .leading)
    }
    let others = page.buttonActions.filter { action in
      !(page.diagnosis?.actions.contains(action) ?? false)
    }
    if !others.isEmpty {
      FlowRow {
        ForEach(others) { action in
          KeyButton(
            label: action.label, key: action.key, primary: action.isPrimary,
            running: session.isRunning(action.argv)
          ) {
            ActionRunner.trigger(action, story: page.story, session: session, ui: ui)
          }
        }
      }
      .padding(.top, 18)
    }
    CommandBar(argv: Argv.read(["story", page.story], office: session.officeId))
  }

  private func nowCard(_ now: ToneText) -> some View {
    let border: Color =
      switch now.tone {
      case .ok?: t.ok
      case .bad?: t.err
      case .warn?: t.acc
      default: t.line
      }
    let pendingAsk = session.desk.value?.items.first { $0.story == page.story }
    return Card(border: border) {
      HStack(alignment: .firstTextBaseline, spacing: 12) {
        Text(page.lifecycle == "Done" ? "Done" : "Now")
          .foregroundStyle(now.tone == .ok ? t.ok : t.dim)
          .frame(width: 92, alignment: .leading)
        Text(now.text).fixedSize(horizontal: false, vertical: true)
        if let ask = pendingAsk {
          Button("Open the card") {
            session.deskFocus.focus(id: ask.id, in: session.desk.value?.focused ?? [])
            session.place = .desk
          }
          .buttonStyle(.plain).underline()
        }
        Spacer(minLength: 0)
      }
      .font(.system(size: 13.5))
    }
  }

  @ViewBuilder
  private var left: some View {
    if let steer = page.steerAction {
      SectionLabel("Steer the worker")
      SteerBox(session: session, ui: ui, page: page, action: steer)
    } else if !page.steers.isEmpty {
      SectionLabel("Steers")
      Card { SteerList(steers: page.steers) }
    }
    if let line = page.storyLine ?? page.description {
      SectionLabel("The story")
      Text(line).font(.system(size: 14)).fixedSize(horizontal: false, vertical: true)
    }
    if !page.criteria.isEmpty {
      SectionLabel("Criteria and what proves them")
      Card(padding: EdgeInsets(top: 2, leading: 14, bottom: 2, trailing: 14)) {
        ForEach(Array(page.criteria.enumerated()), id: \.offset) { i, c in
          if i > 0 { Rectangle().fill(t.line).frame(height: 1) }
          HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(c.n.map(String.init) ?? "·").font(Fonts.mono(12)).foregroundStyle(t.dim)
              .frame(width: 18, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
              Text(c.text).font(.system(size: 13.5))
              if let proof = c.proof {
                Text(proofLine(proof)).font(.system(size: 12.5))
                  .foregroundStyle(t.color(proof.tone))
              } else {
                Text("No proof recorded").font(.system(size: 12.5)).foregroundStyle(t.dim)
              }
            }
          }
          .padding(.vertical, 9)
        }
      }
    }
  }

  private func proofLine(_ proof: Proof) -> String {
    let text = proof.text ?? ""
    switch proof.kind {
    case "worker": return text.isEmpty ? "The worker says so; nothing ran it" : text
    case "none": return text.isEmpty ? "Not proven" : text
    default: return text
    }
  }

  @ViewBuilder
  private var right: some View {
    if !page.history.isEmpty {
      SectionLabel("What happened")
      VStack(spacing: 0) {
        ForEach(Array(page.history.enumerated()), id: \.offset) { i, h in
          if i > 0 { Rectangle().fill(t.line).frame(height: 1) }
          HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(clock(h.at)).foregroundStyle(t.dim).frame(width: 48, alignment: .leading)
            Text(h.text)
            if let actor = h.actor { ActorPill(actor: actor) }
            Spacer(minLength: 0)
          }
          .font(.system(size: 13))
          .padding(.vertical, 6)
        }
      }
    }
    if !page.live.isEmpty {
      SectionLabel("Live")
      Card {
        VStack(alignment: .leading, spacing: 3) {
          ForEach(Array(page.live.enumerated()), id: \.offset) { _, line in
            Text("\(clock(line.at)) \(line.text)")
              .foregroundStyle(line.tone == nil ? t.fg : t.color(line.tone))
          }
        }
        .font(Fonts.mono(12))
        .textSelection(.enabled)
      }
    }
    if !page.cost.isEmpty {
      SectionLabel("Cost")
      let top = page.cost.compactMap(\.usd).max() ?? 1
      VStack(spacing: 7) {
        ForEach(Array(page.cost.enumerated()), id: \.offset) { _, c in
          BarRow(
            label: c.role.capitalized, share: (c.usd ?? 0) / max(top, 0.01) * 0.8,
            value: usd(c.usd))
        }
      }
    }
  }
}

/// The rounds against their caps.
private struct RoundTiles: View {
  @Environment(\.theme) private var t
  let rounds: Rounds

  var body: some View {
    HStack(spacing: 8) {
      if let loops = rounds.loops {
        RoundTile(
          value: capped(loops), label: "loops", meter: share(loops))
      }
      if let review = rounds.reviewRounds {
        RoundTile(
          value: capped(review), label: "review rounds",
          note: review.used == 0
            ? "not reviewed yet" : (review.failed ?? 0) > 0 ? "\(review.failed ?? 0) blocked" : "approved",
          noteColor: (review.failed ?? 0) > 0 ? t.acc : (review.used == 0 ? t.dim : t.ok),
          meter: share(review))
      }
      if let fix = rounds.fixRounds {
        let sources = (fix.sources ?? [:]).filter { $0.value > 0 }.sorted { $0.key < $1.key }
          .map { "\($0.key) \($0.value)" }.joined(separator: " · ")
        RoundTile(
          value: fix.count.map(String.init) ?? "?", label: "fix rounds",
          note: sources.isEmpty ? "none" : "from \(sources)",
          noteColor: sources.isEmpty ? t.dim : t.acc)
      }
      if let ci = rounds.ciAttempts {
        RoundTile(
          value: capped(ci), label: "CI attempts",
          note: ci.used == 0 ? "runs after review" : nil, meter: share(ci))
      }
      if let budget = rounds.budget {
        let parts = [
          pair(budget.minutes, budget.minuteCap, "min"), pair(budget.turns, budget.turnCap, "turns"),
        ].compactMap { $0 }.joined(separator: " · ")
        RoundTile(
          value: budget.share.map { "\(Int(($0 * 100).rounded()))%" } ?? "?",
          label: "budget used",
          note: parts.isEmpty
            ? "\(shortCount(budget.tokens)) of \(shortCount(budget.tokenLimit)) tokens" : parts,
          noteColor: (budget.share ?? 0) >= 1 ? t.err : t.dim,
          meter: budget.share)
      }
    }
  }

  private func capped(_ c: Capped) -> String {
    "\(c.used.map(String.init) ?? "?")" + (c.cap.map { " of \($0)" } ?? "")
  }
  private func share(_ c: Capped) -> Double? {
    guard let used = c.used, let cap = c.cap, cap > 0 else { return nil }
    return Double(used) / Double(cap)
  }
  private func pair(_ a: Double?, _ b: Double?, _ unit: String) -> String? {
    guard let a, let b else { return nil }
    return "\(Int(a)) of \(Int(b)) \(unit)"
  }
}

/// The steer box: the text goes at the end of the steer action's argv; each steer shows its state.
private struct SteerBox: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let page: StoryPage
  let action: DipoAction

  var body: some View {
    let text = Binding(
      get: { ui.steerText[page.story] ?? "" }, set: { ui.steerText[page.story] = $0 })
    Card {
      TextBox(
        placeholder: "Tell the worker something; it reads it at its next tool call", text: text,
        height: 62, fontSize: 15)
      HStack(spacing: 8) {
        KeyButton(
          label: action.label, key: "⌘⏎", primary: true, running: session.isRunning(action.argv)
        ) {
          let typed = text.wrappedValue
          Task {
            if await session.perform(action, text: typed) { ui.steerText[page.story] = nil }
          }
        }
        .keyboardShortcut(.return, modifiers: .command)
      }
      .padding(.top, 8)
      if !page.steers.isEmpty { SteerList(steers: page.steers).padding(.top, 12) }
      CommandBar(argv: action.argv + ["…"])
    }
  }
}

private struct SteerList: View {
  @Environment(\.theme) private var t
  let steers: [Steer]

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(steers.enumerated()), id: \.offset) { _, steer in
        Rectangle().fill(t.line).frame(height: 1)
        HStack(alignment: .firstTextBaseline, spacing: 10) {
          Text(clock(steer.at)).foregroundStyle(t.dim).frame(width: 48, alignment: .leading)
          VStack(alignment: .leading, spacing: 4) {
            Text(steer.text)
            HStack(spacing: 6) {
              ForEach(stateChips(steer.state), id: \.0) { chip in
                Text(chip.0).font(.system(size: 11))
                  .foregroundStyle(chip.1 ? t.ok : t.dim)
                  .padding(.horizontal, 7)
                  .background(chip.1 ? t.okbg : t.sel, in: Capsule())
              }
            }
          }
          Spacer(minLength: 0)
        }
        .font(.system(size: 13))
        .padding(.vertical, 8)
      }
    }
  }

  /// pending → sent → read, each reached step marked.
  private func stateChips(_ state: String?) -> [(String, Bool)] {
    let order = ["pending", "sent", "read"]
    guard let state, let reached = order.firstIndex(of: state) else {
      return [(state ?? "unknown", false)]
    }
    if reached == 0 { return [("pending", false)] }
    return order.dropFirst().enumerated().map { i, name in (name, i + 1 <= reached) }
  }
}

/// Why it stopped: one cause, what was checked, the pattern, what was tried, and the actions.
struct DiagnosisCard: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let story: String
  let diagnosis: Diagnosis

  var body: some View {
    let budget = diagnosis.pattern?.name == "budget"
    Card(
      border: (budget ? t.acc : t.err).opacity(0.4), fill: budget ? t.accbg : t.errbg
    ) {
      HStack(spacing: 10) {
        KindBadge(text: diagnosis.state ?? "stopped", style: budget ? .acc : .err)
        Text(diagnosis.rule == "unknown" ? "Cause unknown" : (diagnosis.cause ?? "Cause unknown"))
          .font(.system(size: 14, weight: .semibold)).foregroundStyle(t.hi)
      }
      LabelRows(rows: rows).padding(.top, 10)
      if !diagnosis.actions.isEmpty {
        FlowRow {
          ForEach(diagnosis.actions) { action in
            KeyButton(
              label: action.label, key: action.key, primary: action.isPrimary,
              running: session.isRunning(action.argv)
            ) {
              ActionRunner.trigger(action, story: story, session: session, ui: ui)
            }
          }
          KeyButton(label: "Ask about it") { ui.chatOpen = true }
        }
        .padding(.top, 14)
      }
      if let rec = diagnosis.recommended, let rule = rec.rule {
        Text("Recommended by rule\(rec.key.map { " (\($0))" } ?? ""): \(rule)")
          .font(.system(size: 12.5)).foregroundStyle(t.dim).padding(.top, 10)
      }
      CommandBar(argv: Argv.read(["why", story], office: session.officeId))
      LogsBlock(session: session, ui: ui, story: story)
    }
    .padding(.top, 10)
  }

  private var rows: [(String, String, Color?)] {
    var rows: [(String, String, Color?)] = []
    if diagnosis.rule == "unknown", let cause = diagnosis.cause { rows.append(("Cause", cause, nil)) }
    if !diagnosis.checked.isEmpty {
      rows.append(("Checked", diagnosis.checked.joined(separator: " · "), nil))
    }
    if let pattern = diagnosis.pattern {
      rows.append(("Pattern", pattern.text ?? pattern.name ?? "", t.acc))
    }
    if !diagnosis.tried.isEmpty { rows.append(("Tried", diagnosis.tried.joined(separator: " · "), nil)) }
    if let rule = diagnosis.rule, rule != "unknown" { rows.append(("Rule", rule, t.dim)) }
    return rows
  }
}

/// The daemon log around the stop, read when asked for.
private struct LogsBlock: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let story: String

  var body: some View {
    let store = session.logs(story)
    let words = ["daemon", "logs", "--story", story, "--around-stop"]
    VStack(alignment: .leading, spacing: 0) {
      if ui.showLogs.contains(story) {
        if let logs = store.value {
          VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(logs.lines.enumerated()), id: \.offset) { _, line in
              Text("\(clock(line.at)) \(line.level ?? "") \(line.text)")
                .foregroundStyle(line.level == "warn" || line.level == "error" ? t.acc : t.fg)
            }
          }
          .font(Fonts.mono(11.5)).textSelection(.enabled).padding(.top, 10)
        } else if let error = store.error {
          Text(error.message).font(.system(size: 12.5)).foregroundStyle(t.err).padding(.top, 10)
        }
        CommandBar(argv: Argv.read(words, office: session.officeId))
      } else {
        Button("Show the log around the stop") {
          ui.showLogs.insert(story)
          Task { await store.refresh() }
        }
        .buttonStyle(DipoButtonStyle(compact: true)).padding(.top, 10)
      }
    }
  }
}
