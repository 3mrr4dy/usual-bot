import Foundation

/// Instructions you use often, kept to put in a message.
public struct SavedPrompt: Codable, Identifiable, Hashable, Sendable {
    public let id: String
    /// Empty when you gave none: its first line stands in (`displayTitle`).
    public var title: String
    /// As you typed it, spaces at its ends included.
    public var text: String
    /// When it was last put in a message, or saved.
    public var usedAt: Date

    public init(id: String = UUID().uuidString, title: String, text: String, usedAt: Date) {
        self.id = id
        self.title = title
        self.text = text
        self.usedAt = usedAt
    }

    public var displayTitle: String {
        let title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        return title.isEmpty ? Self.firstLine(of: text) : title
    }

    public static func firstLine(of text: String) -> String {
        let line = text.trimmingCharacters(in: .whitespacesAndNewlines).split(whereSeparator: \.isNewline).first
        return line.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
    }

    /// Those with every word of `query`, in any order. The ones with them all in the title come first.
    public static func matching(_ prompts: [SavedPrompt], _ query: String) -> [SavedPrompt] {
        let words = MessageSearch.fold(query).split(whereSeparator: \.isWhitespace)
        guard !words.isEmpty else { return prompts }
        func hasAll(_ text: String) -> Bool {
            let folded = MessageSearch.fold(text)
            return words.allSatisfy { folded.contains($0) }
        }
        let found = prompts.filter { hasAll($0.title + "\n" + $0.text) }
        let titled = found.filter { hasAll($0.displayTitle) }
        let ids = Set(titled.map(\.id))
        return titled + found.filter { !ids.contains($0.id) }
    }
}
