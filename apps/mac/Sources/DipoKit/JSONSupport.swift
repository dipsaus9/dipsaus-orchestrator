import Foundation

// Tolerant decoding for the CLI's JSON (docs/design/dipo-v3/cli-json.md): a field the app does not
// know is ignored (Codable's default), a missing optional field is nil, a missing list is empty, one
// bad element drops only that element, and an open enum keeps a value it has never seen.

/// A string-valued enum that keeps any value: the known ones are constants, a new one is kept as is.
public protocol OpenString: RawRepresentable, Decodable, Hashable, Sendable,
  ExpressibleByStringLiteral
where RawValue == String {
  init(rawValue: String)
}

extension OpenString {
  public init(stringLiteral value: String) { self.init(rawValue: value) }
  public init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    self.init(rawValue: (try? container.decode(String.self)) ?? "")
  }
}

/// A list that decodes element by element: an element that fails to decode is dropped, and a
/// missing or null list is empty.
@propertyWrapper
public struct Lossy<Element: Decodable & Sendable & Equatable>: Decodable, Sendable, Equatable {
  public var wrappedValue: [Element]
  public init(wrappedValue: [Element] = []) { self.wrappedValue = wrappedValue }

  public init(from decoder: Decoder) throws {
    guard var container = try? decoder.unkeyedContainer() else {
      wrappedValue = []
      return
    }
    var items: [Element] = []
    while !container.isAtEnd {
      if let item = try? container.decode(Element.self) {
        items.append(item)
      } else {
        _ = try? container.decode(Skip.self)
      }
    }
    wrappedValue = items
  }

  private struct Skip: Decodable {
    init(from decoder: Decoder) throws {}
  }
}

extension KeyedDecodingContainer {
  public func decode<T>(_ type: Lossy<T>.Type, forKey key: Key) throws -> Lossy<T> {
    (try? decodeIfPresent(type, forKey: key)) ?? Lossy()
  }
}

/// The object a failing command prints on stdout: `{ "error": { "code": "…", "message": "…" } }`.
public struct ErrorEnvelope: Decodable, Sendable, Equatable {
  public struct Body: Decodable, Sendable, Equatable {
    public var code: String?
    public var message: String?
  }
  public var error: Body
}

public enum DipoJSON {
  public static func decoder() -> JSONDecoder { JSONDecoder() }

  /// The error object when `data` is one, else nil.
  public static func errorEnvelope(in data: Data) -> ErrorEnvelope? {
    try? decoder().decode(ErrorEnvelope.self, from: data)
  }
}
