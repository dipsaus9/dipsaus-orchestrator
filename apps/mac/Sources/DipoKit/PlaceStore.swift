import Foundation
import Observation

/// One read the app shows, kept current by polling while its place is on screen (0030): every
/// `interval` (3 seconds for live places, longer for slow ones) and at once after an action.
@MainActor
@Observable
public final class PlaceStore<Value: Sendable & Equatable> {
  public private(set) var value: Value?
  public private(set) var error: DipoError?
  public private(set) var loadedAt: Date?
  /// How many reads finished; tests and the snapshot tool wait on it.
  public private(set) var refreshCount = 0
  public let interval: Duration
  /// The command this store reads, for the screen's "made of" line.
  public var command: @MainActor () -> [String]

  @ObservationIgnored private let fetch: @MainActor () async throws -> Value
  @ObservationIgnored private var inFlight: Task<Void, Never>?
  @ObservationIgnored private var generation = 0

  public init(
    interval: Duration = .seconds(3),
    command: @escaping @MainActor () -> [String],
    fetch: @escaping @MainActor () async throws -> Value
  ) {
    self.interval = interval
    self.command = command
    self.fetch = fetch
  }

  /// Reads once. A read already running is awaited instead of started twice, unless `force`
  /// (after an action the state has changed, so a read begun before it is not enough).
  public func refresh(force: Bool = false) async {
    if let inFlight, !force {
      await inFlight.value
      return
    }
    generation += 1
    let mine = generation
    let task = Task { @MainActor in
      do {
        let next = try await fetch()
        // A read started earlier that ends later must not overwrite a newer one.
        guard mine == generation else { return }
        if next != value { value = next }
        if error != nil { error = nil }
      } catch let failure as DipoError {
        guard mine == generation else { return }
        error = failure
      } catch is CancellationError {
      } catch {
        guard mine == generation else { return }
        self.error = .launch(error.localizedDescription)
      }
      loadedAt = Date()
      refreshCount += 1
    }
    inFlight = task
    await task.value
    if inFlight == task { inFlight = nil }
  }

  /// Reads now and then every `interval` until the calling task is cancelled.
  public func poll() async {
    while !Task.isCancelled {
      await refresh()
      do { try await Task.sleep(for: interval) } catch { return }
    }
  }

  /// Forgets the value, for example when the office changes.
  public func clear() {
    value = nil
    error = nil
    loadedAt = nil
  }
}
