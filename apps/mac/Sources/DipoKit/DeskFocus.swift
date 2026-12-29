import Foundation

/// Which ask the focused Desk shows large. ↑ and ↓ move through the asks in the engine's order and
/// wrap around; after a poll the same ask stays in focus while it exists, else the one that took
/// its place.
public struct DeskFocus: Equatable, Sendable {
  public private(set) var index: Int = 0
  public private(set) var key: String?

  public init() {}

  public func current(in items: [DeskItem]) -> DeskItem? {
    items.indices.contains(index) ? items[index] : nil
  }

  public mutating func move(_ delta: Int, in items: [DeskItem]) {
    guard !items.isEmpty else {
      index = 0
      key = nil
      return
    }
    let count = items.count
    index = ((index + delta) % count + count) % count
    key = items[index].id
  }

  public mutating func focus(_ newIndex: Int, in items: [DeskItem]) {
    guard items.indices.contains(newIndex) else { return }
    index = newIndex
    key = items[newIndex].id
  }

  public mutating func focus(id: String, in items: [DeskItem]) {
    if let i = items.firstIndex(where: { $0.id == id }) { focus(i, in: items) }
  }

  /// Keeps the focused ask after the list changed.
  public mutating func reconcile(with items: [DeskItem]) {
    guard !items.isEmpty else {
      index = 0
      key = nil
      return
    }
    if let key, let i = items.firstIndex(where: { $0.id == key }) {
      index = i
      return
    }
    index = min(index, items.count - 1)
    key = items[index].id
  }
}

/// What the ⌘K field understands: `#535`, `535` or `DIPO-535` jump to a story; anything else
/// searches places, stories by title and actions.
public enum JumpQuery {
  /// The story id the text names, with the prefix of the office's ids (`DIPO` when none is known).
  public static func storyId(_ raw: String, knownIds: [String]) -> String? {
    let text = raw.trimmingCharacters(in: .whitespaces)
    let body = text.hasPrefix("#") ? String(text.dropFirst()) : text
    if !body.isEmpty, body.allSatisfy(\.isNumber) {
      let prefix = knownIds.first.flatMap { id in id.split(separator: "-").first.map(String.init) }
      return "\(prefix ?? "DIPO")-\(body)"
    }
    let parts = body.split(separator: "-")
    if parts.count == 2, parts[0].allSatisfy(\.isLetter), !parts[1].isEmpty,
      parts[1].allSatisfy(\.isNumber)
    {
      return body.uppercased()
    }
    return nil
  }
}
