import DipoKit
import Foundation
import Observation

/// An action waiting for the maintainer's text or confirmation in a sheet.
public struct PendingAction: Identifiable, Equatable {
  public let id = UUID()
  public var action: DipoAction
  public var story: String?
  public var text: String = ""
  /// True for an action with `confirm: true` and no text: the sheet only asks to go ahead.
  public var confirmOnly: Bool

  public init(action: DipoAction, story: String?, text: String = "", confirmOnly: Bool) {
    self.action = action
    self.story = story
    self.text = text
    self.confirmOnly = confirmOnly
  }
}

/// The window's own state: overlays, typed text and choices. Nothing here is a fact about dipo.
@MainActor
@Observable
public final class AppUI {
  public var paletteOpen = false
  public var paletteQuery = ""
  public var paletteIndex = 0
  public var officesOpen = false
  public var chatOpen = false
  public var sheet: PendingAction?
  /// Per ask: the chosen option's index, or -1 for "type your own answer".
  public var answerChoice: [String: Int] = [:]
  public var answerText: [String: String] = [:]
  public var steerText: [String: String] = [:]
  public var showLogs: Set<String> = []
  public var moreOpen: Set<String> = []
  public var laterOpen = false

  public init() {}

  public func closeOverlays() -> Bool {
    if sheet != nil {
      sheet = nil
      return true
    }
    if paletteOpen {
      paletteOpen = false
      return true
    }
    if officesOpen {
      officesOpen = false
      return true
    }
    if chatOpen {
      chatOpen = false
      return true
    }
    return false
  }
}

/// Commands that only read: an action naming one opens its place instead of running it.
enum ReadCommand {
  static func place(for argv: [String]) -> Place? {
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

@MainActor
enum ActionRunner {
  /// What pressing an action's button or key does: open a read, ask for text, ask to confirm, or
  /// run it.
  static func trigger(_ action: DipoAction, story: String?, session: DipoSession, ui: AppUI) {
    if let place = ReadCommand.place(for: action.argv) {
      session.place = place
      return
    }
    if action.needsText {
      ui.sheet = PendingAction(action: action, story: story, confirmOnly: false)
      return
    }
    if action.needsConfirm {
      ui.sheet = PendingAction(action: action, story: story, confirmOnly: true)
      return
    }
    Task { await session.perform(action) }
  }
}
