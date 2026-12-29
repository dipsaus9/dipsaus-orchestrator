import AppKit
import DipoKit
import SwiftUI

// The building blocks every place uses, after the design's CSS classes.

enum BadgeStyle { case acc, ok, err, quiet }

/// A kind label (`MERGE`, `NEXT`, `STOPPED`), mono on a tinted ground.
struct KindBadge: View {
  @Environment(\.theme) private var t
  let text: String
  var style: BadgeStyle = .acc

  var body: some View {
    let (fg, bg): (Color, Color) =
      switch style {
      case .acc: (t.acc, t.accbg)
      case .ok: (t.ok, t.okbg)
      case .err: (t.err, t.errbg)
      case .quiet: (t.dim, t.sel)
      }
    Text(text.uppercased())
      .font(Fonts.mono(11, weight: .semibold))
      .foregroundStyle(fg)
      .padding(.horizontal, 7).padding(.vertical, 2)
      .background(bg, in: RoundedRectangle(cornerRadius: 5))
      .fixedSize()
  }

  static func style(forKind kind: String) -> BadgeStyle {
    switch kind.uppercased() {
    case "TEST", "MERGED", "DONE": .ok
    case "STOPPED", "PARKED", "GATE", "SCOPE": .err
    case "WAITS", "READY", "REFINED", "PROPOSED STORY", "IDEA", "DECISION NOTE", "LATER": .quiet
    default: .acc
    }
  }
}

/// A key cap: `A`, `⌘K`.
struct KeyCap: View {
  @Environment(\.theme) private var t
  let key: String
  var onAccent = false

  var body: some View {
    Text(key)
      .font(Fonts.mono(11))
      .foregroundStyle(onAccent ? t.card : t.dim)
      .padding(.horizontal, 5).padding(.vertical, 1)
      .background(onAccent ? Color.clear : t.bg, in: RoundedRectangle(cornerRadius: 4))
      .overlay(
        RoundedRectangle(cornerRadius: 4).stroke(onAccent ? t.card.opacity(0.45) : t.line))
  }
}

struct DipoButtonStyle: ButtonStyle {
  @Environment(\.theme) private var t
  var primary = false
  var compact = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 13, weight: primary ? .semibold : .regular))
      .foregroundStyle(primary ? t.card : t.fg)
      .padding(.horizontal, compact ? 9 : 12)
      .frame(minHeight: compact ? 26 : 34)
      .background(primary ? t.acc : t.bg, in: RoundedRectangle(cornerRadius: 7))
      .overlay(RoundedRectangle(cornerRadius: 7).stroke(primary ? t.acc : t.line))
      .opacity(configuration.isPressed ? 0.75 : 1)
      .contentShape(Rectangle())
  }
}

/// A button with its key cap, as every card shows them.
struct KeyButton: View {
  let label: String
  var key: String? = nil
  var primary = false
  var running = false
  var disabled = false
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 8) {
        if running { ProgressView().controlSize(.small).scaleEffect(0.7) }
        Text(label)
        if let key, !key.isEmpty { KeyCap(key: key, onAccent: primary) }
      }
    }
    .buttonStyle(DipoButtonStyle(primary: primary))
    .disabled(disabled || running)
    .opacity(disabled ? 0.5 : 1)
  }
}

/// `$ dipo …` with a Copy button: every screen and card shows the command it is made of.
struct CommandBar: View {
  @Environment(\.theme) private var t
  let line: String
  @State private var copied = false

  init(_ line: String) { self.line = line }
  init(argv: [String]) { self.line = ShellLine.render(argv) }

  var body: some View {
    HStack(spacing: 8) {
      Text("$ " + line)
        .font(Fonts.mono(12))
        .foregroundStyle(t.dim)
        .lineLimit(1)
        .truncationMode(.middle)
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
      Button(copied ? "Copied" : "Copy") {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(line, forType: .string)
        copied = true
      }
      .buttonStyle(CopyButtonStyle())
    }
    .padding(.leading, 10).padding(.trailing, 5).padding(.vertical, 5)
    .background(t.bg, in: RoundedRectangle(cornerRadius: 8))
    .overlay(RoundedRectangle(cornerRadius: 8).stroke(t.line))
    .padding(.top, 12)
  }
}

private struct CopyButtonStyle: ButtonStyle {
  @Environment(\.theme) private var t
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 12))
      .padding(.horizontal, 9).padding(.vertical, 2)
      .background(t.card, in: RoundedRectangle(cornerRadius: 6))
      .overlay(RoundedRectangle(cornerRadius: 6).stroke(t.line))
  }
}

struct Card<Content: View>: View {
  @Environment(\.theme) private var t
  var padding: EdgeInsets = EdgeInsets(top: 14, leading: 16, bottom: 14, trailing: 16)
  var border: Color? = nil
  var fill: Color? = nil
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) { content }
      .padding(padding)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(fill ?? t.card, in: RoundedRectangle(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(border ?? t.line))
  }
}

struct SectionLabel: View {
  @Environment(\.theme) private var t
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View {
    Text(text)
      .font(.system(size: 13, weight: .semibold))
      .foregroundStyle(t.dim)
      .padding(.top, 22).padding(.bottom, 8)
  }
}

struct PageTitle: View {
  @Environment(\.theme) private var t
  let title: String
  var sub: String? = nil
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(title).font(.system(size: 24, weight: .bold)).foregroundStyle(t.hi)
      if let sub { Text(sub).font(.system(size: 13)).foregroundStyle(t.dim) }
    }
    .padding(.bottom, 12)
  }
}

/// A two-column label and value grid (`.rows` in the design).
struct LabelRows: View {
  @Environment(\.theme) private var t
  let rows: [(String, String, Color?)]
  var labelWidth: CGFloat = 92

  var body: some View {
    Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 5) {
      ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
        GridRow {
          Text(row.0).foregroundStyle(t.dim).frame(width: labelWidth, alignment: .leading)
          Text(row.1).foregroundStyle(row.2 ?? t.fg).fixedSize(horizontal: false, vertical: true)
        }
      }
    }
    .font(.system(size: 13.5))
  }
}

/// The story's life as chevron steps.
struct Steps: View {
  @Environment(\.theme) private var t
  let steps: [TimelineStep]

  var body: some View {
    HStack(spacing: -4) {
      ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
        let (fg, bg, bold) = colors(step.state)
        let text = [step.step, step.ref].compactMap { $0 }.joined(separator: " · ")
        Text(text)
          .font(.system(size: 11.5, weight: bold ? .semibold : .regular))
          .foregroundStyle(fg)
          .padding(.leading, i == 0 ? 11 : 17).padding(.trailing, 12).padding(.vertical, 5)
          .background(bg, in: Chevron(first: i == 0))
          .fixedSize()
      }
    }
    .padding(.top, 12).padding(.bottom, 6)
  }

  private func colors(_ state: String?) -> (Color, Color, Bool) {
    switch state {
    case "done": (t.ok, t.okbg, false)
    case "now": (t.card, t.acc, true)
    case "failed": (t.err, t.errbg, true)
    default: (t.dim, t.sel, false)
    }
  }
}

struct Chevron: Shape {
  var first: Bool
  func path(in r: CGRect) -> Path {
    var p = Path()
    p.move(to: CGPoint(x: r.minX, y: r.minY))
    p.addLine(to: CGPoint(x: r.maxX - 8, y: r.minY))
    p.addLine(to: CGPoint(x: r.maxX, y: r.midY))
    p.addLine(to: CGPoint(x: r.maxX - 8, y: r.maxY))
    p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
    if !first { p.addLine(to: CGPoint(x: r.minX + 8, y: r.midY)) }
    p.closeSubpath()
    return p
  }
}

/// One round tile: the number against its cap, what it means, and a meter.
struct RoundTile: View {
  @Environment(\.theme) private var t
  let value: String
  let label: String
  var note: String? = nil
  var noteColor: Color? = nil
  var meter: Double? = nil

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(value).font(.system(size: 22, weight: .bold)).foregroundStyle(t.hi)
      Text(label).font(.system(size: 12)).foregroundStyle(t.dim)
      if let note {
        Text(note).font(.system(size: 11.5)).foregroundStyle(noteColor ?? t.dim).padding(.top, 3)
          .lineLimit(2)
      }
      if let meter {
        GeometryReader { geo in
          ZStack(alignment: .leading) {
            RoundedRectangle(cornerRadius: 3).fill(t.sel)
            RoundedRectangle(cornerRadius: 3).fill(meter >= 1 ? t.err : t.acc)
              .frame(width: geo.size.width * min(max(meter, 0), 1))
          }
        }
        .frame(height: 6).padding(.top, 6)
      }
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 12).padding(.vertical, 10)
    .frame(maxWidth: .infinity, minHeight: 86, alignment: .topLeading)
    .background(t.card, in: RoundedRectangle(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).stroke(t.line))
  }
}

/// Who did it: `dipo`, `you`, a role.
struct ActorPill: View {
  @Environment(\.theme) private var t
  let actor: String
  var body: some View {
    Text(actor)
      .font(.system(size: 10.5))
      .foregroundStyle(t.blue)
      .padding(.horizontal, 7).padding(.vertical, 1)
      .background(t.sel, in: Capsule())
  }
}

/// A labelled horizontal bar with its value.
struct BarRow: View {
  @Environment(\.theme) private var t
  let label: String
  let share: Double
  let value: String

  var body: some View {
    HStack(spacing: 10) {
      Text(label).frame(width: 110, alignment: .leading)
      GeometryReader { geo in
        RoundedRectangle(cornerRadius: 5).fill(t.acc)
          .frame(width: max(4, geo.size.width * min(max(share, 0), 1)), height: 9)
          .frame(maxHeight: .infinity, alignment: .center)
      }
      .frame(height: 14)
      Text(value).foregroundStyle(t.dim).frame(width: 52, alignment: .trailing)
    }
    .font(.system(size: 12.5))
  }
}

/// A calm status pill with a green dot.
struct CalmPill: View {
  @Environment(\.theme) private var t
  let text: String
  var body: some View {
    HStack(spacing: 8) {
      Text("●").foregroundStyle(t.ok)
      Text(text)
    }
    .font(.system(size: 12.5))
    .foregroundStyle(t.dim)
    .padding(.horizontal, 11).padding(.vertical, 6)
    .background(t.sel, in: Capsule())
  }
}

/// A banner across the top of a place (paused starts, held starts).
struct Banner: View {
  @Environment(\.theme) private var t
  let kind: String
  let text: String
  var trailing: String? = nil

  var body: some View {
    HStack(spacing: 10) {
      KindBadge(text: kind)
      Text(text).font(.system(size: 13.5))
      Spacer(minLength: 0)
      if let trailing { Text(trailing).font(Fonts.mono(12)).foregroundStyle(t.dim) }
    }
    .padding(.horizontal, 14).padding(.vertical, 10)
    .background(t.accbg, in: RoundedRectangle(cornerRadius: 10))
    .overlay(RoundedRectangle(cornerRadius: 10).stroke(t.acc.opacity(0.4)))
    .padding(.bottom, 14)
  }
}

/// A scroll view, or a plain stack while the snapshot tool renders (ImageRenderer does not draw
/// scroll views).
struct PlaceScroll<Content: View>: View {
  @Environment(\.isSnapshot) private var isSnapshot
  @ViewBuilder let content: Content
  var body: some View {
    if isSnapshot {
      Color.clear
        .overlay(alignment: .topLeading) {
          VStack(alignment: .leading, spacing: 0) { content }.fixedSize(horizontal: false, vertical: true)
        }
        .clipped()
    } else {
      ScrollView { content.frame(maxWidth: .infinity, alignment: .topLeading) }
    }
  }
}

/// A multi-line input, drawn as a static box while the snapshot tool renders.
struct TextBox: View {
  @Environment(\.theme) private var t
  @Environment(\.isSnapshot) private var isSnapshot
  /// Told while this editor has the focus, so single-letter action keys wait (ActionKeys).
  @Environment(AppUI.self) private var ui: AppUI?
  @FocusState private var focused: Bool
  let placeholder: String
  @Binding var text: String
  var height: CGFloat = 64
  var fontSize: CGFloat = 14

  var body: some View {
    ZStack(alignment: .topLeading) {
      if isSnapshot {
        Text(text.isEmpty ? placeholder : text)
          .foregroundStyle(text.isEmpty ? t.dim : t.fg)
          .padding(.horizontal, 11).padding(.vertical, 9)
      } else {
        TextEditor(text: $text)
          .scrollContentBackground(.hidden)
          .focused($focused)
          .onChange(of: focused) { _, now in
            guard let ui else { return }
            ui.focusedInputs = max(0, ui.focusedInputs + (now ? 1 : -1))
          }
          .onDisappear {
            if focused, let ui { ui.focusedInputs = max(0, ui.focusedInputs - 1) }
          }
          .padding(.horizontal, 6).padding(.vertical, 7)
        if text.isEmpty {
          Text(placeholder).foregroundStyle(t.dim).padding(.horizontal, 11).padding(.vertical, 9)
            .allowsHitTesting(false)
        }
      }
    }
    .font(.system(size: fontSize))
    .frame(maxWidth: .infinity, minHeight: height, maxHeight: height, alignment: .topLeading)
    .background(t.bg, in: RoundedRectangle(cornerRadius: 9))
    .overlay(RoundedRectangle(cornerRadius: 9).stroke(t.line))
  }
}

/// A radio option row, as answer options and sheet choices show them.
struct OptionRow: View {
  @Environment(\.theme) private var t
  let label: String
  var detail: String? = nil
  let selected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(alignment: .top, spacing: 10) {
        Circle()
          .strokeBorder(selected ? t.acc : t.dim, lineWidth: 2)
          .background(Circle().fill(selected ? t.acc : .clear).padding(4))
          .frame(width: 15, height: 15).padding(.top, 2)
        VStack(alignment: .leading, spacing: 1) {
          Text(label).font(.system(size: 14))
          if let detail { Text(detail).font(.system(size: 12.5)).foregroundStyle(t.dim) }
        }
        Spacer(minLength: 0)
      }
      .padding(.horizontal, 11).padding(.vertical, 9)
      .background(selected ? t.accbg : .clear, in: RoundedRectangle(cornerRadius: 9))
      .overlay(RoundedRectangle(cornerRadius: 9).stroke(selected ? t.acc : t.line))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }
}

/// A read failed: the command's own message, never a guess.
struct ReadFailure: View {
  @Environment(\.theme) private var t
  let error: DipoError
  let argv: [String]

  var body: some View {
    Card(border: t.err.opacity(0.5), fill: t.errbg) {
      HStack(spacing: 8) {
        KindBadge(text: "Failed", style: .err)
        Text(error.message).font(.system(size: 13.5)).fixedSize(horizontal: false, vertical: true)
      }
      CommandBar(argv: argv)
    }
  }
}

/// Shown while the first read of a place runs.
struct Loading: View {
  @Environment(\.theme) private var t
  let argv: [String]
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        ProgressView().controlSize(.small)
        Text("Reading…").foregroundStyle(t.dim)
      }
      CommandBar(argv: argv)
    }
  }
}

/// The "later" mark for what has no command yet (Shape, the chat).
struct LaterState: View {
  @Environment(\.theme) private var t
  let title: String
  let text: String
  var command: String? = nil

  var body: some View {
    VStack(spacing: 14) {
      KindBadge(text: "Later", style: .quiet)
      Text(title).font(.system(size: 26, weight: .semibold)).foregroundStyle(t.hi)
        .multilineTextAlignment(.center)
      Text(text).font(.system(size: 14.5)).foregroundStyle(t.dim)
        .multilineTextAlignment(.center).frame(maxWidth: 520)
      if let command { CommandBar(command).frame(maxWidth: 520) }
    }
    .frame(maxWidth: .infinity)
    .padding(.top, 90)
  }
}
