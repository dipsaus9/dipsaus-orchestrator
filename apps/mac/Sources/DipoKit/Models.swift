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

/// Where the typed text goes: after a flag (`--note`, `--text`) or at the end of the argv.
public struct ActionText: Decodable, Sendable, Equatable {
  public var flag: String?
  public var position: String?
}

/// An action: the whole argv the app runs, `--office` and `--yes` included where the CLI needs them.
public struct DipoAction: Decodable, Sendable, Equatable, Identifiable {
  public var key: String?
  public var label: String
  public var primary: Bool?
  public var argv: [String]
  public var text: ActionText?
  /// True when the app shows its own confirm sheet before it runs the action.
  public var confirm: Bool?
  /// The existing desk fields (`command`, `cli`, `consequence`), kept for display.
  public var cli: String?
  public var consequence: String?

  public var id: String { (key ?? "") + label + argv.joined(separator: " ") }
  public var needsText: Bool { text?.flag != nil || text?.position != nil }
  public var isPrimary: Bool { primary ?? false }
  public var needsConfirm: Bool { confirm ?? false }

  public init(
    key: String? = nil, label: String, primary: Bool? = nil, argv: [String],
    text: ActionText? = nil
  ) {
    self.key = key
    self.label = label
    self.primary = primary
    self.argv = argv
    self.text = text
  }

  private enum CodingKeys: String, CodingKey {
    case key, label, primary, argv, text, cli, consequence, command, confirm
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    key = try? c.decodeIfPresent(String.self, forKey: .key)
    argv = (try? c.decodeIfPresent([String].self, forKey: .argv)) ?? []
    cli = try? c.decodeIfPresent(String.self, forKey: .cli)
    let command = try? c.decodeIfPresent(String.self, forKey: .command)
    label =
      (try? c.decodeIfPresent(String.self, forKey: .label)) ?? cli ?? command ?? "Run"
    primary = try? c.decodeIfPresent(Bool.self, forKey: .primary)
    text = try? c.decodeIfPresent(ActionText.self, forKey: .text)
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
  public var after: String?
  @Lossy public var actions: [DipoAction]
  public var id: String { story }
}

public struct Slots: Decodable, Sendable, Equatable {
  public var used: Int
  public var total: Int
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

public struct HealthFix: Decodable, Sendable, Equatable {
  public var text: String?
  @Lossy public var argv: [String]
}

public struct HealthPart: Decodable, Sendable, Equatable {
  public var name: String
  public var state: String?
  public var word: String?
  public var text: String?
  public var fix: HealthFix?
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
  public var ms: [String: Double]?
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
  public var id: String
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
