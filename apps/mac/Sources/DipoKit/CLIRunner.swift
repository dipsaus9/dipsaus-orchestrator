import Foundation

// The app's only way into dipo (0030): it runs the `dipo` binary and reads what it prints.

/// What one run of `dipo` printed, and how it exited.
public struct ProcessResult: Sendable, Equatable {
  public var stdout: Data
  public var stderr: Data
  public var exitCode: Int32

  public init(stdout: Data, stderr: Data = Data(), exitCode: Int32 = 0) {
    self.stdout = stdout
    self.stderr = stderr
    self.exitCode = exitCode
  }

  public var stdoutText: String {
    String(decoding: stdout, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
  }
  public var stderrText: String {
    String(decoding: stderr, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
  }
}

/// Why a command did not give the app what it asked for. The message is shown as is.
public enum DipoError: Error, Equatable, Sendable {
  /// The CLI's own error object, or the text it printed when it printed no object.
  case command(code: String?, message: String)
  case binaryNotFound
  case launch(String)
  case decoding(String)
  case timedOut([String])
  /// An office command was asked for before an office was picked.
  case noOffice

  public var message: String {
    switch self {
    case .command(_, let message): message
    case .binaryNotFound:
      "The dipo binary was not found on your login shell's PATH or in ~/.local/bin. Set its path in Settings."
    case .launch(let why): "dipo could not be started: \(why)"
    case .decoding(let why): "dipo printed something the app cannot read: \(why)"
    case .timedOut(let argv): "\(ShellLine.render(argv)) did not finish in time."
    case .noOffice: "No office is picked yet. dipo offices lists none, or did not answer."
    }
  }

  public var code: String? {
    if case .command(let code, _) = self { return code }
    return nil
  }

  /// True when the daemon is stopped and a read refused to start it (`DIPO_NO_DAEMON_START`).
  public var isDaemonStopped: Bool { code == "daemon.stopped" }
}

/// Runs `dipo` with an argv. The real one starts a process; the fixture one reads JSON files.
public protocol CLIRunner: Sendable {
  func run(_ argv: [String], environment: [String: String]) async throws -> ProcessResult
}

/// A command line as the maintainer would type it.
public enum ShellLine {
  public static func render(_ argv: [String]) -> String {
    (["dipo"] + argv.map(quote)).joined(separator: " ")
  }

  /// A word as a shell reads it: as is when it is safe, else in single quotes with each quote
  /// written as '\''.
  static func quote(_ word: String) -> String {
    let safe = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-_./:=+%@,"))
    if !word.isEmpty, word.unicodeScalars.allSatisfy({ safe.contains($0) }) { return word }
    return "'" + word.replacingOccurrences(of: "'", with: "'\\''") + "'"
  }
}

/// How the app builds an argv. Reads are built here; actions come whole from the JSON.
public enum Argv {
  /// Commands that are not office commands take no `--office` (cli-json.md).
  public static let officeFree: Set<String> = ["offices", "doctor", "daemon", "--version"]

  public static func isOfficeCommand(_ words: [String]) -> Bool {
    guard let first = words.first else { return false }
    return !officeFree.contains(first)
  }

  /// `words` plus `--office <id>` on an office command, plus `--json`. Nil for an office command
  /// without an office: the read must not run against whatever office the CLI would pick.
  public static func read(_ words: [String], office: String?) -> [String]? {
    var argv = words
    if isOfficeCommand(words) {
      guard let office, !office.isEmpty else { return nil }
      argv += ["--office", office]
    }
    argv.append("--json")
    return argv
  }

  /// The command line a read shows, also when it cannot run yet.
  public static func display(_ words: [String], office: String?) -> [String] {
    read(words, office: office) ?? (words + ["--office", "<office>", "--json"])
  }

  /// An action's argv with the chosen value after its choice's flag and the typed text where its
  /// `text` says, and nothing else. Nil when a required piece is missing.
  public static func action(_ action: DipoAction, text: String?, choice: String? = nil)
    -> [String]?
  {
    var argv = action.argv
    if let flag = action.choice?.flag {
      guard let value = choice, !value.isEmpty else { return nil }
      argv += [flag, value]
    }
    guard action.needsText else { return argv }
    let typed = (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if typed.isEmpty { return action.textRequired ? nil : argv }
    if let flag = action.text?.flag { return argv + [flag, typed] }
    return argv + [typed]
  }

  /// Every command runs with `DIPO_NO_DAEMON_START=1`, so nothing the app reads or does starts the
  /// daemon by the way; only the explicit "Start dipo" (`daemon start`) runs without it.
  public static func environment(for argv: [String]) -> [String: String] {
    argv == startDaemon ? [:] : ["DIPO_NO_DAEMON_START": "1"]
  }

  /// The one command that may start the daemon; no argv from data replaces it.
  public static let startDaemon = ["daemon", "start"]
}

/// Reads and actions over a runner, with the contract's error rules.
public struct DipoClient: Sendable {
  public let runner: CLIRunner

  public init(runner: CLIRunner) { self.runner = runner }

  public func read<T: Decodable>(_ type: T.Type, _ words: [String], office: String?)
    async throws -> T
  {
    guard let argv = Argv.read(words, office: office) else { throw DipoError.noOffice }
    let result = try await runner.run(argv, environment: Argv.environment(for: argv))
    return try Self.decode(type, from: result)
  }

  /// Decodes a read. An object with an `error` key on stdout is a failure (the new commands); an
  /// existing command prints its error on stderr, so a non-zero exit without readable JSON shows
  /// that text.
  public static func decode<T: Decodable>(_ type: T.Type, from result: ProcessResult) throws -> T {
    if let envelope = DipoJSON.errorEnvelope(in: result.stdout) {
      throw DipoError.command(
        code: envelope.error.code,
        message: envelope.error.message ?? "dipo reported an error without a message.")
    }
    do {
      return try DipoJSON.decoder().decode(type, from: result.stdout)
    } catch {
      if result.exitCode != 0 || result.stdout.isEmpty {
        let text = result.stderrText.isEmpty ? result.stdoutText : result.stderrText
        throw DipoError.command(
          code: nil, message: text.isEmpty ? "dipo exited with code \(result.exitCode)." : text)
      }
      throw DipoError.decoding(String(describing: error))
    }
  }

  /// Runs an action and returns its own message; a failure throws with the command's message.
  public func perform(_ argv: [String]) async throws -> ActionOutcome {
    let result = try await runner.run(argv, environment: Argv.environment(for: argv))
    if let envelope = DipoJSON.errorEnvelope(in: result.stdout) {
      throw DipoError.command(
        code: envelope.error.code, message: envelope.error.message ?? "The command failed.")
    }
    let printed = [result.stdoutText, result.stderrText].filter { !$0.isEmpty }
      .joined(separator: "\n")
    if result.exitCode != 0 {
      throw DipoError.command(
        code: nil,
        message: printed.isEmpty ? "dipo exited with code \(result.exitCode)." : printed)
    }
    return ActionOutcome(argv: argv, message: printed.isEmpty ? "Done." : printed)
  }
}

/// Picks the runner: fixtures when `DIPO_APP_FIXTURES` names a directory, else the real `dipo`.
public enum RunnerFactory {
  public static func make(
    environment: [String: String] = ProcessInfo.processInfo.environment,
    settingsPath: @escaping @Sendable () -> String? = {
      UserDefaults.standard.string(forKey: "dipoPath")
    }
  ) -> CLIRunner {
    if let dir = fixtureDirectory(environment: environment) {
      return FixtureCLIRunner(directory: dir, state: environment["DIPO_APP_FIXTURE_STATE"])
    }
    return ProcessCLIRunner(resolver: BinaryResolver(settingsPath: settingsPath))
  }

  public static func fixtureDirectory(environment: [String: String]) -> URL? {
    guard let raw = environment["DIPO_APP_FIXTURES"], !raw.isEmpty else { return nil }
    let url = URL(
      fileURLWithPath: (raw as NSString).expandingTildeInPath,
      relativeTo: URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    ).standardizedFileURL
    var isDir: ObjCBool = false
    guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue
    else { return nil }
    return url
  }
}
