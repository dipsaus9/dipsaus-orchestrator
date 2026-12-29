import Foundation

// Every JSON shape the app reads, as docs/design/dipo-v3/cli-json.md specifies it. The engine
// computes every value; these types only carry it. Fields are optional where the contract allows a
// null or where an older binary may not print them yet: a missing value shows as unknown.

// MARK: Shared pieces

public struct Tone: OpenString {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
  public static let ok: Tone = "ok"
  public static let warn: Tone = "warn"
  public static let bad: Tone = "bad"
  public static let dim: Tone = "dim"
  public static let plain: Tone = "plain"
}

/// A fact with its tone: `{ "text": "…", "tone": "ok" }`.
public struct ToneText: Decodable, Sendable, Equatable {
  public var text: String
  public var tone: Tone?
}

/// Where the typed text goes: after a flag (`--note`, `--text`) or at the end of the argv
/// (`position: "end"`). `required` says the action cannot run without it.
public struct ActionText: Decodable, Sendable, Equatable {
  public var flag: String?
  public var position: String?
  public var required: Bool?

  public init(flag: String? = nil, position: String? = nil, required: Bool? = nil) {
    self.flag = flag
    self.position = position
    self.required = required
  }

  /// True when the text has a place in the argv: after a flag, or at the end.
  public var hasPlace: Bool { flag != nil || position == "end" }
}

/// One choice of an action (`--budget +25%`): the label and detail to show, the value to send.
public struct ChoiceOption: Decodable, Sendable, Equatable {
  public var label: String
  public var detail: String?
  public var value: String
  /// True when the data marks this option as the one to start with (`suggested` or `default`).
  public var suggested: Bool?

  private enum CodingKeys: String, CodingKey { case label, detail, value, suggested, isDefault = "default" }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    label = try c.decode(String.self, forKey: .label)
    detail = try? c.decodeIfPresent(String.self, forKey: .detail)
    value = try c.decode(String.self, forKey: .value)
    let marked = (try? c.decodeIfPresent(Bool.self, forKey: .suggested)) ?? nil
    let isDefault = (try? c.decodeIfPresent(Bool.self, forKey: .isDefault)) ?? nil
    suggested = marked ?? isDefault
  }
}

extension ActionChoice {
  /// The value the sheet starts with: only one the data marks; else none, so nothing is chosen
  /// for the maintainer.
  public var startValue: String? { options.first { $0.suggested == true }?.value }
}

/// A fixed set of values for one flag, as the top-up's `--budget` offers them.
public struct ActionChoice: Decodable, Sendable, Equatable {
  public var flag: String
  @Lossy public var options: [ChoiceOption]

  public init(flag: String, options: [ChoiceOption]) {
    self.flag = flag
    self._options = Lossy(wrappedValue: options)
  }
}

/// An action: the whole argv the app runs, `--office` and `--yes` included where the CLI needs them.
/// An action with an empty argv does not decode, so a list drops it.
public struct DipoAction: Decodable, Sendable, Equatable, Identifiable {
  public var key: String?
  public var label: String
  public var primary: Bool?
  public var argv: [String]
  public var text: ActionText?
  public var choice: ActionChoice?
  /// True when the app shows its own confirm sheet before it runs the action.
  public var confirm: Bool?
  /// The existing desk fields (`cli`, `consequence`), and a doctor fix's line of text.
  public var cli: String?
  public var consequence: String?
  public var note: String?

  public var id: String { (key ?? "") + label + argv.joined(separator: " ") }
  /// True when the typed text has a place in the argv.
  public var needsText: Bool { text?.hasPlace ?? false }
  /// True when the action cannot run without typed text: `required`, or, from a binary that does
  /// not say, any text an action without a choice takes.
  public var textRequired: Bool {
    guard needsText else { return false }
    return text?.required ?? (choice == nil)
  }
  /// True when the action asks for text or a choice before it runs.
  public var needsInput: Bool { needsText || choice != nil }
  public var isPrimary: Bool { primary ?? false }
  public var needsConfirm: Bool { confirm ?? false }

  public init(
    key: String? = nil, label: String, primary: Bool? = nil, argv: [String],
    text: ActionText? = nil, choice: ActionChoice? = nil, confirm: Bool? = nil
  ) {
    self.key = key
    self.label = label
    self.primary = primary
    self.argv = argv
    self.text = text
    self.choice = choice
    self.confirm = confirm
  }

  private enum CodingKeys: String, CodingKey {
    case key, label, primary, argv, text, choice, cli, consequence, command, confirm
  }

  struct EmptyArgv: Error {}

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    argv = (try? c.decodeIfPresent([String].self, forKey: .argv)) ?? []
    guard !argv.isEmpty else { throw EmptyArgv() }
    key = try? c.decodeIfPresent(String.self, forKey: .key)
    cli = try? c.decodeIfPresent(String.self, forKey: .cli)
    // A doctor fix from an older binary carries its line as a string in `text`.
    note = try? c.decodeIfPresent(String.self, forKey: .text)
    text = try? c.decodeIfPresent(ActionText.self, forKey: .text)
    choice = try? c.decodeIfPresent(ActionChoice.self, forKey: .choice)
    let command = try? c.decodeIfPresent(String.self, forKey: .command)
    label =
      (try? c.decodeIfPresent(String.self, forKey: .label)) ?? note ?? cli ?? command ?? "Run"
    primary = try? c.decodeIfPresent(Bool.self, forKey: .primary)
    consequence = try? c.decodeIfPresent(String.self, forKey: .consequence)
    confirm = try? c.decodeIfPresent(Bool.self, forKey: .confirm)
  }

  /// The command line as the maintainer would type it.
  public var commandLine: String { ShellLine.render(argv) }
}

public struct Recommendation: Decodable, Sendable, Equatable {
  public var key: String?
  public var rule: String?
}

// MARK: dipo offices

public struct OfficesView: Decodable, Sendable, Equatable {
  public var at: Double?
  public var spendTodayAll: Double?
  @Lossy public var offices: [Office]
}

public struct Office: Decodable, Sendable, Equatable, Identifiable {
  public var id: String
  public var name: String
  public var path: String?
  public var forYou: Int?
  public var running: Int?
  public var spendToday: Double?
}

// MARK: dipo pulse

public struct DaemonState: OpenString {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
  public static let starting: DaemonState = "starting"
  public static let recovering: DaemonState = "recovering"
  public static let running: DaemonState = "running"
  public static let draining: DaemonState = "draining"
  public static let stopped: DaemonState = "stopped"
  public static let unresponsive: DaemonState = "unresponsive"

  /// True when no read can reach the daemon.
  public var isDown: Bool { self == .stopped || self == .unresponsive }
}

public struct Held: Decodable, Sendable, Equatable {
  public var count: Int?
  public var reason: String?
}

public struct Paused: Decodable, Sendable, Equatable {
  public var reason: String?
  public var until: Double?
}

public struct Pulse: Decodable, Sendable, Equatable {
  public var at: Double?
  public var office: String?
  public var daemon: DaemonState?
  public var forYou: Int?
  public var running: Int?
  public var held: Held?
  public var paused: Paused?
  public var spendToday: Double?
  public var calm: String?
  /// The later lane in one engine-built line: `{ "count": 4, "text": "4 when you have a moment · …" }`.
  public var later: LaterLine?
}

public struct LaterLine: Decodable, Sendable, Equatable {
  public var count: Int?
  public var text: String?
}

// MARK: dipo desk

public struct Lane: OpenString {
  public let rawValue: String
  public init(rawValue: String) { self.rawValue = rawValue }
  public static let blocks: Lane = "blocks"
  public static let ready: Lane = "ready"
  public static let later: Lane = "later"
}

public struct AskRow: Decodable, Sendable, Equatable {
  public var label: String
  public var text: String
  public var tone: Tone?
}

public struct AskOption: Decodable, Sendable, Equatable {
  public var label: String
  public var detail: String?
}

/// One desk item (`dipo desk --json` prints an array of them, in the engine's order).
public struct DeskItem: Decodable, Sendable, Equatable, Identifiable {
  public var itemKey: String?
  /// The story key (`key`) and the question id (`question`) the answer command needs.
  public var key: String?
  public var question: String?
  public var kind: String
  public var story: String?
  public var lane: Lane?
  public var laneText: String?
  public var since: String?
  public var sinceMs: Double?
  public var ask: String?
  public var why: String?
  public var detail: String?
  @Lossy public var rows: [AskRow]
  @Lossy public var options: [AskOption]
  public var recommended: Recommendation?
  @Lossy public var actions: [DipoAction]

  /// The stable key, or a fallback built from what the item carries.
  public var id: String { itemKey ?? "\(kind)|\(story ?? "")|\(since ?? "")" }
  /// The one line the card leads with; an older binary only has `detail`.
  public var headline: String { ask ?? detail ?? kind }
  /// The action an answer's text goes to: the first that takes text.
  public var textAction: DipoAction? { actions.first(where: \.needsText) }
}

/// The whole desk: decodes the array, and also an object with `items` for safety.
public struct Desk: Decodable, Sendable, Equatable {
  public var items: [DeskItem]

  public init(items: [DeskItem]) { self.items = items }

  public init(from decoder: Decoder) throws {
    if (try? decoder.unkeyedContainer()) != nil {
      items = try Lossy<DeskItem>(from: decoder).wrappedValue
      return
    }
    struct Wrapped: Decodable { @Lossy var items: [DeskItem] }
    items = try Wrapped(from: decoder).items
  }

  private var hasBlocking: Bool { items.contains { $0.lane == .blocks } }

  /// The asks that come one at a time, in the engine's order. The later lane is folded while
  /// something blocks; when nothing does, its asks take their turn too.
  public var focused: [DeskItem] { items.filter { $0.lane != .later || !hasBlocking } }
  /// The later asks folded into one line below the focused ones.
  public var folded: [DeskItem] { hasBlocking ? items.filter { $0.lane == .later } : [] }
}

// MARK: dipo board

public struct BoardCells: Decodable, Sendable, Equatable {
  public var build: ToneText?
  public var review: ToneText?
  public var ci: ToneText?
  public var merge: ToneText?
}

public struct WaitingOn: Decodable, Sendable, Equatable {
  public var who: String?
  public var text: String
  public var tone: Tone?
}

public struct FlightRow: Decodable, Sendable, Equatable, Identifiable {
  public var story: String
  public var title: String?
  public var cells: BoardCells?
  public var waitingOn: WaitingOn?
  public var id: String { story }
}

public struct StartRow: Decodable, Sendable, Equatable, Identifiable {
  public var story: String
  public var title: String?
  public var state: String?
  public var reason: String?
  /// The stories it waits for (`["DIPO-644"]`); a single string from an older binary is one.
  public var after: [String]
  public var actions: [DipoAction]
  public var id: String { story }

  private enum CodingKeys: String, CodingKey { case story, title, state, reason, after, actions }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    story = try c.decode(String.self, forKey: .story)
    title = try? c.decodeIfPresent(String.self, forKey: .title)
    state = try? c.decodeIfPresent(String.self, forKey: .state)
    reason = try? c.decodeIfPresent(String.self, forKey: .reason)
    if let list = try? c.decodeIfPresent([String].self, forKey: .after) {
      after = list
    } else if let one = try? c.decodeIfPresent(String.self, forKey: .after) {
      after = [one]
    } else {
      after = []
    }
    actions = (try? c.decode(Lossy<DipoAction>.self, forKey: .actions).wrappedValue) ?? []
  }
}

public struct Slots: Decodable, Sendable, Equatable {
  public var used: Int?
  public var total: Int?
  /// The free slots as the engine counts them.
  public var free: Int?
}

public struct Board: Decodable, Sendable, Equatable {
  public var at: Double?
  public var slots: Slots?
  public var held: Held?
  public var paused: Paused?
  @Lossy public var inFlight: [FlightRow]
  @Lossy public var ready: [StartRow]
  @Lossy public var notReady: [StartRow]
}

// MARK: dipo story

public struct TimelineStep: Decodable, Sendable, Equatable {
  public var step: String
  public var state: String?
  public var at: Double?
  public var ref: String?
}

public struct Proof: Decodable, Sendable, Equatable {
  public var kind: String?
  public var text: String?
  public var tone: Tone?
}

public struct Criterion: Decodable, Sendable, Equatable {
  public var n: Int?
  public var text: String
  public var proof: Proof?
}

public struct Capped: Decodable, Sendable, Equatable {
  public var used: Int?
  public var cap: Int?
  public var failed: Int?
  /// The engine's line for the tile (`not reviewed yet`), or nil.
  public var note: String?
}

public struct FixRounds: Decodable, Sendable, Equatable {
  public var count: Int?
  public var sources: [String: Int]?
}

public struct Budget: Decodable, Sendable, Equatable {
  public var share: Double?
  public var tokens: Double?
  public var tokenLimit: Double?
  public var minutes: Double?
  public var minuteCap: Double?
  public var turns: Double?
  public var turnCap: Double?
}

public struct Rounds: Decodable, Sendable, Equatable {
  public var loops: Capped?
  public var reviewRounds: Capped?
  public var fixRounds: FixRounds?
  public var ciAttempts: Capped?
  public var budget: Budget?
}

public struct Steer: Decodable, Sendable, Equatable {
  public var at: Double?
  public var text: String
  public var state: String?
}

public struct HistoryEntry: Decodable, Sendable, Equatable {
  public var at: Double?
  public var text: String
  public var actor: String?
}

public struct CostEntry: Decodable, Sendable, Equatable {
  public var role: String
  public var usd: Double?
  public var tokens: Double?
}

public struct LiveLine: Decodable, Sendable, Equatable {
  public var at: Double?
  public var text: String
  public var tone: Tone?
}

public struct PullRequest: Decodable, Sendable, Equatable {
  public var number: Int?
  public var url: String?
  public var state: String?
}

public struct StoryPage: Decodable, Sendable, Equatable {
  public var at: Double?
  public var story: String
  public var title: String?
  public var tier: String?
  public var milestone: String?
  public var role: String?
  public var lifecycle: String?
  public var storyLine: String?
  public var description: String?
  public var now: ToneText?
  @Lossy public var timeline: [TimelineStep]
  @Lossy public var criteria: [Criterion]
  public var rounds: Rounds?
  @Lossy public var steers: [Steer]
  @Lossy public var history: [HistoryEntry]
  @Lossy public var cost: [CostEntry]
  @Lossy public var live: [LiveLine]
  public var pr: PullRequest?
  public var diagnosis: Diagnosis?
  @Lossy public var actions: [DipoAction]

  /// The steer action (text at the end of the argv), if the story can be steered now.
  public var steerAction: DipoAction? { actions.first { $0.argv.first == "steer" } }
  /// Every action but the steer, which has its own box.
  public var buttonActions: [DipoAction] { actions.filter { $0.argv.first != "steer" } }
}

// MARK: dipo why

public struct Pattern: Decodable, Sendable, Equatable {
  public var name: String?
  public var text: String?
}

public struct Diagnosis: Decodable, Sendable, Equatable {
  public var at: Double?
  public var story: String?
  public var state: String?
  public var cause: String?
  public var rule: String?
  @Lossy public var checked: [String]
  public var pattern: Pattern?
  @Lossy public var tried: [String]
  public var recommended: Recommendation?
  @Lossy public var actions: [DipoAction]
}

// MARK: dipo daemon logs

public struct LogLine: Decodable, Sendable, Equatable {
  public var at: Double?
  public var level: String?
  public var text: String
}

public struct Logs: Decodable, Sendable, Equatable {
  public var at: Double?
  public var story: String?
  @Lossy public var lines: [LogLine]
}

// MARK: dipo briefing

public struct BriefMerged: Decodable, Sendable, Equatable {
  public var story: String
  public var title: String?
  public var by: String?
}

public struct BriefStopped: Decodable, Sendable, Equatable {
  public var story: String
  public var cause: String?
  public var resolved: String?
}

public struct BriefGroup: Decodable, Sendable, Equatable {
  public var title: String
  public var detail: String?
  public var count: Int?
  public var kind: String?
}

public struct Briefing: Decodable, Sendable, Equatable {
  public var at: Double?
  public var since: Double?
  @Lossy public var merged: [BriefMerged]
  @Lossy public var stopped: [BriefStopped]
  @Lossy public var byRule: [String]
  public var spent: Double?
  @Lossy public var groups: [BriefGroup]
  @Lossy public var order: [Int]
  public var orderReason: String?

  /// The groups in the engine's suggested order; groups the order leaves out follow.
  public var orderedGroups: [BriefGroup] {
    let picked = order.filter { groups.indices.contains($0) }
    let rest = groups.indices.filter { !picked.contains($0) }
    return (picked + rest).map { groups[$0] }
  }
}

// MARK: dipo doctor

public struct HealthPart: Decodable, Sendable, Equatable {
  public var name: String
  public var state: String?
  public var word: String?
  public var text: String?
  /// The fix as an action; a fix without an argv does not decode.
  public var fix: DipoAction?
  /// The fix's line when it has no command to run.
  public var fixText: String?

  private enum CodingKeys: String, CodingKey { case name, state, word, text, fix }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    name = try c.decode(String.self, forKey: .name)
    state = try? c.decodeIfPresent(String.self, forKey: .state)
    word = try? c.decodeIfPresent(String.self, forKey: .word)
    text = try? c.decodeIfPresent(String.self, forKey: .text)
    fix = try? c.decodeIfPresent(DipoAction.self, forKey: .fix)
    struct Line: Decodable { var text: String?; var label: String? }
    let line = try? c.decodeIfPresent(Line.self, forKey: .fix)
    fixText = fix?.note ?? line?.text ?? line?.label
  }
}

public struct Doctor: Decodable, Sendable, Equatable {
  public var at: Double?
  public var worst: String?
  @Lossy public var parts: [HealthPart]

  public func part(_ name: String) -> HealthPart? { parts.first { $0.name == name } }
}

// MARK: dipo insights

public struct StageRow: Decodable, Sendable, Equatable {
  public var story: String
  /// Milliseconds per stage; a stage the story did not pass through is null.
  public var ms: [String: Double?]?
}

public struct LabelCount: Decodable, Sendable, Equatable {
  public var label: String?
  public var name: String?
  public var count: Int?
  public var title: String { label ?? name ?? "" }
}

public struct Finding: Decodable, Sendable, Equatable {
  public var text: String
}

public struct Insights: Decodable, Sendable, Equatable {
  public var at: Double?
  public var days: Int?
  @Lossy public var stages: [StageRow]
  @Lossy public var rounds: [LabelCount]
  @Lossy public var patterns: [LabelCount]
  @Lossy public var findings: [Finding]
}

// MARK: dipo plan

public struct Milestone: Decodable, Sendable, Equatable {
  /// Nil for the stories with no milestone.
  public var id: String?
  public var title: String?
  public var done: Int?
  public var inFlight: Int?
  public var left: Int?
  @Lossy public var blockedBy: [String]
}

public struct RoleSummary: Decodable, Sendable, Equatable {
  public var name: String
  public var purpose: String?
  public var done: Int?
  public var parked: Int?
}

public struct Rule: Decodable, Sendable, Equatable {
  public var text: String
}

public struct Plan: Decodable, Sendable, Equatable {
  public var at: Double?
  @Lossy public var milestones: [Milestone]
  @Lossy public var roles: [RoleSummary]
  @Lossy public var rules: [Rule]
}

/// What a finished action printed.
public struct ActionOutcome: Sendable, Equatable {
  public var argv: [String]
  public var message: String
}
