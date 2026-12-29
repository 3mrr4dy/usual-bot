#if os(macOS)
    import HermesKit
    import SwiftUI

    /// A session's running turn: what it's doing (`SessionProgressLine`), then its answer while it's
    /// written, each where the finished one will be. The only view that hears each lot of words
    /// (`ReplyStream`). The words leave in the same update that brings the finished message, so the
    /// two are never both there.
    struct StreamedAnswer: View {
        let thread: ChatThread
        let agentName: String
        /// The message above is the session's too.
        let joinsAbove: Bool
        let showsTools: Bool
        /// The line has its place: not while a card waits for you, or beside the Advanced view's steps.
        let showsProgress: Bool
        @State private var memory = ProgressMemory()
        @Environment(\.conversationSight) private var sight
        @Environment(\.dynamicTypeSize) private var zoom
        @Environment(\.botConversation) private var withBots

        var body: some View {
            // A kept conversation out of sight isn't drawn for each lot. Shown again, it catches up.
            let _ = sight.isShown ? thread.streaming.revision : 0
            let blocks = StreamedText.blocks(of: thread.state.draft)
            let line = showsProgress && (blocks.isEmpty || staysOverAnswer)
            let _ = blocks.isEmpty ? memory.forget() : ()
            if line {
                SessionProgressLine(thread: thread, isWriting: !blocks.isEmpty, showsTools: showsTools)
                    .transition(.asymmetric(insertion: .opacity, removal: .identity))
            }
            if !blocks.isEmpty {
                answer(ReplySegment.split(blocks))
                    // The room the finished message takes (`ItemView`, `MessageRow`), so nothing
                    // moves as it comes.
                    .fixedPadding(.top, Theme.rowRoom(joins: line || joinsAbove, bubbles: withBots, for: zoom))
                    // Beside a bubble, the hover bar needs no room under it.
                    .fixedPadding(.bottom, withBots ? 0 : Theme.replyBarRoom(for: zoom))
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(Text("\(agentName), still writing"))
                    // Without a fade, or the words would be there twice as the message takes over.
                    .transition(.identity)
                    .testFrame("streamedAnswer")
            }
        }

        /// "Worked for…" will stand over the finished answer, so the line stays there and the words
        /// don't move at the end. A quick answer with no tools gets none: its words take the line's
        /// place. Settled as the words start, or the line would come back in the middle of them.
        private var staysOverAnswer: Bool {
            memory.stays {
                let state = thread.state
                let gone = state.replyBegan.map { Date.now.timeIntervalSince($0) } ?? 0
                return gone >= ReplyTime.shortestReply || !SessionProgress.steps(in: state).isEmpty
            }
        }

        private func answer(_ segments: [ReplySegment]) -> some View {
            VStack(alignment: .leading, spacing: SplitReply.cardGap) {
                ForEach(segments.indices, id: \.self) { index in
                    switch segments[index] {
                    case .text(let run): AgentBubble { MarkdownView(blocks: run) }
                    case .table(let table): TableCard(table: table, found: nil, jumpsHere: false)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// Whether the line stays over the words being written, found once for each stretch of them.
    /// Not observed: only the view that finds it reads it.
    @MainActor private final class ProgressMemory {
        private var answer: Bool?

        func stays(_ find: () -> Bool) -> Bool {
            if let answer { return answer }
            let found = find()
            answer = found
            return found
        }

        func forget() { answer = nil }
    }
#endif

/// What of an unfinished reply can show. `ThreadState.draft` already leaves out reasoning and what
/// could be a silence marker.
enum StreamedText {
    /// Files, pictures and widgets wait for the finished message, as they'd load or run too soon.
    /// Parsed without `MarkdownBlock.blocks`, whose memory is for messages that stay.
    static func blocks(of draft: String) -> [MarkdownBlock] {
        let text = shown(draft)
        guard !text.isEmpty else { return [] }
        return MarkdownBlock.parse(text).filter {
            switch $0 {
            case .media, .image, .widget: false
            default: true
            }
        }
    }

    /// `draft` without an end that could still turn into something else: half a word (Arabic letters
    /// change shape as it grows), a link, a file's line, a table's row or bare Markdown signs.
    static func shown(_ draft: String) -> String {
        let text = draft.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        var lines = wholeWords(text).components(separatedBy: "\n")
        let isCode = lines.count(where: isFence) % 2 == 1
        guard !isCode else { return lines.joined(separator: "\n") }

        if let last = lines.last?.trimmingCharacters(in: .whitespaces) {
            if last.hasPrefix("|") {
                // By whole rows, once the line under its header makes it a table.
                lines.removeLast()
                let rows = lines.reversed().prefix { $0.trimmingCharacters(in: .whitespaces).hasPrefix("|") }.count
                if rows == 1 { lines.removeLast() }
            } else if isOnlyMarkup(last) || ["::", "[[", "MEDIA:"].contains(where: { last.hasPrefix($0) }) {
                lines.removeLast()
            }
        }
        var shown = lines.joined(separator: "\n")
        shown = cut(shown, from: "<!--", unless: "-->")
        shown = cut(shown, from: "\\[", unless: "\\]")
        if shown.components(separatedBy: "$$").count % 2 == 0, let open = shown.range(of: "$$", options: .backwards) {
            shown = String(shown[..<open.lowerBound])
        }
        return closingEmphasis(withoutOpenLink(shown)).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func isFence(_ line: String) -> Bool {
        let line = line.trimmingCharacters(in: .whitespaces)
        return line.hasPrefix("```") || line.hasPrefix("~~~")
    }

    /// "Total" and then "-" would show as a heading until the rest of the line came.
    private static func isOnlyMarkup(_ line: String) -> Bool {
        guard !line.isEmpty else { return false }
        if line.allSatisfy({ ">#-*+=_`~".contains($0) }) { return true }
        let digits = line.drop { $0.isASCII && $0.isNumber }
        return digits.count < line.count && (digits == "." || digits == ")")
    }

    private static let longestWord = 24

    private static func wholeWords(_ text: String) -> String {
        let start = text.lastIndex(where: \.isWhitespace).map { text.index(after: $0) } ?? text.startIndex
        let word = text[start...]
        guard let last = word.last else { return text }
        // An address waits whole, however long: half of one is another page.
        if !word.contains("://") {
            let isWhole = ".,:;!?…،؛؟)]}\"”»".contains(last)
            if isWhole || word.count > longestWord || word.contains(where: isSpaceless) { return text }
        }
        return String(text[..<start])
    }

    /// Scripts written without spaces can stop after any letter.
    private static func isSpaceless(_ character: Character) -> Bool {
        character.unicodeScalars.contains {
            switch $0.value {
            case 0x0E00...0x0EFF, 0x1000...0x109F, 0x1780...0x17FF, 0x3040...0x30FF, 0x3400...0x9FFF,
                0xF900...0xFAFF, 0x20000...0x3FFFF:
                true
            default: false
            }
        }
    }

    private static func cut(_ text: String, from open: String, unless close: String) -> String {
        guard let start = text.range(of: open, options: .backwards),
            text.range(of: close, range: start.upperBound..<text.endIndex) == nil
        else { return text }
        return String(text[..<start.lowerBound])
    }

    /// Without a last `[words](addr` or `![picture`.
    private static func withoutOpenLink(_ text: String) -> String {
        let line = text.lastIndex(of: "\n").map { text.index(after: $0) } ?? text.startIndex
        guard let open = text[line...].lastIndex(of: "[") else { return text }
        let rest = text[open...]
        if let middle = rest.range(of: "](") {
            guard !rest[middle.upperBound...].contains(")") else { return text }
        } else if rest.contains("]") {
            return text
        }
        let before = text[..<open]
        return String(before.last == "!" ? before.dropLast() : before)
    }

    /// Code or bold in the last paragraph that hasn't ended is drawn as if it had, not as its signs.
    private static func closingEmphasis(_ text: String) -> String {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let paragraph = text.range(of: "\n\n", options: .backwards).map { String(text[$0.upperBound...]) } ?? text
        // A finished block of code: its signs aren't emphasis.
        guard !paragraph.components(separatedBy: "\n").contains(where: isFence) else { return text }
        let code = paragraph.components(separatedBy: "`")
        if code.count % 2 == 0 { return closed(text, with: "`") }
        // What's in code isn't emphasis either.
        let words = stride(from: 0, to: code.count, by: 2).map { code[$0] }.joined()
        for sign in ["**", "~~"] where words.components(separatedBy: sign).count % 2 == 0 {
            return closed(text, with: sign)
        }
        return text
    }

    private static func closed(_ text: String, with sign: String) -> String {
        text.hasSuffix(sign) ? String(text.dropLast(sign.count)) : text + sign
    }
}
