import AppKit
import DipoKit
import SwiftUI

/// The design's palette (docs/design/dipo-v3/designs/dipo-v3.html), light and dark. Views read it
/// from the environment, so a snapshot renders either appearance without touching NSAppearance.
public struct Theme: Sendable {
  public var bg, paper, card, line, fg, hi, dim, acc, accbg, ok, okbg, err, errbg, blue, sel: Color
  public var sidebar, toolbar, overlay: Color
  public var isDark: Bool

  public static let dark = Theme(
    bg: Color(hex: 0x1c1b19), paper: Color(hex: 0x201f1c), card: Color(hex: 0x26241f),
    line: Color(hex: 0x36332d), fg: Color(hex: 0xddd8cf), hi: Color(hex: 0xf6f2ea),
    dim: Color(hex: 0x8f8a82), acc: Color(hex: 0xe1ad66), accbg: Color(hex: 0x3a2f1f),
    ok: Color(hex: 0xa3c48e), okbg: Color(hex: 0x253021), err: Color(hex: 0xe58b78),
    errbg: Color(hex: 0x3a2420), blue: Color(hex: 0xb1b9f9), sel: Color(hex: 0x2c2a25),
    sidebar: Color(hex: 0x1e1d1a), toolbar: Color(hex: 0x262420),
    overlay: Color.black.opacity(0.32), isDark: true)

  public static let light = Theme(
    bg: Color(hex: 0xf6f4f1), paper: Color(hex: 0xfbfaf8), card: Color(hex: 0xffffff),
    line: Color(hex: 0xe2ddd6), fg: Color(hex: 0x2d2b2b), hi: Color(hex: 0x141312),
    dim: Color(hex: 0x6e6a66), acc: Color(hex: 0x8a5d12), accbg: Color(hex: 0xf6ead6),
    ok: Color(hex: 0x3f6b2f), okbg: Color(hex: 0xe6efe0), err: Color(hex: 0xa33a2b),
    errbg: Color(hex: 0xf6e2dd), blue: Color(hex: 0x3654c9), sel: Color(hex: 0xece7df),
    sidebar: Color(hex: 0xe8e4de), toolbar: Color(hex: 0xf6f4f1),
    overlay: Color.black.opacity(0.22), isDark: false)

  /// The colour of a tone; the text always says the same.
  public func color(_ tone: Tone?) -> Color {
    switch tone {
    case .ok?: ok
    case .warn?: acc
    case .bad?: err
    case .dim?: dim
    default: fg
    }
  }

  /// The colour of a step, part or proof state word.
  public func color(state: String?) -> Color {
    switch state {
    case "ok", "done", "read": ok
    case "warn", "now", "sent": acc
    case "down", "failed", "bad": err
    default: dim
    }
  }
}

extension Color {
  init(hex: UInt32) {
    self.init(
      .sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255,
      blue: Double(hex & 0xff) / 255, opacity: 1)
  }
}

private struct ThemeKey: EnvironmentKey {
  static let defaultValue = Theme.dark
}

private struct SnapshotKey: EnvironmentKey {
  static let defaultValue = false
}

extension EnvironmentValues {
  public var theme: Theme {
    get { self[ThemeKey.self] }
    set { self[ThemeKey.self] = newValue }
  }
  /// True while the snapshot tool renders: scroll views and text inputs draw as static views.
  public var isSnapshot: Bool {
    get { self[SnapshotKey.self] }
    set { self[SnapshotKey.self] = newValue }
  }
}

/// Picks the theme from the system appearance (or the snapshot's colour scheme).
struct Themed<Content: View>: View {
  @Environment(\.colorScheme) private var scheme
  let content: Content
  var body: some View {
    let theme = scheme == .dark ? Theme.dark : Theme.light
    content.environment(\.theme, theme).foregroundStyle(theme.fg).tint(theme.acc)
  }
}

/// A glyph for a tone, so colour is never the only signal. Nil when the text already starts with
/// one.
func toneGlyph(_ tone: Tone?, text: String) -> String? {
  let glyphs: Set<Character> = ["✓", "▲", "✗", "▸", "‖", "◌", "●", "○", "?"]
  if let first = text.first, glyphs.contains(first) { return nil }
  switch tone {
  case .warn?: return "▲"
  case .bad?: return "✗"
  default: return nil
  }
}

enum Fonts {
  static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
    .system(size: size, weight: weight, design: .monospaced)
  }
}

/// Money as the design shows it: `$4.10`.
func usd(_ value: Double?) -> String {
  guard let value else { return "$?" }
  return String(format: "$%.2f", value)
}

/// An epoch-milliseconds time as `HH:mm`, local.
func clock(_ ms: Double?) -> String {
  guard let ms else { return "" }
  let date = Date(timeIntervalSince1970: ms / 1000)
  let f = DateFormatter()
  f.dateFormat = "HH:mm"
  return f.string(from: date)
}

func shortCount(_ n: Double?) -> String {
  guard let n else { return "?" }
  if n >= 1_000_000 { return String(format: "%.1fM", n / 1_000_000) }
  if n >= 1000 { return String(format: "%.0fk", n / 1000) }
  return String(format: "%.0f", n)
}
