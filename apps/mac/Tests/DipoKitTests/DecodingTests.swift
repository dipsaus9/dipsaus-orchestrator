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
  if (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["$printed"] != nil { return }
  func has(_ prefix: String) -> Bool { name == prefix || name.hasPrefix(prefix + "-") }
  switch name {
  case _ where has("offices"): _ = try decoder.decode(OfficesView.self, from: data)
  case _ where has("pulse"): _ = try decoder.decode(Pulse.self, from: data)
  case _ where has("desk"): _ = try decoder.decode(Desk.self, from: data)
  case _ where has("board"): _ = try decoder.decode(Board.self, from: data)
  case _ where has("briefing"): _ = try decoder.decode(Briefing.self, from: data)
  case _ where has("doctor"): _ = try decoder.decode(Doctor.self, from: data)
  case _ where has("insights"): _ = try decoder.decode(Insights.self, from: data)
  case _ where has("plan"): _ = try decoder.decode(Plan.self, from: data)
  case "error": Issue.record("error.json holds no error object")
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
        let data = try Data(contentsOf: file)
        try decodeFixture(named: name, data: data)
        try expectNothingDropped(named: name, data: data)
      } catch {
        Issue.record("\(file.path): \(error)")
      }
    }
  }

  /// The CLI's golden fixtures (packages/cli/test/fixtures/app/<command>.json), once they exist.
  @Test func everyGoldenCLIFixtureDecodes() throws {
    let repo = packageRoot.deletingLastPathComponent().deletingLastPathComponent()
    let override = ProcessInfo.processInfo.environment["DIPO_GOLDEN_FIXTURES"]
    let dir =
      override.map { URL(fileURLWithPath: $0) }
      ?? repo.appendingPathComponent("packages/cli/test/fixtures/app")
    let files = jsonFiles(under: dir)
    if FileManager.default.fileExists(atPath: dir.path) { #expect(!files.isEmpty) }
    for file in files {
      let name = file.deletingPathExtension().lastPathComponent
      do {
        let data = try Data(contentsOf: file)
        try decodeFixture(named: name, data: data)
        try expectNothingDropped(named: name, data: data)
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
    #expect(merge.itemKey?.hasPrefix(#"["MERGE","DIPO-641","sto_"#) == true)
    #expect(merge.headline == "Approve the wording of ADR 0029?")
    #expect(merge.actions.map(\.key) == ["d", "A", "B"])
    // Decision wording carries no recommendation, so no action is primary.
    #expect(merge.actions.allSatisfy { !$0.isPrimary })
    #expect(merge.actions[2].text?.flag == "--note")
    #expect(merge.actions[2].needsConfirm)
    let answer = desk.items[1]
    #expect(answer.question?.hasPrefix("qst_") == true)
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
    // An action without an argv cannot run, so it is dropped.
    #expect(item.actions.isEmpty)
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

@Suite struct ContractAdditions {
  @Test func everyActionWithYesAsksToConfirmInTheFixtures() throws {
    for file in jsonFiles(under: packageRoot.appendingPathComponent("Fixtures")) {
      let text = try String(contentsOf: file, encoding: .utf8)
      let yes = text.components(separatedBy: #""--yes""#).count - 1
      let confirms = text.components(separatedBy: #""confirm": true"#).count - 1
      #expect(yes == confirms, "\(file.lastPathComponent): \(yes) --yes, \(confirms) confirm")
    }
  }

  @Test func aChoiceAndARequiredNoteDecode() throws {
    let json = #"""
      { "key": "T", "label": "Top up", "argv": ["resume", "DIPO-1", "--office", "off_1", "--yes"],
        "text": { "flag": "--note", "required": true }, "confirm": true,
        "choice": { "flag": "--budget", "options": [
          { "label": "+25%", "detail": "250k tokens", "value": "+25%" }, { "label": "broken" } ] } }
      """#
    let action = try JSONDecoder().decode(DipoAction.self, from: Data(json.utf8))
    #expect(action.choice?.flag == "--budget")
    #expect(action.choice?.options.map(\.value) == ["+25%"])
    #expect(action.textRequired)
    #expect(action.needsInput)
  }

  @Test func aDoctorFixIsAnActionAndAnOlderFixStillShows() throws {
    let json = #"""
      { "parts": [
        { "name": "daemon", "state": "warn", "word": "update", "text": "behind",
          "fix": { "text": "Update waits until no box runs", "argv": ["update", "--yes"] } },
        { "name": "machine", "state": "warn", "fix": { "text": "Starts above 4 boxes wait", "argv": [] } },
        { "name": "outside", "state": "ok", "fix": { "key": "R", "label": "Resume starts",
          "primary": false, "argv": ["daemon", "resume-starts"], "text": null, "confirm": true } } ] }
      """#
    let doctor = try JSONDecoder().decode(Doctor.self, from: Data(json.utf8))
    let daemon = try #require(doctor.part("daemon"))
    #expect(daemon.fix?.argv == ["update", "--yes"])
    #expect(daemon.fix?.key == nil)
    #expect(daemon.fixText == "Update waits until no box runs")
    let machine = try #require(doctor.part("machine"))
    #expect(machine.fix == nil)
    #expect(machine.fixText == "Starts above 4 boxes wait")
    let outside = try #require(doctor.part("outside"))
    #expect(outside.fix?.label == "Resume starts")
    #expect(outside.fix?.needsConfirm == true)
  }

  @Test func theEnginesCountsAndLinesDecode() throws {
    let board = try JSONDecoder().decode(
      Board.self, from: Data(#"{"slots":{"used":2,"total":3,"free":1}}"#.utf8))
    #expect(board.slots?.free == 1)
    let pulse = try JSONDecoder().decode(
      Pulse.self, from: Data(#"{"later":{"count":4,"text":"4 when you have a moment · x"}}"#.utf8))
    #expect(pulse.later?.text == "4 when you have a moment · x")
    let rounds = try JSONDecoder().decode(
      Rounds.self,
      from: Data(#"{"reviewRounds":{"used":0,"cap":3,"note":"not reviewed yet"},"ciAttempts":{"note":null}}"#.utf8))
    #expect(rounds.reviewRounds?.note == "not reviewed yet")
    #expect(rounds.ciAttempts?.note == nil)
  }

  @Test func wholeNumbersNeverTrap() {
    #expect(wholeNumber(27.9) == 27)
    #expect(wholeNumber(nil) == nil)
    #expect(wholeNumber(.nan) == nil)
    #expect(wholeNumber(.infinity) == nil)
    #expect(wholeNumber(1e300) == 9_000_000_000_000_000)
  }
}

/// The items and actions a raw JSON list holds, counted without the app's decoding: an action
/// counts when its argv is not empty (the contract's runnable actions).
private func rawCount(_ value: Any?) -> Int { (value as? [Any])?.count ?? 0 }
private func rawActions(_ value: Any?) -> Int {
  ((value as? [[String: Any]]) ?? []).filter { !(($0["argv"] as? [Any]) ?? []).isEmpty }.count
}
private func rawObject(_ data: Data) -> [String: Any] {
  ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any]) ?? [:]
}

/// Fails when decoding silently dropped an item or an action of a golden fixture.
func expectNothingDropped(named name: String, data: Data) throws {
  let decoder = DipoJSON.decoder()
  func has(_ prefix: String) -> Bool { name == prefix || name.hasPrefix(prefix + "-") }
  if DipoJSON.errorEnvelope(in: data) != nil { return }
  if has("desk") {
    let raw = ((try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]]) ?? []
    let desk = try decoder.decode(Desk.self, from: data)
    #expect(desk.items.count == raw.count, "\(name): items")
    for (item, rawItem) in zip(desk.items, raw) {
      #expect(item.actions.count == rawActions(rawItem["actions"]), "\(name): actions of \(item.kind)")
      #expect(item.rows.count == rawCount(rawItem["rows"]), "\(name): rows of \(item.kind)")
      #expect(item.options.count == rawCount(rawItem["options"]), "\(name): options of \(item.kind)")
    }
  } else if has("board") {
    let raw = rawObject(data)
    let board = try decoder.decode(Board.self, from: data)
    #expect(board.inFlight.count == rawCount(raw["inFlight"]), "\(name): inFlight")
    for (key, rows) in [("ready", board.ready), ("notReady", board.notReady)] {
      let rawRows = (raw[key] as? [[String: Any]]) ?? []
      #expect(rows.count == rawRows.count, "\(name): \(key)")
      for (row, rawRow) in zip(rows, rawRows) {
        #expect(row.actions.count == rawActions(rawRow["actions"]), "\(name): actions of \(row.story)")
      }
    }
  } else if name.hasPrefix("story") {
    let raw = rawObject(data)
    let page = try decoder.decode(StoryPage.self, from: data)
    #expect(page.timeline.count == rawCount(raw["timeline"]), "\(name): timeline")
    #expect(page.criteria.count == rawCount(raw["criteria"]), "\(name): criteria")
    #expect(page.steers.count == rawCount(raw["steers"]), "\(name): steers")
    #expect(page.history.count == rawCount(raw["history"]), "\(name): history")
    #expect(page.cost.count == rawCount(raw["cost"]), "\(name): cost")
    #expect(page.live.count == rawCount(raw["live"]), "\(name): live")
    #expect(page.actions.count == rawActions(raw["actions"]), "\(name): actions")
    let rawDiag = raw["diagnosis"] as? [String: Any]
    #expect((page.diagnosis == nil) == (rawDiag == nil), "\(name): diagnosis")
    if let rawDiag {
      #expect(page.diagnosis?.actions.count == rawActions(rawDiag["actions"]), "\(name): diagnosis actions")
    }
  } else if name.hasPrefix("why") {
    let raw = rawObject(data)
    let why = try decoder.decode(Diagnosis.self, from: data)
    #expect(why.checked.count == rawCount(raw["checked"]), "\(name): checked")
    #expect(why.tried.count == rawCount(raw["tried"]), "\(name): tried")
    #expect(why.actions.count == rawActions(raw["actions"]), "\(name): actions")
  } else if has("doctor") {
    let raw = rawObject(data)
    let doctor = try decoder.decode(Doctor.self, from: data)
    let rawParts = (raw["parts"] as? [[String: Any]]) ?? []
    #expect(doctor.parts.count == rawParts.count, "\(name): parts")
    for (part, rawPart) in zip(doctor.parts, rawParts) {
      let runnable = !((((rawPart["fix"] as? [String: Any])?["argv"]) as? [Any]) ?? []).isEmpty
      #expect((part.fix != nil) == runnable, "\(name): fix of \(part.name)")
    }
  } else if has("offices") {
    let raw = rawObject(data)
    #expect(try decoder.decode(OfficesView.self, from: data).offices.count == rawCount(raw["offices"]))
  } else if has("plan") {
    let raw = rawObject(data)
    let plan = try decoder.decode(Plan.self, from: data)
    #expect(plan.milestones.count == rawCount(raw["milestones"]), "\(name): milestones")
    #expect(plan.roles.count == rawCount(raw["roles"]), "\(name): roles")
    #expect(plan.rules.count == rawCount(raw["rules"]), "\(name): rules")
  } else if has("insights") {
    let raw = rawObject(data)
    let ins = try decoder.decode(Insights.self, from: data)
    #expect(ins.stages.count == rawCount(raw["stages"]), "\(name): stages")
    #expect(ins.rounds.count == rawCount(raw["rounds"]), "\(name): rounds")
    #expect(ins.patterns.count == rawCount(raw["patterns"]), "\(name): patterns")
    #expect(ins.findings.count == rawCount(raw["findings"]), "\(name): findings")
  } else if has("briefing") {
    let raw = rawObject(data)
    let b = try decoder.decode(Briefing.self, from: data)
    #expect(b.merged.count == rawCount(raw["merged"]), "\(name): merged")
    #expect(b.stopped.count == rawCount(raw["stopped"]), "\(name): stopped")
    #expect(b.groups.count == rawCount(raw["groups"]), "\(name): groups")
  } else if has("daemon-logs") || name == "logs" {
    let raw = rawObject(data)
    #expect(try decoder.decode(Logs.self, from: data).lines.count == rawCount(raw["lines"]))
  }
}
