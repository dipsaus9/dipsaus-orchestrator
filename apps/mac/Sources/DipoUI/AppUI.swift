import DipoKit
import Foundation
import Observation

/// An action waiting for the maintainer's text, choice or confirmation in a sheet.
public struct PendingAction: Identifiable, Equatable {
  public let id = UUID()
  public var action: DipoAction
  public var story: String?
  public var text: String = ""
  /// The chosen option's value, for an action with a `choice`.
  public var choice: String?
  /// True when the sheet only asks to go ahead (no text, no choice).
  public var confirmOnly: Bool

  public init(
    action: DipoAction, story: String?, text: String = "", choice: String? = nil,
    confirmOnly: Bool
  ) {
    self.action = action
    self.story = story
    self.text = text
    self.choice = choice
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
  /// How many text fields and editors have the focus (0 or 1); single-letter keys wait while
  /// one has it.
  public var focusedInputs = 0

  public var textFocused: Bool { focusedInputs > 0 }
  public var overlayOpen: Bool { sheet != nil || paletteOpen }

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

@MainActor
enum ActionRunner {
  /// What pressing an action's button or key does, as `ActionPlan` decides it: open a read, ask
  /// for text or a choice, ask to confirm, or run. `forceConfirm` is for a doctor fix, which the
  /// app always confirms.
  static func trigger(
    _ action: DipoAction, story: String?, session: DipoSession, ui: AppUI,
    forceConfirm: Bool = false
  ) {
    switch ActionPlan.decide(action, forceConfirm: forceConfirm) {
    case .open(let place):
      session.place = place
    case .ask:
      ui.sheet = PendingAction(
        action: action, story: story, choice: action.choice?.options.first?.value,
        confirmOnly: false)
    case .confirm:
      ui.sheet = PendingAction(action: action, story: story, confirmOnly: true)
    case .run:
      Task { await session.perform(action) }
    }
  }
}
