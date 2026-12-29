import Foundation
import Observation

/// A place in the window.
public enum Place: Hashable, Sendable {
  case desk, board, shape, plan, insights, health, briefing
  case story(String)

  /// ⌘1 to ⌘6, in the sidebar's order.
  public static let numbered: [Place] = [.desk, .board, .shape, .plan, .insights, .health]

  public var title: String {
    switch self {
    case .desk: "Desk"
    case .board: "Board"
    case .shape: "Shape"
    case .plan: "Plan"
    case .insights: "Insights"
    case .health: "Health"
    case .briefing: "Briefing"
    case .story(let id): id
    }
  }
}

/// Everything the app knows of one office, read through the CLI. Views draw it; nothing here
/// computes a count, order or cause (0030).
@MainActor
@Observable
public final class DipoSession {
  public let client: DipoClient
  public let defaults: UserDefaults

  /// The office every office command names with `--office`.
  public private(set) var officeId: String?
  public var place: Place = .desk {
    didSet { if place != oldValue { placeChanged(from: oldValue) } }
  }
  public var deskFocus = DeskFocus()

  public let offices: PlaceStore<OfficesView>
  public let pulse: PlaceStore<Pulse>
  public let desk: PlaceStore<Desk>
  public let board: PlaceStore<Board>
  public let doctor: PlaceStore<Doctor>
  public let plan: PlaceStore<Plan>
  public let insights: PlaceStore<Insights>
  public let briefing: PlaceStore<Briefing>
  @ObservationIgnored private var storyStores: [String: PlaceStore<StoryPage>] = [:]
  @ObservationIgnored private var logStores: [String: PlaceStore<Logs>] = [:]

  /// Commands running now, by their command line; their buttons show that they run.
  public private(set) var running: Set<String> = []
  /// The last action's own message, or the failed command's message.
  public private(set) var lastOutcome: ActionOutcome?
  public private(set) var lastFailure: (argv: [String], error: DipoError)?
  public private(set) var actionCount = 0

  public var pinned: [String] {
    didSet { defaults.set(pinned, forKey: "pinnedStories") }
  }

  /// When the maintainer last looked at the briefing; `briefing --since` gets it.
  public var briefingSince: String {
    if let last = defaults.object(forKey: "briefingLastLooked") as? Double {
      return String(Int(last))
    }
    return "9h"
  }

  public init(client: DipoClient, defaults: UserDefaults = .standard, pinned: [String]? = nil) {
    self.client = client
    self.defaults = defaults
    self.pinned = pinned ?? (defaults.stringArray(forKey: "pinnedStories") ?? [])
    var me: DipoSession?
    func make<T: Decodable & Sendable & Equatable>(
      _ interval: Duration, _ words: @escaping @MainActor () -> [String]
    ) -> PlaceStore<T> {
      PlaceStore<T>(interval: interval, command: words) {
        guard let session = me else { throw CancellationError() }
        return try await session.client.read(T.self, words(), office: session.officeId)
      }
    }
    offices = make(.seconds(30)) { ["offices"] }
    pulse = make(.seconds(3)) { ["pulse"] }
    desk = make(.seconds(3)) { ["desk"] }
    board = make(.seconds(3)) { ["board"] }
    doctor = make(.seconds(3)) { ["doctor"] }
    plan = make(.seconds(30)) { ["plan"] }
    insights = make(.seconds(60)) { ["insights", "--days", "30"] }
    briefing = make(.seconds(30)) { ["briefing", "--since", me?.briefingSince ?? "9h"] }
    me = self
  }

  // MARK: Offices

  /// Reads the offices and picks the saved one, else the first. With no office, office reads do
  /// not run and the window shows that no office is picked.
  public func bootstrap() async {
    await offices.refresh()
    let list = offices.value?.offices ?? []
    let saved = defaults.string(forKey: "officeId")
    let pick = list.first { $0.id == saved }?.id ?? list.first?.id
    if pick != officeId { officeId = pick }
    bootstrapped = true
    await doctor.refresh()
    guard officeId != nil else { return }
    await pulse.refresh()
    if !daemonDown {
      await desk.refresh()
      for id in pinned { await story(id).refresh() }
    }
  }

  /// True once the first read of the offices finished.
  public private(set) var bootstrapped = false
  /// True when the offices were read and none could be picked.
  public var noOffice: Bool { bootstrapped && officeId == nil }

  /// True while the window is on screen and not hidden, minimised or covered; set by the window.
  public var windowVisible = true

  /// Keeps the pulse current for as long as the app runs, so the menu bar count stays live:
  /// every 3 seconds while the window is visible, every 30 while it is not. With no office it
  /// reads the offices instead, until one appears.
  public func pollPulse() async {
    while !Task.isCancelled {
      if officeId == nil {
        await bootstrap()
      } else {
        await pulse.refresh()
      }
      // Without an office, the offices are read at most every 30 seconds.
      let wait: Duration = officeId != nil && windowVisible ? .seconds(3) : .seconds(30)
      do { try await Task.sleep(for: wait) } catch { return }
    }
  }

  /// What stays current off screen: the desk for the menu bar list (every 15 seconds while it is
  /// not on screen) and the offices list (every 30).
  public func pollBackground() async {
    var tick = 0
    while !Task.isCancelled {
      do { try await Task.sleep(for: .seconds(15)) } catch { return }
      tick += 1
      if officeId != nil, !(windowVisible && place == .desk), !daemonDown { await desk.refresh() }
      if tick % 2 == 0 { await offices.refresh() }
    }
  }

  public func selectOffice(_ id: String) async {
    guard id != officeId else { return }
    officeId = id
    defaults.set(id, forKey: "officeId")
    for store in officeStores { store.clear() }
    storyStores = [:]
    logStores = [:]
    deskFocus = DeskFocus()
    await refreshPlace(force: true)
  }

  public var currentOffice: Office? {
    offices.value?.offices.first { $0.id == officeId }
  }

  private var officeStores: [any ClearableStore] { [pulse, desk, board, plan, insights, briefing] }

  // MARK: Stories

  public func story(_ id: String) -> PlaceStore<StoryPage> {
    if let store = storyStores[id] { return store }
    let store = PlaceStore<StoryPage>(interval: .seconds(3), command: { ["story", id] }) {
      [weak self] in
      guard let self else { throw CancellationError() }
      return try await self.client.read(StoryPage.self, ["story", id], office: self.officeId)
    }
    storyStores[id] = store
    return store
  }

  /// The log around a story's stop: read when asked for, never polled.
  public func logs(_ id: String) -> PlaceStore<Logs> {
    if let store = logStores[id] { return store }
    let words = ["daemon", "logs", "--story", id, "--around-stop"]
    let store = PlaceStore<Logs>(interval: .seconds(30), command: { words }) { [weak self] in
      guard let self else { throw CancellationError() }
      return try await self.client.read(Logs.self, words, office: self.officeId)
    }
    logStores[id] = store
    return store
  }

  public func togglePin(_ id: String) {
    if let i = pinned.firstIndex(of: id) { pinned.remove(at: i) } else { pinned.append(id) }
  }

  // MARK: Polling

  /// True when the daemon cannot answer office reads; the window shows the stopped state.
  public var daemonDown: Bool {
    if let state = pulse.value?.daemon, state.isDown { return true }
    return pulse.error?.isDaemonStopped ?? false
  }

  public var updating: Bool { pulse.value?.daemon == .draining }

  /// The stores the place on screen needs. The pulse is not among them: it polls for the whole app.
  public func stores(for place: Place) -> [any PollingStore] {
    if daemonDown { return [doctor] }
    if officeId == nil { return place == .health ? [doctor] : [] }
    switch place {
    case .desk: return [desk]
    case .board: return [board]
    case .shape: return []
    case .plan: return [plan]
    case .insights: return [insights]
    case .health: return [doctor]
    case .briefing: return [briefing]
    case .story(let id): return [story(id)]
    }
  }

  /// Keeps the place on screen current until the calling task is cancelled (the window's task
  /// restarts it when the place, the office, the daemon's state or the window's visibility
  /// changes, and does not run it while the window is hidden). Each store polls at its own
  /// interval.
  public func pollPlace() async {
    let place = self.place
    let down = daemonDown
    var started: [Task<Void, Never>] = []
    for store in stores(for: place) {
      started.append(Task { @MainActor in await store.poll() })
    }
    let tasks = started
    // The daemon going down or coming back changes what the place needs: return then, so the
    // window's task starts again with the right stores.
    await withTaskCancellationHandler {
      while !Task.isCancelled, self.daemonDown == down {
        do { try await Task.sleep(for: .seconds(1)) } catch { break }
      }
    } onCancel: {
      for task in tasks { task.cancel() }
    }
    for task in tasks { task.cancel() }
  }

  /// Reads the pulse and the place on screen once.
  public func refreshPlace(force: Bool = false) async {
    if officeId != nil { await pulse.refresh(force: force) }
    for store in stores(for: place) { await store.refresh(force: force) }
    deskFocus.reconcile(with: desk.value?.focused ?? [])
  }

  private func placeChanged(from old: Place) {
    if old == .briefing {
      defaults.set(Date().timeIntervalSince1970 * 1000, forKey: "briefingLastLooked")
    }
  }

  // MARK: Actions

  public func isRunning(_ argv: [String]) -> Bool { running.contains(ShellLine.render(argv)) }

  /// Runs an action with the typed text, then reads the place on screen again at once.
  @discardableResult
  public func perform(_ action: DipoAction, text: String? = nil, choice: String? = nil) async
    -> Bool
  {
    guard let argv = Argv.action(action, text: text, choice: choice) else {
      let missing = action.choice != nil && choice == nil ? "Choose an option first." : "Type the text first."
      lastFailure = (action.argv, .command(code: nil, message: missing))
      return false
    }
    return await perform(argv: argv)
  }

  @discardableResult
  public func perform(argv: [String]) async -> Bool {
    let line = ShellLine.render(argv)
    running.insert(line)
    defer {
      running.remove(line)
      actionCount += 1
    }
    do {
      lastOutcome = try await client.perform(argv)
      lastFailure = nil
      await refreshPlace(force: true)
      if place != .desk { await desk.refresh(force: true) }
      return true
    } catch let error as DipoError {
      lastFailure = (argv, error)
      await refreshPlace(force: true)
      return false
    } catch {
      lastFailure = (argv, .launch(error.localizedDescription))
      return false
    }
  }

  public func dismissMessage() {
    lastOutcome = nil
    lastFailure = nil
  }
}

/// A store the session can poll and refresh without knowing its value type.
@MainActor
public protocol PollingStore: AnyObject, Sendable {
  func poll() async
  func refresh(force: Bool) async
}

@MainActor
public protocol ClearableStore: AnyObject {
  func clear()
}

extension PlaceStore: PollingStore, ClearableStore {}
