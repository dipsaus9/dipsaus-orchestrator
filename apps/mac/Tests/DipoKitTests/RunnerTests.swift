import Foundation
import Testing

@testable import DipoKit

@Suite struct ArgvBuilding {
  @Test func officeCommandsGetTheOfficeAndJson() {
    #expect(Argv.read(["board"], office: "off_1") == ["board", "--office", "off_1", "--json"])
    #expect(
      Argv.read(["story", "DIPO-643"], office: "off_1")
        == ["story", "DIPO-643", "--office", "off_1", "--json"])
    // An office command without an office does not run: it is never sent without --office.
    #expect(Argv.read(["pulse"], office: nil) == nil)
    #expect(Argv.read(["board"], office: "") == nil)
  }

  @Test func nonOfficeCommandsTakeNoOffice() {
    #expect(Argv.read(["offices"], office: "off_1") == ["offices", "--json"])
    #expect(Argv.read(["doctor"], office: "off_1") == ["doctor", "--json"])
    #expect(
      Argv.read(["daemon", "logs", "--story", "DIPO-535"], office: "off_1")
        == ["daemon", "logs", "--story", "DIPO-535", "--json"])
  }

  @Test func anActionRunsItsArgvAsGiven() {
    let approve = DipoAction(
      key: "A", label: "Approve", argv: ["approve", "DIPO-641", "--office", "off_1"])
    #expect(Argv.action(approve, text: nil) == ["approve", "DIPO-641", "--office", "off_1"])
    #expect(Argv.action(approve, text: "ignored") == ["approve", "DIPO-641", "--office", "off_1"])
  }

  @Test func typedTextGoesAfterItsFlag() {
    let reject = DipoAction(
      key: "B", label: "Send back", argv: ["reject", "DIPO-641", "--yes", "--office", "off_1"],
      text: ActionText(flag: "--note"))
    #expect(
      Argv.action(reject, text: "  needs a fourth option \n")
        == ["reject", "DIPO-641", "--yes", "--office", "off_1", "--note", "needs a fourth option"])
  }

  @Test func onlyPositionEndPutsTextAtTheEnd() {
    let odd = DipoAction(label: "x", argv: ["steer", "DIPO-1"], text: ActionText(position: "start"))
    #expect(odd.needsText == false)
    #expect(Argv.action(odd, text: "hi") == ["steer", "DIPO-1"])
  }

  @Test func aChoiceGoesAfterItsFlagAndARequiredNoteAfterIt() {
    let topUp = DipoAction(
      key: "T", label: "Top up", argv: ["resume", "DIPO-1", "--office", "off_1", "--yes"],
      text: ActionText(flag: "--note", required: true),
      choice: ActionChoice(flag: "--budget", options: []), confirm: true)
    #expect(Argv.action(topUp, text: "go on", choice: nil) == nil)
    #expect(Argv.action(topUp, text: "", choice: "+25%") == nil)
    #expect(
      Argv.action(topUp, text: "go on", choice: "+25%")
        == ["resume", "DIPO-1", "--office", "off_1", "--yes", "--budget", "+25%", "--note", "go on"])
    var optional = topUp
    optional.text = ActionText(flag: "--note", required: false)
    #expect(
      Argv.action(optional, text: " ", choice: "+50%")
        == ["resume", "DIPO-1", "--office", "off_1", "--yes", "--budget", "+50%"])
  }

  @Test func typedTextGoesAtTheEndForAPositionalAction() {
    let steer = DipoAction(
      label: "Send steer", argv: ["steer", "DIPO-643", "--office", "off_1"],
      text: ActionText(position: "end"))
    #expect(
      Argv.action(steer, text: "use the run record")
        == ["steer", "DIPO-643", "--office", "off_1", "use the run record"])
  }

  @Test func anActionThatTakesTextDoesNotRunWithout() {
    let answer = DipoAction(label: "Send", argv: ["answer", "q1"], text: ActionText(flag: "--text"))
    #expect(Argv.action(answer, text: nil) == nil)
    #expect(Argv.action(answer, text: "   ") == nil)
  }

  @Test func onlyStartDipoMayStartTheDaemon() {
    #expect(Argv.environment(for: ["board", "--json"]) == ["DIPO_NO_DAEMON_START": "1"])
    #expect(Argv.environment(for: ["approve", "DIPO-1"]) == ["DIPO_NO_DAEMON_START": "1"])
    #expect(Argv.environment(for: ["daemon", "start"]) == [:])
  }

  @Test func theCommandLineQuotesWhatNeedsIt() {
    #expect(ShellLine.render(["steer", "DIPO-1", "say \"hi\""]) == #"dipo steer DIPO-1 'say "hi"'"#)
    #expect(ShellLine.render(["steer", "DIPO-1", "it's $HOME"]) == #"dipo steer DIPO-1 'it'\''s $HOME'"#)
    #expect(ShellLine.render(["idea", "#535 froze"]) == #"dipo idea '#535 froze'"#)
    #expect(ShellLine.render(["steer", "DIPO-1", ""]) == "dipo steer DIPO-1 ''")
    #expect(ShellLine.render(["resume", "DIPO-1", "--budget", "+25%"]) == "dipo resume DIPO-1 --budget +25%")
  }
}

@Suite struct FixtureRunnerTests {
  let fixtures = packageRoot.appendingPathComponent("Fixtures")

  @Test func namesComeFromTheLeadingWords() {
    #expect(FixtureCLIRunner.fixtureNames(["story", "DIPO-643", "--office", "o", "--json"]) == ["story-DIPO-643"])
    #expect(FixtureCLIRunner.fixtureNames(["briefing", "--since", "9h", "--json"]) == ["briefing"])
    #expect(
      FixtureCLIRunner.fixtureNames(["daemon", "logs", "--story", "DIPO-535", "--around-stop", "--json"])
        == ["daemon-logs-DIPO-535", "daemon-logs"])
  }

  @Test func aReadAnswersFromItsFile() async throws {
    let runner = FixtureCLIRunner(directory: fixtures)
    let client = DipoClient(runner: runner)
    let board = try await client.read(Board.self, ["board"], office: "off_x")
    #expect(board.inFlight.first?.story == "DIPO-642")
    #expect(runner.calls == [["board", "--office", "off_x", "--json"]])
    #expect(runner.environments.first?["DIPO_NO_DAEMON_START"] == "1")
  }

  @Test func aStateOverlayWinsOverTheRoot() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures, state: "clear"))
    let desk = try await client.read(Desk.self, ["desk"], office: "o")
    #expect(desk.items.isEmpty)
    let board = try await client.read(Board.self, ["board"], office: "o")
    #expect(board.inFlight.count == 5)
  }

  @Test func anOfficeOverlayAnswersForThatOffice() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures))
    let desk = try await client.read(Desk.self, ["desk"], office: "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C2P")
    #expect(desk.items.first?.kind == "PROFILE")
  }

  @Test func anErrorFileAnswersAsAFailure() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures, state: "daemon-stopped"))
    // A new command prints an error object on stdout.
    do {
      _ = try await client.read(Board.self, ["board"], office: "o")
      Issue.record("expected a failure")
    } catch let error as DipoError {
      #expect(error.isDaemonStopped)
    }
    // An existing command prints its error on stderr; the app shows that text.
    await #expect(
      throws: DipoError.command(
        code: nil, message: "dipo: the daemon is not running; start it with dipo daemon start")
    ) {
      _ = try await client.read(Desk.self, ["desk"], office: "o")
    }
  }

  @Test func aMissingReadFailsWithItsCommand() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures))
    do {
      _ = try await client.read(StoryPage.self, ["story", "DIPO-1"], office: "o")
      Issue.record("expected a failure")
    } catch let error as DipoError {
      #expect(error.code == "fixture.missing")
      #expect(error.message.contains("dipo story DIPO-1"))
    }
  }

  @Test func anActionSucceedsUnlessItsFileSaysOtherwise() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures))
    let outcome = try await client.perform(["approve", "DIPO-641", "--office", "o"])
    #expect(outcome.message.contains("dipo approve DIPO-641"))
    do {
      _ = try await client.perform(["ready", "DIPO-654", "--office", "o"])
      Issue.record("expected a failure")
    } catch let error as DipoError {
      #expect(error.message.contains("backlog PR #1050"))
    }
  }
}

/// The real runner against a stand-in `dipo` script: what it is given is what the app means.
@Suite struct ProcessRunnerTests {
  static func makeFakeDipo(_ body: String) throws -> URL {
    let base = ProcessInfo.processInfo.environment["DIPO_TMP"] ?? "/tmp"
    let dir = URL(fileURLWithPath: base).appendingPathComponent("dipo-mac-\(UUID().uuidString.prefix(8))")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let file = dir.appendingPathComponent("dipo")
    try ("#!/bin/sh\n" + body).write(to: file, atomically: true, encoding: .utf8)
    try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: file.path)
    return file
  }

  @Test func itRunsTheSetBinaryWithTheArgvAndTheNoStartVariable() async throws {
    let fake = try Self.makeFakeDipo(
      #"printf '{"at":1,"office":"%s","calm":"%s"}' "$*" "${DIPO_NO_DAEMON_START:-unset}""#)
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let path = fake.path
    let runner = ProcessCLIRunner(
      resolver: BinaryResolver(settingsPath: { path }, shellEnvironment: { ["PATH": "/usr/bin:/bin"] }))
    let client = DipoClient(runner: runner)
    let pulse = try await client.read(Pulse.self, ["pulse"], office: "off_1")
    #expect(pulse.office == "pulse --office off_1 --json")
    #expect(pulse.calm == "1")
  }

  @Test func startDipoRunsWithoutTheNoStartVariable() async throws {
    let fake = try Self.makeFakeDipo(#"echo "started ${DIPO_NO_DAEMON_START:-unset}""#)
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let path = fake.path
    let runner = ProcessCLIRunner(
      resolver: BinaryResolver(settingsPath: { path }, shellEnvironment: { ["PATH": "/usr/bin:/bin"] }))
    let outcome = try await DipoClient(runner: runner).perform(["daemon", "start"])
    #expect(outcome.message == "started unset")
  }

  @Test func aFailedActionShowsItsOwnMessage() async throws {
    let fake = try Self.makeFakeDipo("echo 'dipo: nothing waits on DIPO-1' >&2\nexit 1")
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let path = fake.path
    let runner = ProcessCLIRunner(
      resolver: BinaryResolver(settingsPath: { path }, shellEnvironment: { ["PATH": "/usr/bin:/bin"] }))
    await #expect(throws: DipoError.command(code: nil, message: "dipo: nothing waits on DIPO-1")) {
      _ = try await DipoClient(runner: runner).perform(["approve", "DIPO-1"])
    }
  }

  @Test func noBinaryIsReportedAsSuch() async throws {
    let runner = ProcessCLIRunner(
      resolver: BinaryResolver(settingsPath: { "/nonexistent/dipo" }, shellEnvironment: { ["PATH": "/nonexistent"] }))
    // ~/.local/bin/dipo may exist on this Mac; only check when it does not.
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    guard !FileManager.default.isExecutableFile(atPath: home + "/.local/bin/dipo"),
      !FileManager.default.isExecutableFile(atPath: "/opt/homebrew/bin/dipo"),
      !FileManager.default.isExecutableFile(atPath: "/usr/local/bin/dipo")
    else { return }
    await #expect(throws: DipoError.binaryNotFound) {
      _ = try await runner.run(["pulse", "--json"], environment: [:])
    }
  }
}

@Suite struct PlansAndKeys {
  @Test func aConfirmActionOpensTheSheetAndDoesNotRun() {
    let update = DipoAction(label: "Update", argv: ["update", "--yes"], confirm: true)
    #expect(ActionPlan.decide(update) == .confirm)
    let approve = DipoAction(key: "A", label: "Approve", argv: ["approve", "DIPO-1"])
    #expect(ActionPlan.decide(approve) == .run)
    // A doctor fix is always confirmed, also without `confirm` in the data.
    #expect(ActionPlan.decide(approve, forceConfirm: true) == .confirm)
  }

  @Test func textOrAChoiceAsksFirstAndAReadOpensItsPlace() {
    let reject = DipoAction(
      label: "Send back", argv: ["reject", "DIPO-1", "--yes"], text: ActionText(flag: "--note"),
      confirm: true)
    #expect(ActionPlan.decide(reject) == .ask)
    let read = DipoAction(key: "d", label: "Read", argv: ["story", "DIPO-641", "--office", "o"])
    #expect(ActionPlan.decide(read) == .open(.story("DIPO-641")))
  }

  @Test func singleLetterKeysWaitWhileTextHasTheFocus() {
    let approve = DipoAction(key: "A", label: "Approve", argv: ["approve", "DIPO-1"])
    let actions = [(approve, "DIPO-1")]
    #expect(ActionKeys.match("A", in: actions, textFocused: false, overlayOpen: false)?.1 == "DIPO-1")
    #expect(ActionKeys.match("A", in: actions, textFocused: true, overlayOpen: false) == nil)
    #expect(ActionKeys.match("A", in: actions, textFocused: false, overlayOpen: true) == nil)
    #expect(ActionKeys.match("a", in: actions, textFocused: false, overlayOpen: false) == nil)
  }

  @Test func anOfficeReadWithoutAnOfficeIsRefusedBeforeItRuns() async throws {
    let runner = FixtureCLIRunner(directory: packageRoot.appendingPathComponent("Fixtures"))
    await #expect(throws: DipoError.noOffice) {
      _ = try await DipoClient(runner: runner).read(Board.self, ["board"], office: nil)
    }
    #expect(runner.calls.isEmpty)
  }

  @Test func theLoginShellsEnvironmentParses() {
    let data = Data("motd line\n__DIPO_ENV__PATH=/a:/b\0HOME=/h\0EMPTY=\0X=a=b\0".utf8)
    let env = BinaryResolver.parseEnv(data, after: "__DIPO_ENV__")
    #expect(env == ["PATH": "/a:/b", "HOME": "/h", "EMPTY": "", "X": "a=b"])
    #expect(BinaryResolver.parseEnv(Data("no marker".utf8), after: "__DIPO_ENV__") == nil)
  }
}

@Suite struct ProcessDeadlines {
  @Test func theLoginEnvironmentIsAskedOnceAndUsedForEveryCommand() async throws {
    let fake = try ProcessRunnerTests.makeFakeDipo(#"printf '{"at":1,"office":"%s"}' "$FROM_LOGIN""#)
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let path = fake.path
    let asked = Counter()
    let resolver = BinaryResolver(
      settingsPath: { path },
      shellEnvironment: {
        asked.bump()
        return ["PATH": "/usr/bin:/bin", "FROM_LOGIN": "yes"]
      })
    let client = DipoClient(runner: ProcessCLIRunner(resolver: resolver))
    for _ in 0..<2 {
      let pulse = try await client.read(Pulse.self, ["pulse"], office: "off_1")
      #expect(pulse.office == "yes")
    }
    await resolver.reset()
    _ = try await client.read(Pulse.self, ["pulse"], office: "off_1")
    #expect(asked.value == 1)
  }

  @Test func aFailedLoginShellIsNotAskedAgain() async throws {
    let fake = try ProcessRunnerTests.makeFakeDipo(#"printf '{"at":1}'"#)
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let path = fake.path
    let asked = Counter()
    let resolver = BinaryResolver(settingsPath: { path }, shellEnvironment: { asked.bump(); return nil })
    let client = DipoClient(runner: ProcessCLIRunner(resolver: resolver))
    _ = try await client.read(Pulse.self, ["pulse"], office: "off_1")
    await resolver.reset()
    _ = try await client.read(Pulse.self, ["pulse"], office: "off_1")
    #expect(asked.value == 1)
  }

  @Test func aChildHoldingThePipeDoesNotHoldTheRead() throws {
    let fake = try ProcessRunnerTests.makeFakeDipo("sleep 20 &\nprintf 'done'")
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let started = Date()
    let result = try ProcessRunner.runBlocking(
      executable: fake.path, arguments: [], environment: ["PATH": "/usr/bin:/bin"], timeout: 10,
      drainDeadline: 1)
    #expect(result.stdoutText == "done")
    #expect(Date().timeIntervalSince(started) < 6)
  }

  @Test func aCommandPastItsTimeoutIsStopped() async throws {
    let fake = try ProcessRunnerTests.makeFakeDipo("trap '' TERM\nsleep 30")
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let path = fake.path
    var runner = ProcessCLIRunner(
      resolver: BinaryResolver(settingsPath: { path }, shellEnvironment: { ["PATH": "/usr/bin:/bin"] }))
    runner.readTimeout = 1
    let started = Date()
    await #expect(throws: DipoError.timedOut(["pulse", "--office", "off_1", "--json"])) {
      _ = try await DipoClient(runner: runner).read(Pulse.self, ["pulse"], office: "off_1")
    }
    #expect(Date().timeIntervalSince(started) < 10)
  }
}

final class Counter: @unchecked Sendable {
  private let lock = NSLock()
  private var n = 0
  func bump() { lock.withLock { n += 1 } }
  var value: Int { lock.withLock { n } }
}
