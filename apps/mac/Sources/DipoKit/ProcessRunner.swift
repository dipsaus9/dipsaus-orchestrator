import Darwin
import Foundation

/// The `dipo` binary and the environment it runs in, found once per app session.
public struct ResolvedBinary: Sendable, Equatable {
  public var path: String
  public var environment: [String: String]
}

/// Finds `dipo` and the environment it runs in. An app opened from Finder has launchd's short
/// environment, so the whole environment comes once from the maintainer's login shell (`env -0`)
/// and every command runs in it. The attempt is remembered, also when it failed: the app never
/// waits on the shell twice. Binary order: the path set in Settings, then `dipo` on the login
/// shell's PATH, then `~/.local/bin/dipo`.
public actor BinaryResolver {
  private let settingsPath: @Sendable () -> String?
  private let shellEnvironment: @Sendable () -> [String: String]?
  private var cached: ResolvedBinary?
  private var loginEnvironment: [String: String]??

  /// `shellEnvironment` gives the login shell's environment; tests pass a fixed one.
  public init(
    settingsPath: @escaping @Sendable () -> String?,
    shellEnvironment: @escaping @Sendable () -> [String: String]? = {
      BinaryResolver.loginShellEnvironment()
    }
  ) {
    self.settingsPath = settingsPath
    self.shellEnvironment = shellEnvironment
  }

  /// Forgets the binary it found, for example after the path in Settings changed. The login
  /// shell's environment is kept.
  public func reset() { cached = nil }

  public func resolve() throws -> ResolvedBinary {
    if let cached { return cached }
    let login: [String: String]?
    if let remembered = loginEnvironment {
      login = remembered
    } else {
      login = shellEnvironment()
      loginEnvironment = .some(login)
    }
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    var env = login ?? ProcessInfo.processInfo.environment
    let extra = [home + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"]
    let pathValue = Self.mergePath(env["PATH"], extra)
    env["PATH"] = pathValue

    let fm = FileManager.default
    var candidates: [String] = []
    if let set = settingsPath(), !set.isEmpty {
      candidates.append((set as NSString).expandingTildeInPath)
    }
    candidates += pathValue.split(separator: ":").map { String($0) + "/dipo" }
    candidates.append(home + "/.local/bin/dipo")
    guard let path = candidates.first(where: { fm.isExecutableFile(atPath: $0) }) else {
      throw DipoError.binaryNotFound
    }
    let resolved = ResolvedBinary(path: path, environment: env)
    cached = resolved
    return resolved
  }

  static func mergePath(_ base: String?, _ extra: [String]) -> String {
    var parts = (base ?? "/usr/bin:/bin:/usr/sbin:/sbin").split(separator: ":").map(String.init)
    for dir in extra where !parts.contains(dir) { parts.append(dir) }
    return parts.joined(separator: ":")
  }

  /// `$SHELL -ilc` prints a marker and then `env -0`, so whatever the shell's startup files print
  /// does not get in the way. Nil when the shell does not answer within five seconds.
  public static func loginShellEnvironment() -> [String: String]? {
    let shell = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
    let marker = "__DIPO_ENV__"
    let script = "printf '\(marker)'; env -0"
    for flags in ["-ilc", "-lc"] {
      guard
        let result = try? ProcessRunner.runBlocking(
          executable: shell, arguments: [flags, script],
          environment: ProcessInfo.processInfo.environment, timeout: 5)
      else { continue }
      if let env = parseEnv(result.stdout, after: marker), env["PATH"] != nil { return env }
    }
    return nil
  }

  /// The `KEY=value` entries of `env -0` output after the marker.
  static func parseEnv(_ data: Data, after marker: String) -> [String: String]? {
    let text = String(decoding: data, as: UTF8.self)
    guard let range = text.range(of: marker) else { return nil }
    var env: [String: String] = [:]
    for entry in text[range.upperBound...].split(separator: "\0") {
      guard let eq = entry.firstIndex(of: "="), eq != entry.startIndex else { continue }
      env[String(entry[..<eq])] = String(entry[entry.index(after: eq)...])
    }
    return env.isEmpty ? nil : env
  }
}

/// Runs the real `dipo`.
public struct ProcessCLIRunner: CLIRunner {
  public let resolver: BinaryResolver
  /// Reads must answer quickly; an action such as `dipo test` may take a long time.
  public var readTimeout: TimeInterval = 30
  public var actionTimeout: TimeInterval = 60 * 60

  public init(resolver: BinaryResolver) { self.resolver = resolver }

  public func run(_ argv: [String], environment: [String: String]) async throws -> ProcessResult {
    let binary = try await resolver.resolve()
    var env = binary.environment
    for (key, value) in environment { env[key] = value }
    // Without DIPO_NO_DAEMON_START in `environment`, the variable must not come in from the login
    // shell either: "Start dipo" has to be able to start the daemon.
    if environment["DIPO_NO_DAEMON_START"] == nil { env.removeValue(forKey: "DIPO_NO_DAEMON_START") }
    let timeout = argv.contains("--json") ? readTimeout : actionTimeout
    let path = binary.path
    let finalEnv = env
    return try await withCheckedThrowingContinuation { continuation in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let result = try ProcessRunner.runBlocking(
            executable: path, arguments: argv, environment: finalEnv, timeout: timeout)
          continuation.resume(returning: result)
        } catch ProcessRunner.Failure.timedOut {
          continuation.resume(throwing: DipoError.timedOut(argv))
        } catch {
          continuation.resume(throwing: DipoError.launch(error.localizedDescription))
        }
      }
    }
  }
}

/// Starts a process, collects both pipes, and stops it after a timeout. Nothing here can hang on a
/// pipe: after the process ends (or is killed) the pipes are read only until a short deadline, so a
/// child that keeps a pipe open does not hold a read.
enum ProcessRunner {
  enum Failure: Error { case timedOut }

  private final class Collector: @unchecked Sendable {
    private let lock = NSLock()
    private var data = Data()
    let done = DispatchSemaphore(value: 0)

    func append(_ chunk: Data) { lock.withLock { data.append(chunk) } }
    var value: Data { lock.withLock { data } }
  }

  static func runBlocking(
    executable: String, arguments: [String], environment: [String: String],
    timeout: TimeInterval, drainDeadline: TimeInterval = 2
  ) throws -> ProcessResult {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: executable)
    process.arguments = arguments
    process.environment = environment
    let out = Pipe()
    let err = Pipe()
    process.standardOutput = out
    process.standardError = err
    process.standardInput = FileHandle.nullDevice

    let outBox = Collector()
    let errBox = Collector()
    for (pipe, box) in [(out, outBox), (err, errBox)] {
      pipe.fileHandleForReading.readabilityHandler = { handle in
        let chunk = handle.availableData
        if chunk.isEmpty {
          handle.readabilityHandler = nil
          box.done.signal()
        } else {
          box.append(chunk)
        }
      }
    }
    let exited = DispatchSemaphore(value: 0)
    process.terminationHandler = { _ in exited.signal() }
    try process.run()

    var timedOut = false
    if exited.wait(timeout: .now() + timeout) == .timedOut {
      timedOut = true
      process.terminate()
      if exited.wait(timeout: .now() + 2) == .timedOut {
        kill(process.processIdentifier, SIGKILL)
        _ = exited.wait(timeout: .now() + 2)
      }
    }
    // Read what is left, but only until the deadline: a grandchild may hold a pipe open.
    let deadline = DispatchTime.now() + drainDeadline
    _ = outBox.done.wait(timeout: deadline)
    _ = errBox.done.wait(timeout: deadline)
    for pipe in [out, err] {
      pipe.fileHandleForReading.readabilityHandler = nil
      try? pipe.fileHandleForReading.close()
    }
    if timedOut { throw Failure.timedOut }
    return ProcessResult(
      stdout: outBox.value, stderr: errBox.value,
      exitCode: process.isRunning ? -1 : process.terminationStatus)
  }
}
