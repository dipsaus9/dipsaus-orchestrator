import Foundation
import Testing

@testable import DipoKit

/// The package root (apps/mac), from this file's place.
let packageRoot = URL(fileURLWithPath: #filePath)
  .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

/// Decodes one fixture by its name, as the app would for the command it answers.
func decodeFixture(named name: String, data: Data) throws {
  if DipoJSON.errorEnvelope(in: data) != nil { return }
  let decoder = DipoJSON.decoder()
  switch name {
  case "offices": _ = try decoder.decode(OfficesView.self, from: data)
  case "pulse": _ = try decoder.decode(Pulse.self, from: data)
  case "desk": _ = try decoder.decode(Desk.self, from: data)
  case "board": _ = try decoder.decode(Board.self, from: data)
  case "briefing": _ = try decoder.decode(Briefing.self, from: data)
  case "doctor": _ = try decoder.decode(Doctor.self, from: data)
  case "insights": _ = try decoder.decode(Insights.self, from: data)
  case "plan": _ = try decoder.decode(Plan.self, from: data)
  case _ where name.hasPrefix("story"): _ = try decoder.decode(StoryPage.self, from: data)
  case _ where name.hasPrefix("why"): _ = try decoder.decode(Diagnosis.self, from: data)
  case _ where name.hasPrefix("daemon-logs") || name == "logs":
    _ = try decoder.decode(Logs.self, from: data)
  default:
    Issue.record("no decoder for fixture \(name)")
  }
}

func jsonFiles(under dir: URL) -> [URL] {
  guard let walker = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: nil)
  else { return [] }
  return walker.compactMap { $0 as? URL }.filter { $0.pathExtension == "json" }
}

@Suite struct FixtureDecoding {
  @Test func everyAppFixtureDecodes() throws {
    let files = jsonFiles(under: packageRoot.appendingPathComponent("Fixtures"))
    #expect(files.count > 30)
    for file in files {
      let name = file.deletingPathExtension().lastPathComponent
      do {
        try decodeFixture(named: name, data: try Data(contentsOf: file))
      } catch {
        Issue.record("\(file.path): \(error)")
      }
    }
  }

  /// The CLI's golden fixtures (packages/cli/test/fixtures/app/<command>.json), once they exist.
  @Test func everyGoldenCLIFixtureDecodes() throws {
    let dir = packageRoot.deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("packages/cli/test/fixtures/app")
    for file in jsonFiles(under: dir) {
      let name = file.deletingPathExtension().lastPathComponent
      do {
        try decodeFixture(named: name, data: try Data(contentsOf: file))
      } catch {
        Issue.record("\(file.path): \(error)")
      }
    }
  }

  @Test func theSampleDeskMatchesTheFrames() throws {
    let data = try Data(contentsOf: packageRoot.appendingPathComponent("Fixtures/desk.json"))
    let desk = try JSONDecoder().decode(Desk.self, from: data)
    #expect(desk.focused.map(\.story) == ["DIPO-641", "DIPO-643", "DIPO-648"])
    #expect(desk.folded.count == 4)
    let merge = try #require(desk.items.first)
    #expect(merge.itemKey == "MERGE:DIPO-641")
    #expect(merge.headline == "Approve the wording of ADR 0029?")
    #expect(merge.actions.map(\.key) == ["d", "A", "B"])
    #expect(merge.actions[2].text?.flag == "--note")
    let answer = desk.items[1]
    #expect(answer.question == "q_01JCOSTPERRUN")
    #expect(answer.options.map(\.label) == ["Per run", "Split by role"])
    #expect(answer.textAction?.text?.flag == "--text")
  }
}

@Suite struct Tolerance {
  @Test func unknownFieldsAreIgnoredAndMissingOnesAreNil() throws {
    let json = #"{"at": 1, "office": "x", "daemon": "running", "brandNew": {"a": 1}}"#
    let pulse = try JSONDecoder().decode(Pulse.self, from: Data(json.utf8))
    #expect(pulse.office == "x")
    #expect(pulse.forYou == nil)
    #expect(pulse.held == nil)
    #expect(pulse.spendToday == nil)
  }

  @Test func anOpenEnumKeepsAValueItHasNeverSeen() throws {
    let json = #"{"daemon": "hibernating"}"#
    let pulse = try JSONDecoder().decode(Pulse.self, from: Data(json.utf8))
    #expect(pulse.daemon?.rawValue == "hibernating")
    #expect(pulse.daemon?.isDown == false)
    let row = try JSONDecoder().decode(
      AskRow.self, from: Data(#"{"label":"a","text":"b","tone":"sparkly"}"#.utf8))
    #expect(row.tone?.rawValue == "sparkly")
  }

  @Test func aBadElementDropsOnlyItselfAndAMissingListIsEmpty() throws {
    let json = #"""
      {"inFlight": [ {"story": "DIPO-1"}, {"title": "no story"}, 7, {"story": "DIPO-2"} ]}
      """#
    let board = try JSONDecoder().decode(Board.self, from: Data(json.utf8))
    #expect(board.inFlight.map(\.story) == ["DIPO-1", "DIPO-2"])
    #expect(board.ready.isEmpty)
    #expect(board.notReady.isEmpty)
  }

  @Test func anOlderDeskItemWithoutTheNewFieldsStillShows() throws {
    let json = #"""
      [ { "kind": "MERGE", "story": "DIPO-9", "detail": "merge waits", "since": "2026-12-29T09:00:00Z",
          "blocks": [], "actions": [ { "command": "approve", "cli": "dipo approve DIPO-9" } ] } ]
      """#
    let desk = try JSONDecoder().decode(Desk.self, from: Data(json.utf8))
    let item = try #require(desk.items.first)
    #expect(item.headline == "merge waits")
    #expect(item.lane == nil)
    #expect(desk.focused.count == 1)
    #expect(item.actions.first?.label == "dipo approve DIPO-9")
    #expect(item.actions.first?.argv == [])
  }

  @Test func aDeskObjectWithItemsDecodesToo() throws {
    let desk = try JSONDecoder().decode(
      Desk.self, from: Data(#"{"items":[{"kind":"NOTICE"}]}"#.utf8))
    #expect(desk.items.map(\.kind) == ["NOTICE"])
  }

  @Test func briefingGroupsFollowTheEnginesOrder() throws {
    let json = #"""
      {"groups": [{"title":"a"},{"title":"b"},{"title":"c"}], "order": [2, 0, 9]}
      """#
    let b = try JSONDecoder().decode(Briefing.self, from: Data(json.utf8))
    #expect(b.orderedGroups.map(\.title) == ["c", "a", "b"])
  }
}

@Suite struct Errors {
  @Test func theErrorObjectWinsOverTheExitCode() throws {
    let body = #"{"error":{"code":"daemon.stopped","message":"The daemon is stopped."}}"#
    for code: Int32 in [0, 1, 3] {
      let result = ProcessResult(stdout: Data(body.utf8), exitCode: code)
      #expect(throws: DipoError.command(code: "daemon.stopped", message: "The daemon is stopped."))
      {
        _ = try DipoClient.decode(Pulse.self, from: result)
      }
    }
    let error = DipoError.command(code: "daemon.stopped", message: "x")
    #expect(error.isDaemonStopped)
  }

  @Test func anExistingCommandsErrorOnStderrIsShownAsItsMessage() throws {
    let result = ProcessResult(
      stdout: Data(), stderr: Data("dipo: no office here\n".utf8), exitCode: 1)
    #expect(throws: DipoError.command(code: nil, message: "dipo: no office here")) {
      _ = try DipoClient.decode(Desk.self, from: result)
    }
  }

  @Test func unreadableOutputOnSuccessIsADecodingError() throws {
    let result = ProcessResult(stdout: Data("not json".utf8), exitCode: 0)
    do {
      _ = try DipoClient.decode(Pulse.self, from: result)
      Issue.record("expected a throw")
    } catch let error as DipoError {
      if case .decoding = error {} else { Issue.record("wrong error \(error)") }
    }
  }
}
