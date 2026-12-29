import Foundation

/// A saved prompt, or words picked elsewhere, joining what's already typed. It never replaces any of it.
public struct PromptInsertion: Equatable, Sendable {
    public let text: String
    /// Where the cursor goes, in UTF-16: after what was put in.
    public let cursor: Int

    /// - Parameters:
    ///   - cursor: where it goes in `text`, in UTF-16; `nil` puts it after everything.
    ///   - whole: ranges nothing may go inside, such as a quote among the words. It goes after one.
    public init(_ prompt: String, into text: String, at cursor: Int?, keepingWhole whole: [NSRange] = []) {
        let words = text as NSString
        var at = words.length
        if let cursor {
            at = min(max(cursor, 0), words.length)
            if at < words.length {
                // Inside an emoji or a letter with its marks: before it.
                at = words.rangeOfComposedCharacterSequence(at: at).location
            }
            if let around = whole.first(where: { $0.location < at && at < NSMaxRange($0) }) {
                at = min(NSMaxRange(around), words.length)
            }
        }
        let before = words.substring(to: at)
        let after = words.substring(from: at)
        let isApart = before.last?.isWhitespace ?? true
        let start = before + (isApart ? "" : cursor == nil ? "\n\n" : " ") + prompt
        let staysApart = after.first?.isWhitespace ?? true
        let gap = staysApart || prompt.last?.isWhitespace == true ? "" : " "
        self.text = start + gap + after
        self.cursor = start.utf16.count
    }
}
