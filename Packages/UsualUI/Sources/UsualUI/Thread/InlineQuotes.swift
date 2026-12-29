import HermesKit
import SwiftUI

/// Words picked from a message, inside the text you're writing (the Mac; the web does the same in
/// `inlineQuotes.ts`). The box is a plain text field, so typing, undo and input methods stay the
/// system's own. A quote is a short run of characters in it, its token: “the first few wor…”.
/// `QuoteField` keeps it whole and draws its pill.
///
/// Tokens live only in the field. The draft keeps your words alone and says where each quote goes
/// (`QuotedMessage.at`), so nothing that reads, syncs or sends a draft meets one.
enum InlineQuotes {
    /// An isolate, so an Arabic quote in an English line (or the other way) moves none of the words
    /// round it, and doesn't decide which way your message reads.
    private static let open = "\u{2068}"
    private static let close = "\u{2069}"
    /// The speech bubble's room, and the pill's at its other end. None of a token's spaces may break a line.
    static let slot = "\u{2007}\u{2007}"
    private static let tail = "\u{202F}"
    /// Has no width: tells two quotes that read alike apart.
    private static let joiner = "\u{2060}"

    private static let maxWords = 5
    /// In letters; a Chinese character or an emoji is as wide as two.
    private static let maxWidth = 20

    /// The first few words of a quote, with "…" when there's more.
    static func label(of quote: QuotedMessage) -> String {
        // Marks that turn text would reach past the token.
        let plain = String(
            String.UnicodeScalarView(
                quote.lines.joined(separator: " ").unicodeScalars.filter { !turnsText($0) }))
        let words = plain.split(whereSeparator: \.isWhitespace)
        var label = ""
        var width = 0
        for letter in words.prefix(maxWords).joined(separator: " ") {
            width += isWide(letter) ? 2 : 1
            if width > maxWidth { break }
            label.append(letter)
        }
        if label == words.joined(separator: " ") { return label }
        return label.trimmingCharacters(in: .whitespaces) + "…"
    }

    private static func turnsText(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.value {
        case 0x200E, 0x200F, 0x202A...0x202E, 0x2060, 0x2066...0x2069: true
        default: false
        }
    }

    private static func isWide(_ letter: Character) -> Bool {
        guard let scalar = letter.unicodeScalars.first else { return false }
        switch scalar.value {
        case 0x1100...0x115F, 0x2E80...0xA4CF, 0xAC00...0xD7A3, 0xF900...0xFAFF, 0xFE30...0xFE6F, 0xFF00...0xFF60:
            return true
        default: return scalar.properties.isEmojiPresentation
        }
    }

    static func token(of quote: QuotedMessage) -> String {
        let words = label(of: quote).replacingOccurrences(of: " ", with: "\u{00A0}")
        return open + slot + "“\(words)”" + tail + String(repeating: joiner, count: quote.twin) + close
    }

    /// A quote in the field's text, and where.
    struct Mark: Equatable {
        let quote: QuotedMessage
        let range: NSRange
    }

    /// The field's text: your words, with the quotes' tokens among them.
    static func value(text: String, quotes: [QuotedMessage]) -> String {
        let placed = inOrder(quotes)
        guard !placed.isEmpty else { return text }
        let value = NSMutableString(string: text)
        var added = 0
        let length = value.length
        for quote in placed {
            let token = token(of: quote)
            value.insert(token, at: min(quote.at ?? 0, length) + added)
            added += token.utf16.count
        }
        return value as String
    }

    /// Where the quotes are in `value`, looked for in their order rather than counted to: the field
    /// can be a letter ahead of the draft. One it doesn't have, as when it has just been typed over,
    /// is left out.
    static func marks(in value: String, quotes: [QuotedMessage]) -> [Mark] {
        let value = value as NSString
        var from = 0
        return inOrder(quotes).compactMap { quote in
            let range = value.range(
                of: token(of: quote), options: .literal, range: NSRange(location: from, length: value.length - from))
            guard range.location != NSNotFound else { return nil }
            from = NSMaxRange(range)
            return Mark(quote: quote, range: range)
        }
    }

    /// Those with a place, first to last. Two in one place keep their order.
    private static func inOrder(_ quotes: [QuotedMessage]) -> [QuotedMessage] {
        quotes.filter(\.isPlaced).enumerated()
            .sorted { ($0.element.at ?? 0, $0.offset) < ($1.element.at ?? 0, $1.offset) }
            .map(\.element)
    }

    /// The field's value read back into your words and the quotes among them. `known`: every quote
    /// it may hold, as undo brings back one you deleted. A token with a piece missing goes
    /// altogether: half a quote is nobody's words.
    static func read(_ value: String, known: [QuotedMessage]) -> (text: String, quotes: [QuotedMessage]) {
        guard !known.isEmpty else { return (value, []) }
        let tokens = known.map { ($0, Array(token(of: $0).utf16)) }
        let value = Array(value.utf16)
        let first = open.utf16.first
        let last = close.utf16.first
        var text: [UInt16] = []
        var quotes: [QuotedMessage] = []
        var index = 0
        while index < value.count {
            if value[index] == first {
                let rest = value[index...]
                if let (quote, token) = tokens.first(where: { rest.starts(with: $0.1) }) {
                    var placed = quote
                    placed.at = text.count
                    quotes.append(placed)
                    index += token.count
                    continue
                }
                // The mark alone may be your own.
                let broken = tokens.map { shared(rest, $0.1[...]) }.max() ?? 0
                if broken > 1 {
                    index += broken
                    continue
                }
            } else if value[index] == last {
                // Reversed, up to the last whole quote.
                let since = (text[(quotes.last?.at ?? 0)...] + [value[index]]).reversed()
                let broken = tokens.map { shared(since, $0.1.reversed()) }.max() ?? 0
                if broken > 1 {
                    text.removeLast(broken - 1)
                    index += 1
                    continue
                }
            }
            text.append(value[index])
            index += 1
        }
        return (String(decoding: text, as: UTF16.self), quotes)
    }

    private static func shared<A: Sequence<UInt16>, B: Sequence<UInt16>>(_ a: A, _ b: B) -> Int {
        zip(a, b).prefix { $0 == $1 }.count
    }

    /// A selection moved off the inside of tokens, given where it was: the cursor steps over one, the
    /// way it was going, and a selection takes in or lets go of a whole one.
    static func offTokens(_ now: NSRange, from last: NSRange, tokens: [NSRange]) -> NSRange {
        func inside(_ at: Int) -> NSRange? { tokens.first { at > $0.location && at < NSMaxRange($0) } }
        let from = inside(now.location)
        let to = inside(NSMaxRange(now))
        guard now.length > 0 else {
            guard let from else { return now }
            let forward =
                NSMaxRange(last) <= from.location
                || last.location < NSMaxRange(from) && now.location - from.location >= NSMaxRange(from) - now.location
            return NSRange(location: forward ? NSMaxRange(from) : from.location, length: 0)
        }
        let start = from.map { now.location > last.location ? NSMaxRange($0) : $0.location } ?? now.location
        let end = to.map { NSMaxRange(now) < NSMaxRange(last) ? $0.location : NSMaxRange($0) } ?? NSMaxRange(now)
        return NSRange(location: start, length: max(end - start, 0))
    }
}

/// The quotes a pane's message box has held, by their tokens: undo, or a paste in another chat,
/// brings one back whole.
@MainActor final class QuoteTokens {
    private var held: [QuotedMessage] = []
    private static let most = 100

    /// `quotes` ready to go in the field: each with a token no other quote has.
    func hold(_ quotes: [QuotedMessage], beside current: [QuotedMessage]) -> [QuotedMessage] {
        quotes.map { quote in
            var quote = quote
            quote.at = 0
            quote.twin = 0
            let others = Set(
                (held + current.filter(\.isPlaced)).filter { !$0.isSameQuote(as: quote) }
                    .map(InlineQuotes.token))
            while others.contains(InlineQuotes.token(of: quote)) { quote.twin += 1 }
            keep(quote)
            return quote
        }
    }

    private func keep(_ quote: QuotedMessage) {
        let token = InlineQuotes.token(of: quote)
        held.removeAll { InlineQuotes.token(of: $0) == token }
        held.append(quote)
        if held.count > Self.most { held.removeFirst() }
    }

    /// The field's text for a draft kept as `text` and `quotes`.
    func field(text: Binding<String>, quotes: Binding<[QuotedMessage]>) -> Binding<String> {
        Binding(
            get: { InlineQuotes.value(text: text.wrappedValue, quotes: quotes.wrappedValue) },
            set: { [self] value in
                let current = quotes.wrappedValue
                let placed = current.filter(\.isPlaced)
                placed.forEach(keep)
                // This draft's own first: they're what its tokens mean.
                let read = InlineQuotes.read(value, known: placed + held)
                if text.wrappedValue != read.text { text.wrappedValue = read.text }
                let next = current.filter { !$0.isPlaced } + read.quotes
                if next != current { quotes.wrappedValue = next }
            })
    }
}

extension Binding<[QuotedMessage]> {
    /// Only what waits above the message box; the ones among your words stay as they are.
    @MainActor var aboveTheBox: Binding<[QuotedMessage]> {
        Binding(
            get: { wrappedValue.filter { $0.at == nil } },
            set: { next in wrappedValue = next + wrappedValue.filter { $0.at != nil } })
    }
}
