import Foundation

/// What pressing an action's button or key does. Decided by code here, drawn by the views.
public enum ActionPlan: Equatable, Sendable {
  /// A read: open its place instead of running it.
  case open(Place)
  /// Ask for text or a choice (and confirm with the same sheet) before it runs.
  case ask
  /// Show the confirm sheet; run only after the maintainer confirms.
  case confirm
  /// Run at once.
  case run

  /// `forceConfirm` is for actions the app always confirms (a doctor fix).
  public static func decide(_ action: DipoAction, forceConfirm: Bool = false) -> ActionPlan {
    if let place = ReadCommand.place(for: action.argv) { return .open(place) }
    if action.needsInput { return .ask }
    if action.needsConfirm || forceConfirm { return .confirm }
    return .run
  }
}

/// Commands that only read: an action naming one opens its place instead of running it.
public enum ReadCommand {
  public static func place(for argv: [String]) -> Place? {
    guard let first = argv.first else { return nil }
    let positional = argv.dropFirst().first { !$0.hasPrefix("-") }
    switch first {
    case "story", "why": return positional.map(Place.story)
    case "desk": return .desk
    case "board": return .board
    case "doctor": return .health
    case "plan": return .plan
    case "insights": return .insights
    case "briefing": return .briefing
    default: return nil
    }
  }
}

/// Which action a single typed character reaches. Nothing while a text field or editor has the
/// focus or an overlay is open: a letter typed into a note must never approve or start anything.
public enum ActionKeys {
  public static func match<Context>(
    _ typed: String, in actions: [(DipoAction, Context)], textFocused: Bool, overlayOpen: Bool
  ) -> (DipoAction, Context)? {
    guard !textFocused, !overlayOpen, typed.count == 1 else { return nil }
    return actions.first { $0.0.key == typed }
  }
}

/// Whole numbers from the JSON's doubles, without trapping on NaN, infinity or overflow.
public func wholeNumber(_ value: Double?) -> Int? {
  guard let value, value.isFinite else { return nil }
  let clamped = min(max(value.rounded(.towardZero), -9.0e15), 9.0e15)
  return Int(exactly: clamped)
}
