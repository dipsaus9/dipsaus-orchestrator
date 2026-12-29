import Foundation
import Testing

@testable import DipoKit

private func item(_ key: String, lane: Lane = .blocks) -> DeskItem {
  let json = #"{"itemKey":"\#(key)","kind":"MERGE","lane":"\#(lane.rawValue)"}"#
  return try! JSONDecoder().decode(DeskItem.self, from: Data(json.utf8))
}

@Suite struct DeskFocusTests {
  @Test func arrowsMoveAndWrapAround() {
    let items = [item("a"), item("b"), item("c")]
    var focus = DeskFocus()
    #expect(focus.current(in: items)?.id == "a")
    focus.move(1, in: items)
    #expect(focus.current(in: items)?.id == "b")
    focus.move(1, in: items)
    focus.move(1, in: items)
    #expect(focus.current(in: items)?.id == "a")
    focus.move(-1, in: items)
    #expect(focus.current(in: items)?.id == "c")
  }

  @Test func theFocusedAskStaysInFocusWhenTheListChanges() {
    var focus = DeskFocus()
    focus.focus(1, in: [item("a"), item("b"), item("c")])
    focus.reconcile(with: [item("new"), item("a"), item("b"), item("c")])
    #expect(focus.current(in: [item("new"), item("a"), item("b"), item("c")])?.id == "b")
  }

  @Test func whenTheFocusedAskIsGoneTheNextTakesItsPlace() {
    var focus = DeskFocus()
    focus.focus(1, in: [item("a"), item("b"), item("c")])
    let after = [item("a"), item("c")]
    focus.reconcile(with: after)
    #expect(focus.current(in: after)?.id == "c")
    focus.reconcile(with: [item("a")])
    #expect(focus.current(in: [item("a")])?.id == "a")
    focus.reconcile(with: [])
    #expect(focus.current(in: []) == nil)
    focus.move(1, in: [])
    #expect(focus.index == 0)
  }

  @Test func theLaterLaneFoldsOnlyWhileSomethingBlocks() {
    let blocked = Desk(items: [item("a"), item("r", lane: .ready), item("l", lane: .later)])
    #expect(blocked.focused.map(\.id) == ["a", "r"])
    #expect(blocked.folded.map(\.id) == ["l"])
    let calm = Desk(items: [item("r", lane: .ready), item("l", lane: .later)])
    #expect(calm.focused.map(\.id) == ["r", "l"])
    #expect(calm.folded.isEmpty)
  }

  @Test func theJumpFieldReadsStoryNumbers() {
    #expect(JumpQuery.storyId("#535", knownIds: ["DIPO-641"]) == "DIPO-535")
    #expect(JumpQuery.storyId("535", knownIds: []) == "DIPO-535")
    #expect(JumpQuery.storyId("#14", knownIds: ["TALK-13"]) == "TALK-14")
    #expect(JumpQuery.storyId("dipo-12", knownIds: []) == "DIPO-12")
    #expect(JumpQuery.storyId("health", knownIds: []) == nil)
  }
}

/// A runner whose desk changes once an approve ran, like the real engine's.
private final class ChangingRunner: CLIRunner, @unchecked Sendable {
  private let lock = NSLock()
  private var approved = false
  private var _calls: [[String]] = []
  var calls: [[String]] { lock.withLock { _calls } }

  func run(_ argv: [String], environment: [String: String]) async throws -> ProcessResult {
    lock.withLock { _calls.append(argv) }
    let isApproved = lock.withLock { approved }
    switch argv.first {
    case "approve":
      lock.withLock { approved = true }
      return ProcessResult(stdout: Data("approved DIPO-641; auto-merge is on".utf8))
    case "reject":
      return ProcessResult(stdout: Data(), stderr: Data("dipo: nothing waits".utf8), exitCode: 1)
    case "desk":
      let body =
        isApproved
        ? #"[{"itemKey":"q","kind":"QUESTION","lane":"blocks"}]"#
        : #"[{"itemKey":"m","kind":"MERGE","lane":"blocks"},{"itemKey":"q","kind":"QUESTION","lane":"blocks"}]"#
      return ProcessResult(stdout: Data(body.utf8))
    case "pulse":
      return ProcessResult(stdout: Data(#"{"at":1,"forYou":\#(isApproved ? 1 : 2)}"#.utf8))
    case "offices":
      return ProcessResult(stdout: Data(#"{"offices":[{"id":"off_1","name":"one"}]}"#.utf8))
    default:
      return ProcessResult(stdout: Data(#"{"at":1}"#.utf8))
    }
  }
}

@MainActor
@Suite struct SessionTests {
  private func makeSession(_ runner: CLIRunner) -> DipoSession {
    let name = "dipo.tests.\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: name)!
    return DipoSession(client: DipoClient(runner: runner), defaults: defaults, pinned: [])
  }

  @Test func anActionReadsThePlaceAgainAtOnce() async throws {
    let runner = ChangingRunner()
    let session = makeSession(runner)
    await session.bootstrap()
    #expect(session.officeId == "off_1")
    #expect(session.desk.value?.items.count == 2)
    let before = session.desk.refreshCount
    let approve = DipoAction(key: "A", label: "Approve", argv: ["approve", "DIPO-641", "--office", "off_1"])
    let ok = await session.perform(approve)
    #expect(ok)
    #expect(session.lastOutcome?.message == "approved DIPO-641; auto-merge is on")
    #expect(session.desk.refreshCount > before)
    #expect(session.desk.value?.items.map(\.id) == ["q"])
    #expect(session.pulse.value?.forYou == 1)
    let approveIndex = try #require(runner.calls.firstIndex { $0.first == "approve" })
    #expect(runner.calls[(approveIndex + 1)...].contains { $0.first == "desk" })
    #expect(runner.calls.allSatisfy { $0.first != "approve" || !$0.contains("--json") })
  }

  @Test func theFocusMovesOnWhenTheFocusedAskIsDone() async throws {
    let session = makeSession(ChangingRunner())
    await session.bootstrap()
    session.deskFocus.focus(0, in: session.desk.value?.focused ?? [])
    #expect(session.deskFocus.current(in: session.desk.value?.focused ?? [])?.id == "m")
    await session.perform(DipoAction(label: "Approve", argv: ["approve", "DIPO-641"]))
    #expect(session.deskFocus.current(in: session.desk.value?.focused ?? [])?.id == "q")
  }

  @Test func aFailedActionKeepsTheCommandsMessage() async throws {
    let session = makeSession(ChangingRunner())
    await session.bootstrap()
    let reject = DipoAction(label: "Send back", argv: ["reject", "DIPO-641"], text: ActionText(flag: "--note"))
    #expect(await session.perform(reject, text: "") == false)
    #expect(session.lastFailure?.error.message == "Type the text first.")
    #expect(await session.perform(reject, text: "why") == false)
    #expect(session.lastFailure?.error.message == "dipo: nothing waits")
    #expect(session.lastFailure?.argv == ["reject", "DIPO-641", "--note", "why"])
  }

  @Test func theStoppedDaemonShowsFromAReadsError() async throws {
    let fixtures = packageRoot.appendingPathComponent("Fixtures")
    let session = makeSession(FixtureCLIRunner(directory: fixtures, state: "daemon-stopped"))
    await session.bootstrap()
    #expect(session.daemonDown)
    #expect(session.doctor.value?.part("daemon")?.fix?.argv == ["daemon", "start"])
  }

  @Test func switchingOfficesReadsTheNewOffice() async throws {
    let fixtures = packageRoot.appendingPathComponent("Fixtures")
    let session = makeSession(FixtureCLIRunner(directory: fixtures))
    await session.bootstrap()
    #expect(session.desk.value?.items.first?.kind == "MERGE")
    await session.selectOffice("off_01J9ZK5Q8W3V4X6Y7Z8A9B0C2P")
    #expect(session.desk.value?.items.first?.kind == "PROFILE")
    #expect(session.pulse.value?.office == "presentations")
  }

  @Test func pollingReadsAgainOnItsInterval() async throws {
    let runner = ChangingRunner()
    var count = 0
    let store = PlaceStore<Pulse>(interval: .milliseconds(20), command: { ["pulse"] }) {
      count += 1
      return try await DipoClient(runner: runner).read(Pulse.self, ["pulse"], office: "o")
    }
    let task = Task { await store.poll() }
    try await Task.sleep(for: .milliseconds(150))
    task.cancel()
    #expect(count >= 3)
    #expect(store.value?.forYou == 2)
  }
}

@MainActor
@Suite struct NoOfficeTests {
  @Test func withoutAnOfficeNoOfficeReadRuns() async throws {
    let runner = FixtureCLIRunner(
      directory: packageRoot.appendingPathComponent("Fixtures"), state: "no-office")
    let defaults = UserDefaults(suiteName: "dipo.tests.\(UUID().uuidString)")!
    let session = DipoSession(client: DipoClient(runner: runner), defaults: defaults, pinned: [])
    await session.bootstrap()
    #expect(session.noOffice)
    #expect(session.officeId == nil)
    await session.refreshPlace(force: true)
    #expect(runner.calls.allSatisfy { Argv.officeFree.contains($0.first ?? "") })
    #expect(session.stores(for: .board).isEmpty)
  }
}
