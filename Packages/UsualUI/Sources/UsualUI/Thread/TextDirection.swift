import Foundation
import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// The direction a paragraph reads in, as the web works it out (`bidi.ts`): what most of its words
/// are written in. An Arabic sentence often starts with a Latin name ("Hermes هو…"); by its first
/// letter alone it was set left to right, with its full stop and brackets at the wrong ends. Worked
/// out here for TextKit 1 too, which aligns `.natural` by the app's language.
enum TextDirection {
    /// Keep #12 together in a right-to-left title. Only isolate the displayed copy.
    static func keepingNumberSigns(_ title: String) -> String {
        guard title.contains("#"), hasRightToLeft(title) else { return title }
        return title.replacingOccurrences(
            of: #"(?<!\x{2066})#\p{Nd}+"#, with: "\u{2066}$0\u{2069}", options: .regularExpression)
    }

    /// `.natural` for words with no letter: a number, an emoji, a shortened link alone.
    static func of(_ text: some StringProtocol) -> NSWritingDirection {
        let text = prose(text)
        // Most replies have no right-to-left letter to count.
        guard hasRightToLeft(text) else { return side(of: text) ?? .natural }
        // Each sentence counts once, so one long quotation doesn't outvote the rest. A draw goes to
        // the words, then to the first of them.
        var sentences = 0
        var sentence = 0
        var total = 0
        var first = 0
        var onlyTechnical = false
        for word in text.split(whereSeparator: \.isWhitespace) {
            if let side = side(of: word) {
                if isTechnical(word) {
                    onlyTechnical = true
                } else {
                    let vote = side == .rightToLeft ? 1 : -1
                    if first == 0 { first = vote }
                    sentence += vote
                    total += vote
                }
            }
            if let last = word.last, ".?!؟。！".contains(last) {
                sentences += sentence.signum()
                sentence = 0
            }
        }
        sentences += sentence.signum()
        let vote = sentences != 0 ? sentences : total != 0 ? total : first
        if vote != 0 { return vote > 0 ? .rightToLeft : .leftToRight }
        return onlyTechnical ? .leftToRight : .natural
    }

    /// A styled paragraph's. Its inline code doesn't count: a command in an Arabic sentence is
    /// often most of its letters. Code alone reads as code.
    static func of(_ text: AttributedString) -> NSWritingDirection {
        var words = ""
        for run in text.runs {
            let isCode = run.inlinePresentationIntent?.contains(.code) == true
            words += isCode ? " " : String(text[run.range].characters)
        }
        let direction = of(words)
        return direction == .natural ? of(String(text.characters)) : direction
    }

    /// By its first letter, as SwiftUI's own text goes on iPhone: a marker drawn beside it must
    /// be on the side its words start from.
    static func startsRightToLeft(_ text: AttributedString) -> Bool {
        side(of: prose(String(text.characters))) == .rightToLeft
    }

    /// Without isolated words (a shortened link's label), which don't decide.
    private static func prose(_ text: some StringProtocol) -> String {
        var isolates = 0
        var kept = String.UnicodeScalarView()
        for scalar in text.unicodeScalars {
            switch scalar.value {
            case 0x0A, 0x0D, 0x2029:
                isolates = 0
                kept.append(scalar)
            case 0x2066...0x2068: isolates += 1
            case 0x2069: isolates = max(isolates - 1, 0)
            case _ where isolates > 0: continue
            default: kept.append(scalar)
            }
        }
        return String(kept)
    }

    /// The side its first letter, or a mark that says so, reads from.
    private static func side(of text: some StringProtocol) -> NSWritingDirection? {
        for scalar in text.unicodeScalars {
            switch scalar.value {
            case 0x200E: return .leftToRight
            case 0x200F, 0x061C: return .rightToLeft
            default:
                if scalar.properties.isAlphabetic { return isRightToLeft(scalar) ? .rightToLeft : .leftToRight }
            }
        }
        return nil
    }

    /// An address, a path, a command or a name: it says nothing of the sentence it's in.
    private static func isTechnical(_ word: Substring) -> Bool {
        let word = word.trimmingCharacters(in: CharacterSet(charactersIn: "()[]{}«»\"'.,،!?؟:;"))
        if word.contains("://") { return true }
        guard let start = word.unicodeScalars.first, word.unicodeScalars.allSatisfy(\.isASCII) else { return false }
        if "@#/$-~".unicodeScalars.contains(start) { return word.count > 1 }
        return word.contains("@") || word.contains("/") || word.contains("\\")
            // "docs.example.com" and "file.ts", not the end of a sentence.
            || word.dropFirst().dropLast().contains(".")
    }

    static func hasRightToLeft(_ text: some StringProtocol) -> Bool {
        text.unicodeScalars.contains(where: isRightToLeft)
    }

    /// The side a reply keeps, for what stands beside its words (its actions and reactions): its
    /// first block's that has one, so it doesn't change sides as the rest comes in.
    @MainActor static func ofReply(_ markdown: String) -> NSWritingDirection {
        if let known = replies.value(markdown) { return known }
        let direction = firstDirection(in: MarkdownBlock.blocks(of: markdown))
        replies.keep(direction, for: markdown)
        return direction
    }

    /// Remembered: every row asks each time it's made again.
    @MainActor private static var replies = RecentCache<String, NSWritingDirection>(limit: 500)

    private static func firstDirection(in blocks: [MarkdownBlock]) -> NSWritingDirection {
        for block in blocks {
            switch block {
            case .paragraph(let text), .heading(_, let text), .listItem(_, _, let text), .quote(let text):
                let direction = of(text)
                if direction != .natural { return direction }
            default: continue
            }
        }
        return .natural
    }

    /// The blocks Unicode sets aside for right-to-left scripts.
    private static func isRightToLeft(_ letter: Unicode.Scalar) -> Bool {
        switch letter.value {
        case 0x0590...0x08FF, 0xFB1D...0xFDFF, 0xFE70...0xFEFF, 0x10800...0x10FFF, 0x1E800...0x1EFFF: true
        default: false
        }
    }

    /// Gives each paragraph of `text` its own direction in a copy of `style`.
    static func apply(_ style: NSParagraphStyle, to text: NSMutableAttributedString) {
        let string = text.string as NSString
        var direction = NSWritingDirection.natural
        var start = 0
        while start < string.length {
            let range = string.paragraphRange(for: NSRange(location: start, length: 0))
            let paragraph = NSMutableParagraphStyle()
            paragraph.setParagraphStyle(style)
            let own = of(string.substring(with: range))
            // A line of only numbers or emoji stays with the one before it.
            if own != .natural { direction = own }
            paragraph.baseWritingDirection = direction
            text.addAttribute(.paragraphStyle, value: paragraph, range: range)
            start = NSMaxRange(range)
        }
    }
}

extension View {
    /// Each paragraph of the text inside reads from, and lines up with, its own side. The layout
    /// around it stays as it is.
    func naturalTextDirection() -> some View {
        writingDirection(strategy: .contentBased).multilineTextAlignment(strategy: .writingDirectionBased)
    }

    /// A list item or quote that reads right to left: its marker or bar on the right, from the
    /// right edge of the reply.
    @ViewBuilder func mirrored(_ rightToLeft: Bool) -> some View {
        if rightToLeft {
            frame(maxWidth: .infinity, alignment: .leading).environment(\.layoutDirection, .rightToLeft)
        } else {
            self
        }
    }
}
