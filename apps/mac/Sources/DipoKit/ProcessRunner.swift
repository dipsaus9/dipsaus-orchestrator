import Foundation

/// The `dipo` binary and the environment it runs in, found once per app session.
public struct ResolvedBinary: Sendable, Equatable {
  public var path: String
  public var environment: [String: String]
}

/// Finds `dipo`. An app opened from Finder has launchd's short PATH, so the PATH comes once from
/// the maintainer's login shell. Order: the path set in Settings, then `dipo` on the login shell's
/// PATH, then `~/.local/bin/dipo`.
public actor BinaryResolver {
  private let settingsPath: @Sendable () -> String?
  private let shellPath: @Sendable () -> String?
  private var cached: ResolvedBinary?
  private var loginPath: String?

  /// `shellPath` gives the login shell's PATH; tests pass a fixed one.
  public init(
    settingsPath: @escaping @Sendable () -> String?,
    shellPath: @escaping @Sendable () -> String? = { BinaryResolver.loginShellPath() }
  ) {
    self.settingsPath = settingsPath
    self.shellPath = shellPath
  }

  /// Forgets what it found, for example after the path in Settings changed.
  public func reset() { cached = nil }

  public func resolve() throws -> ResolvedBinary {
    if let cached { return cached }
    let home = FileManager.default.homeDirectoryForCurrentUser.path
    let found = loginPath ?? shellPath()
    loginPath = found
    let extra = [home + "/.local/bin", "/opt/homebrew/bin", "/usr/local/bin"]
    let pathValue = Self.mergePath(found ?? ProcessInfo.processInfo.environment["PATH"], extra)
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = pathValue

    let fm = FileManager.default
    var candidates: [String] = []
    if let set = settingsPath(), !set.isEmpty { candidates.append((set as NSString).expandingTildeInPath) }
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

  /// `$SHELL -ilc` prints PATH between markers, so whatever the shell's startup files print does
  /// not get in the way. Nil when the shell does not answer within five seconds.
  public static func loginShellPath() -> String? {
    let shell = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
    let marker = "__DIPO_PATH__"
    let script = "printf '\(marker)%s\(marker)' \"$PATH\""
    for flags in ["-ilc", "-lc"] {
      guard
        let result = try? ProcessRunner.runBlocking(
          executable: shell, arguments: [flags, script],
          environment: ProcessInfo.processInfo.environment, timeout: 5)
      else { continue }
      let text = String(decoding: result.stdout, as: UTF8.self)
      let pieces = text.components(separatedBy: marker)
      if pieces.count >= 3, !pieces[1].isEmpty { return pieces[1] }
    }
    return nil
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
    // Without DIPO_NO_DAEMON_START in `environment`, the variable must not leak in from the app's
    // own environment either: "Start dipo" has to be able to start the daemon.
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

/// Starts a process, reads both pipes to the end, and stops it after a timeout.
enum ProcessRunner {
  enum Failure: Error { case timedOut }

  private final class Box: @unchecked Sendable {
    let lock = NSLock()
    var data = Data()
    var timedOut = false
  }

  static func runBlocking(
    executable: String, arguments: [String], environment: [String: String],
    timeout: TimeInterval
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
    try process.run()

    let errBox = Box()
    let group = DispatchGroup()
    group.enter()
    DispatchQueue.global().async {
      let data = err.fileHandleForReading.readDataToEndOfFile()
      errBox.lock.lock()
      errBox.data = data
      errBox.lock.unlock()
      group.leave()
    }
    let timer = DispatchWorkItem {
      if process.isRunning {
        errBox.lock.lock()
        errBox.timedOut = true
        errBox.lock.unlock()
        process.terminate()
      }
    }
    DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: timer)
    let outData = out.fileHandleForReading.readDataToEndOfFile()
    group.wait()
    process.waitUntilExit()
    timer.cancel()
    errBox.lock.lock()
    defer { errBox.lock.unlock() }
    if errBox.timedOut { throw Failure.timedOut }
    return ProcessResult(stdout: outData, stderr: errBox.data, exitCode: process.terminationStatus)
  }
}
