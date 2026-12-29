import DipoKit
import SwiftUI

// Briefing, Health, Plan, Insights, Shape, and the window's states when dipo cannot answer.

struct BriefingView: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    let argv = Argv.display(["briefing", "--since", session.briefingSince], office: session.officeId)
    PlacePage {
      if let b = session.briefing.value {
        PageTitle(title: "While you were away", sub: subtitle(b))
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 220), spacing: 10)], spacing: 10) {
          tile("Merged \(b.merged.count)", .ok) {
            Text(
              b.merged.isEmpty
                ? "Nothing merged."
                : b.merged.map { m in "\(m.story)\(m.by == "rule" ? " by rule" : "")" }
                  .joined(separator: ", "))
          }
          tile("Stopped \(b.stopped.count)", .err) {
            Text(
              b.stopped.isEmpty
                ? "Nothing stopped."
                : b.stopped.map { s in
                  "\(s.story): \(s.cause ?? "cause unknown")\(s.resolved.map { ", \($0)" } ?? "")"
                }.joined(separator: "\n"))
          }
          tile("By rule \(b.byRule.count)", .acc) {
            Text(b.byRule.isEmpty ? "dipo did nothing by rule." : b.byRule.joined(separator: "\n"))
          }
          tile("Spent", .ok) {
            Text(usd(b.spent)).font(.system(size: 22, weight: .semibold)).foregroundStyle(t.hi)
          }
        }
        SectionLabel("Waiting on you, in groups")
        Card(padding: EdgeInsets(top: 2, leading: 16, bottom: 2, trailing: 16)) {
          ForEach(Array(b.orderedGroups.enumerated()), id: \.offset) { i, g in
            if i > 0 { Rectangle().fill(t.line).frame(height: 1) }
            HStack(alignment: .firstTextBaseline, spacing: 12) {
              Text("\(i + 1)").font(Fonts.mono(12, weight: .semibold)).foregroundStyle(t.acc)
                .frame(width: 28, alignment: .leading)
              Text(g.title).bold().foregroundStyle(t.hi).frame(width: 120, alignment: .leading)
              Text(g.detail ?? "")
              if let count = g.count {
                Text("· \(count) \(count == 1 ? "ask" : "asks")").foregroundStyle(t.dim)
              }
              Spacer(minLength: 0)
            }
            .font(.system(size: 13.5))
            .padding(.vertical, 10)
          }
        }
        HStack(spacing: 10) {
          KeyButton(label: "Start with 1", primary: true) { session.place = .desk }
          if let reason = b.orderReason {
            Text("Suggested order: \(reason).").font(.system(size: 12.5)).foregroundStyle(t.dim)
          }
        }
        .padding(.top, 14)
        CommandBar(argv: argv)
      } else if let error = session.briefing.error {
        PageTitle(title: "Briefing")
        ReadFailure(error: error, argv: argv)
      } else {
        PageTitle(title: "Briefing")
        Loading(argv: argv)
      }
    }
  }

  private func subtitle(_ b: Briefing) -> String {
    guard let since = b.since else { return "Built from the change log, so it survives restarts" }
    guard let minutes = wholeNumber(((b.at ?? Date().timeIntervalSince1970 * 1000) - since) / 60000)
    else { return "Built from the change log, so it survives restarts" }
    return
      "Since \(clock(since)) · \(minutes / 60) hours \(minutes % 60) minutes · built from the change log, so it survives restarts"
  }

  private func tile<Content: View>(
    _ title: String, _ style: BadgeStyle, @ViewBuilder content: () -> Content
  ) -> some View {
    Card {
      KindBadge(text: title, style: style)
      content().font(.system(size: 13.5)).padding(.top, 8)
        .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxHeight: .infinity, alignment: .top)
  }
}

struct HealthView: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    let argv = Argv.display(["doctor"], office: nil)
    PlacePage {
      PageTitle(
        title: "Health", sub: "dipo itself, in plain words. Every line is the output of dipo doctor.")
      if let doctor = session.doctor.value {
        Card(padding: EdgeInsets(top: 2, leading: 16, bottom: 2, trailing: 16)) {
          ForEach(Array(doctor.parts.enumerated()), id: \.offset) { i, part in
            if i > 0 { Rectangle().fill(t.line).frame(height: 1) }
            HealthRow(session: session, ui: ui, part: part)
          }
        }
        CommandBar(argv: argv)
      } else if let error = session.doctor.error {
        ReadFailure(error: error, argv: argv)
      } else {
        Loading(argv: argv)
      }
    }
  }
}

private struct HealthRow: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI
  let part: HealthPart

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      Text("\(glyph) \(part.word ?? part.state ?? "?")")
        .font(Fonts.mono(12, weight: .semibold))
        .foregroundStyle(t.color(state: part.state))
        .frame(width: 90, alignment: .leading)
      Text(part.name.capitalized).bold().foregroundStyle(t.hi).frame(width: 90, alignment: .leading)
      VStack(alignment: .leading, spacing: 4) {
        Text(part.text ?? "").fixedSize(horizontal: false, vertical: true)
        HStack(spacing: 10) {
          if let line = part.fixText { Text(line).foregroundStyle(t.dim) }
          if let fix = part.fix {
            // A fix keeps the key the JSON gives and is always confirmed before it runs.
            KeyButton(
              label: fix.label == part.fixText ? ShellLine.render(fix.argv) : fix.label,
              key: fix.key, running: session.isRunning(fix.argv)
            ) {
              ActionRunner.trigger(fix, story: nil, session: session, ui: ui, forceConfirm: true)
            }
          }
        }
      }
      Spacer(minLength: 0)
    }
    .font(.system(size: 13.5))
    .padding(.vertical, 10)
  }

  private var glyph: String {
    switch part.state {
    case "ok": "✓"
    case "warn": "▲"
    case "down": "✗"
    default: "?"
    }
  }
}

struct PlanView: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    let argv = Argv.display(["plan"], office: session.officeId)
    PlacePage {
      PageTitle(title: "Plan", sub: "The road ahead, and what is left in each milestone.")
      if let plan = session.plan.value {
        ForEach(Array(plan.milestones.enumerated()), id: \.offset) { _, m in
          milestone(m)
        }
        SectionLabel("The office's setup")
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 240), spacing: 10)], spacing: 10) {
          ForEach(Array(plan.roles.enumerated()), id: \.offset) { _, role in
            Card {
              Text(role.name.capitalized).bold().foregroundStyle(t.hi)
              if let purpose = role.purpose {
                Text(purpose).font(.system(size: 13)).padding(.top, 4)
              }
              Text("\(q(role.done)) done · \(q(role.parked)) parked")
                .font(.system(size: 12.5)).foregroundStyle(t.dim).padding(.top, 4)
            }
          }
        }
        if !plan.rules.isEmpty {
          SectionLabel("Rules from .dipo/memory.md")
          Card {
            VStack(alignment: .leading, spacing: 6) {
              ForEach(Array(plan.rules.enumerated()), id: \.offset) { _, rule in
                Text("· " + rule.text).font(.system(size: 13))
              }
            }
          }
        }
        CommandBar(argv: argv)
      } else if let error = session.plan.error {
        ReadFailure(error: error, argv: argv)
      } else {
        Loading(argv: argv)
      }
    }
  }

  private func milestone(_ m: Milestone) -> some View {
    let done = Double(m.done ?? 0)
    let flight = Double(m.inFlight ?? 0)
    let total = max(done + flight + Double(m.left ?? 0), 1)
    let note =
      m.blockedBy.isEmpty
      ? "\(q(m.left)) left"
      : "\(q(m.left)) left · " + m.blockedBy.joined(separator: " · ")
    return VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text([m.id, m.title].compactMap { $0 }.joined(separator: " ")).bold().foregroundStyle(t.hi)
        Spacer()
        Text(note).font(.system(size: 12)).foregroundStyle(t.dim)
      }
      GeometryReader { geo in
        HStack(spacing: 0) {
          Rectangle().fill(t.ok).frame(width: geo.size.width * done / total)
          Rectangle().fill(t.acc).frame(width: geo.size.width * flight / total)
          Spacer(minLength: 0)
        }
        .background(t.sel)
        .clipShape(RoundedRectangle(cornerRadius: 5))
      }
      .frame(height: 10)
    }
    .font(.system(size: 14))
    .padding(.bottom, 14)
  }
}

struct InsightsView: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  private let stages = ["ready", "build", "review", "ci", "merge"]

  var body: some View {
    let argv = Argv.display(["insights", "--days", "30"], office: session.officeId)
    PlacePage {
      if let ins = session.insights.value {
        PageTitle(title: "Insights", sub: "Measured, not felt. Last \(ins.days ?? 30) days.")
        SectionLabel("Where the time went, per stage")
        Card {
          heat(ins.stages)
          if let first = ins.findings.first {
            Text(first.text).font(.system(size: 13)).foregroundStyle(t.dim).padding(.top, 10)
          }
        }
        SectionLabel("Rounds per story")
        bars(ins.rounds.map { ($0.title, $0.count) })
        SectionLabel("Patterns in stopped runs")
        bars(ins.patterns.map { (patternName($0.title), $0.count) })
        ForEach(Array(ins.findings.dropFirst().enumerated()), id: \.offset) { _, f in
          Card {
            KindBadge(text: "Insight")
            Text(f.text).font(.system(size: 14)).padding(.top, 8)
          }
          .padding(.top, 10)
        }
        CommandBar(argv: argv)
      } else if let error = session.insights.error {
        PageTitle(title: "Insights")
        ReadFailure(error: error, argv: argv)
      } else {
        PageTitle(title: "Insights")
        Loading(argv: argv)
      }
    }
  }

  private func patternName(_ raw: String) -> String {
    raw.replacingOccurrences(of: "-", with: " ").capitalized
  }

  private func bars(_ rows: [(String, Int?)]) -> some View {
    let top = Double(rows.compactMap(\.1).max() ?? 1)
    return Card {
      VStack(spacing: 7) {
        ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
          BarRow(
            label: row.0, share: Double(row.1 ?? 0) / max(top, 1) * 0.6, value: q(row.1))
        }
      }
    }
  }

  private func heat(_ rows: [StageRow]) -> some View {
    Grid(horizontalSpacing: 3, verticalSpacing: 3) {
      GridRow {
        Text("")
        ForEach(stages, id: \.self) { s in
          Text(s == "ci" ? "CI" : s).font(Fonts.mono(11.5)).foregroundStyle(t.dim)
            .frame(maxWidth: .infinity)
        }
      }
      ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
        let values: [Double?] = stages.map { row.ms?[$0] ?? nil }
        let top = max(values.compactMap { $0 }.max() ?? 1, 1)
        GridRow {
          Text(row.story).font(Fonts.mono(11.5)).foregroundStyle(t.dim)
            .frame(width: 90, alignment: .leading)
          ForEach(Array(values.enumerated()), id: \.offset) { _, v in
            RoundedRectangle(cornerRadius: 4)
              .fill(v == nil ? t.sel : t.acc.opacity(0.12 + 0.8 * (v ?? 0) / top))
              .frame(height: 28)
              .overlay(
                Text(duration(v)).font(.system(size: 10.5)).foregroundStyle(t.hi.opacity(0.75)))
          }
        }
      }
    }
  }

  private func duration(_ ms: Double?) -> String {
    guard let minutes = wholeNumber(ms.map { $0 / 60000 }) else { return "?" }
    return minutes >= 60 ? "\(minutes / 60)h \(minutes % 60)m" : "\(minutes)m"
  }
}

struct ShapeView: View {
  var body: some View {
    PlacePage {
      LaterState(
        title: "Shaping arrives with ADR 0029",
        text:
          "Here a spec grows beside helpers that research, try out with a live preview and test, before it becomes stories. No dipo command exists for it yet; this place fills in once ADR 0029 is accepted and the CLI has a shape command.",
        command: "dipo shape (not built yet)")
    }
  }
}

/// The daemon is stopped or does not answer: what happened, that nothing is lost, how to start it.
struct DaemonDownView: View {
  @Environment(\.theme) private var t
  let session: DipoSession
  let ui: AppUI

  var body: some View {
    let part = session.doctor.value?.part("daemon")
    // Only `daemon start` may start the daemon; no argv from the data replaces it.
    let start = Argv.startDaemon
    VStack(spacing: 0) {
      Text("dipo isn't running").font(.system(size: 30, weight: .semibold)).foregroundStyle(t.hi)
        .padding(.bottom, 8)
      Text(
        part?.text
          ?? (session.pulse.value?.daemon == .unresponsive
            ? "The daemon does not answer." : "The daemon is stopped.")
      )
      .font(.system(size: 15)).multilineTextAlignment(.center)
      .fixedSize(horizontal: false, vertical: true)
      HStack(spacing: 8) {
        KeyButton(label: "Start dipo", primary: true, running: session.isRunning(start)) {
          Task { await session.perform(argv: start) }
        }
        KeyButton(label: "Show Health") {
          session.place = .health
        }
      }
      .padding(.top, 14)
      VStack(spacing: 0) {
        CommandBar(argv: start)
        CommandBar(argv: ["doctor"])
      }
    }
    .frame(maxWidth: 560)
    .padding(.top, 90)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
  }
}

struct UpdatingView: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    let part = session.doctor.value?.part("daemon")
    VStack(spacing: 0) {
      Text("Updating dipo").font(.system(size: 26, weight: .semibold)).foregroundStyle(t.hi)
        .padding(.bottom, 6)
      Text(part?.text ?? session.pulse.value?.calm ?? "The daemon is finishing its work first.")
        .font(.system(size: 15)).foregroundStyle(t.dim).multilineTextAlignment(.center)
      ProgressView().controlSize(.small).padding(.top, 18)
      Text("The app reconnects by itself.").font(.system(size: 13)).foregroundStyle(t.dim)
        .padding(.top, 10)
      CommandBar(argv: ["doctor"])
    }
    .frame(maxWidth: 560)
    .padding(.top, 90)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
  }
}

struct NotFoundView: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    VStack(spacing: 12) {
      Text("dipo was not found").font(.system(size: 26, weight: .semibold)).foregroundStyle(t.hi)
      Text(DipoError.binaryNotFound.message).font(.system(size: 15)).foregroundStyle(t.dim)
        .multilineTextAlignment(.center)
      if #available(macOS 14.0, *) {
        SettingsLink { Text("Open Settings") }.buttonStyle(DipoButtonStyle(primary: true))
      }
      CommandBar("which dipo")
    }
    .frame(maxWidth: 560)
    .padding(.top, 90)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
  }
}

/// No office is picked: `dipo offices` listed none or did not answer. Office reads wait.
struct NoOfficeView: View {
  @Environment(\.theme) private var t
  let session: DipoSession

  var body: some View {
    VStack(spacing: 12) {
      Text("No office yet").font(.system(size: 26, weight: .semibold)).foregroundStyle(t.hi)
      Text(
        session.offices.error?.message
          ?? "dipo offices lists no office. Register a repository as an office, and it shows here."
      )
      .font(.system(size: 15)).foregroundStyle(t.dim).multilineTextAlignment(.center)
      KeyButton(label: "Read again", primary: true) { Task { await session.bootstrap() } }
      CommandBar("dipo offices --json")
      CommandBar("dipo office open <path>")
    }
    .frame(maxWidth: 560)
    .padding(.top, 90)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
  }
}

/// A count the JSON may leave out: "?" when it does, never a 0 the engine did not say.
func q(_ value: Int?) -> String { value.map(String.init) ?? "?" }
