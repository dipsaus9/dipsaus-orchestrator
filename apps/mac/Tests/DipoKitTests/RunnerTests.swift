import Foundation
import Testing

@testable import DipoKit

@Suite struct ArgvBuilding {
  @Test func officeCommandsGetTheOfficeAndJson() {
    #expect(Argv.read(["board"], office: "off_1") == ["board", "--office", "off_1", "--json"])
    #expect(
      Argv.read(["story", "DIPO-643"], office: "off_1")
        == ["story", "DIPO-643", "--office", "off_1", "--json"])
    #expect(Argv.read(["pulse"], office: nil) == ["pulse", "--json"])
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
    #expect(ShellLine.render(["steer", "DIPO-1", "say \"hi\""]) == #"dipo steer DIPO-1 "say \"hi\"""#)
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
    let desk = try await client.read(Desk.self, ["desk"], office: nil)
    #expect(desk.items.isEmpty)
    let board = try await client.read(Board.self, ["board"], office: nil)
    #expect(board.inFlight.count == 5)
  }

  @Test func anOfficeOverlayAnswersForThatOffice() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures))
    let desk = try await client.read(Desk.self, ["desk"], office: "off_01JPRESENTAT10NS000000000")
    #expect(desk.items.first?.kind == "PROFILE")
  }

  @Test func anErrorFileAnswersAsAFailure() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures, state: "daemon-stopped"))
    await #expect(throws: DipoError.self) {
      _ = try await client.read(Desk.self, ["desk"], office: nil)
    }
    do {
      _ = try await client.read(Desk.self, ["desk"], office: nil)
    } catch let error as DipoError {
      #expect(error.isDaemonStopped)
    }
  }

  @Test func aMissingReadFailsWithItsCommand() async throws {
    let client = DipoClient(runner: FixtureCLIRunner(directory: fixtures))
    do {
      _ = try await client.read(StoryPage.self, ["story", "DIPO-1"], office: nil)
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
      resolver: BinaryResolver(settingsPath: { path }, shellPath: { "/usr/bin:/bin" }))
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
      resolver: BinaryResolver(settingsPath: { path }, shellPath: { "/usr/bin:/bin" }))
    let outcome = try await DipoClient(runner: runner).perform(["daemon", "start"])
    #expect(outcome.message == "started unset")
  }

  @Test func aFailedActionShowsItsOwnMessage() async throws {
    let fake = try Self.makeFakeDipo("echo 'dipo: nothing waits on DIPO-1' >&2\nexit 1")
    defer { try? FileManager.default.removeItem(at: fake.deletingLastPathComponent()) }
    let path = fake.path
    let runner = ProcessCLIRunner(
      resolver: BinaryResolver(settingsPath: { path }, shellPath: { "/usr/bin:/bin" }))
    await #expect(throws: DipoError.command(code: nil, message: "dipo: nothing waits on DIPO-1")) {
      _ = try await DipoClient(runner: runner).perform(["approve", "DIPO-1"])
    }
  }

  @Test func noBinaryIsReportedAsSuch() async throws {
    let runner = ProcessCLIRunner(
      resolver: BinaryResolver(settingsPath: { "/nonexistent/dipo" }, shellPath: { "/nonexistent" }))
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
