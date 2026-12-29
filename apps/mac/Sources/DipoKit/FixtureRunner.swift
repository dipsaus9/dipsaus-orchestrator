import Foundation

/// Answers from JSON files instead of running `dipo`, so the whole design shows without a daemon
/// (`DIPO_APP_FIXTURES=apps/mac/Fixtures`). A file is named by the command's leading words joined
/// by `-` (`story-DIPO-643.json`, `board.json`); `daemon logs --story DIPO-535` also tries
/// `daemon-logs-DIPO-535.json`. Lookup order: `states/<state>/` (from `DIPO_APP_FIXTURE_STATE`),
/// `offices/<office id>/` (from `--office`), then the directory itself. A file holding an
/// `error` object answers as a failed command, and a `$printed` file as a command that printed
/// text and exited (see `Printed`). An action without a file succeeds with a message.
public final class FixtureCLIRunner: CLIRunner, @unchecked Sendable {
  public let directory: URL
  private let lock = NSLock()
  private var _state: String?
  private var _calls: [[String]] = []
  private var _environments: [[String: String]] = []

  public init(directory: URL, state: String? = nil) {
    self.directory = directory
    self._state = state
  }

  /// The state overlay (a folder under `states/`); the snapshot tool switches it per frame.
  public var state: String? {
    get { lock.withLock { _state } }
    set { lock.withLock { _state = newValue } }
  }

  /// Every argv run so far, oldest first.
  public var calls: [[String]] { lock.withLock { _calls } }
  /// The environment each call was given, in the same order.
  public var environments: [[String: String]] { lock.withLock { _environments } }

  public func run(_ argv: [String], environment: [String: String]) async throws -> ProcessResult {
    lock.withLock {
      _calls.append(argv)
      _environments.append(environment)
    }
    if let data = fixture(for: argv) {
      if let printed = try? JSONDecoder().decode(Printed.self, from: data) {
        return ProcessResult(
          stdout: Data((printed.stdout ?? "").utf8), stderr: Data((printed.stderr ?? "").utf8),
          exitCode: printed.exit ?? 1)
      }
      let failed = DipoJSON.errorEnvelope(in: data) != nil
      return ProcessResult(stdout: data, exitCode: failed ? 1 : 0)
    }
    if argv.contains("--json") {
      let words = Self.leadingWords(argv).joined(separator: " ")
      let body = #"{"error":{"code":"fixture.missing","message":"No fixture for dipo \#(words)."}}"#
      return ProcessResult(stdout: Data(body.utf8), exitCode: 1)
    }
    let done = "Done (fixture): \(ShellLine.render(argv))"
    return ProcessResult(stdout: Data(done.utf8), exitCode: 0)
  }

  /// A fixture for an existing command that prints its error on stderr:
  /// `{ "$printed": true, "stderr": "…", "exit": 1 }`.
  private struct Printed: Decodable {
    var printed: Bool
    var stdout: String?
    var stderr: String?
    var exit: Int32?
    enum CodingKeys: String, CodingKey { case printed = "$printed", stdout, stderr, exit }
  }

  public func fixture(for argv: [String]) -> Data? {
    let fm = FileManager.default
    var dirs: [URL] = []
    if let state, !state.isEmpty {
      dirs.append(directory.appendingPathComponent("states").appendingPathComponent(state))
    }
    if let office = Self.value(after: "--office", in: argv) {
      dirs.append(directory.appendingPathComponent("offices").appendingPathComponent(office))
    }
    dirs.append(directory)
    for dir in dirs {
      for name in Self.fixtureNames(argv) {
        let file = dir.appendingPathComponent(name + ".json")
        if fm.fileExists(atPath: file.path), let data = try? Data(contentsOf: file) {
          return data
        }
      }
    }
    return nil
  }

  public static func leadingWords(_ argv: [String]) -> [String] {
    Array(argv.prefix { !$0.hasPrefix("-") })
  }

  /// The file names tried for an argv, most specific first.
  public static func fixtureNames(_ argv: [String]) -> [String] {
    let leading = leadingWords(argv)
    var names: [String] = []
    if let story = value(after: "--story", in: argv) {
      names.append((leading + [story]).joined(separator: "-"))
    }
    names.append(leading.joined(separator: "-"))
    return names
  }

  static func value(after flag: String, in argv: [String]) -> String? {
    guard let i = argv.firstIndex(of: flag), argv.indices.contains(i + 1) else { return nil }
    return argv[i + 1]
  }
}
