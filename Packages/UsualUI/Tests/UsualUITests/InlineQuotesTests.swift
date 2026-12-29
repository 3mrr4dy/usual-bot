import SwiftUI
import Testing

@testable import HermesKit
@testable import UsualUI

/// Quotes among your words: what the message box's field holds, what the draft keeps, and what's sent.
@MainActor struct InlineQuotesTests {
    private func quote(_ words: String, at: Int, mention: String? = nil) -> QuotedMessage {
        var quote = QuotedMessage(author: "Atlas", selection: words, mention: mention)
        quote.at = at
        return quote
    }

    @Test func aPillShowsTheFirstFewWords() {
        #expect(InlineQuotes.label(of: quote("fits best", at: 0)) == "fits best")
        #expect(InlineQuotes.label(of: quote("one two six ten a b c", at: 0)) == "one two six ten a…")
        #expect(InlineQuotes.label(of: quote("first\nsecond", at: 0)) == "first second")
        #expect(InlineQuotes.label(of: quote("هذا هو النص الذي اخترته من الرد", at: 0)).hasPrefix("هذا هو النص"))
        // Marks that turn text don't reach past the pill.
        #expect(InlineQuotes.label(of: quote("a\u{202E}b", at: 0)) == "ab")
    }

    @Test func theFieldsTextReadsBackAsTheDraft() {
        let quotes = [quote("fits best", at: 4), quote("النص العربي", at: 9), quote("at the end", at: 15)]
        let text = "Why مرحبا ok 👍"
        let value = InlineQuotes.value(text: text, quotes: quotes)
        let read = InlineQuotes.read(value, known: quotes)
        #expect(read.text == text)
        #expect(read.quotes == quotes)
        let marks = InlineQuotes.marks(in: value, quotes: quotes)
        #expect(marks.map { (value as NSString).substring(with: $0.range) } == quotes.map(InlineQuotes.token))
    }

    @Test func aTokenMissingAPieceGoesAltogether() {
        let quote = quote("fits best", at: 0)
        let token = InlineQuotes.token(of: quote)
        #expect(InlineQuotes.read("a " + token.dropLast() + " b", known: [quote]).text == "a  b")
        #expect(InlineQuotes.read("a " + token.dropFirst() + " b", known: [quote]).text == "a  b")
        // Marks of your own stay.
        #expect(InlineQuotes.read("a\u{2068}b\u{2069}", known: [quote]).text == "a\u{2068}b\u{2069}")
    }

    @Test func quotesThatReadAlikeAreToldApart() {
        let tokens = QuoteTokens()
        let first = tokens.hold([quote("one two six ten a and more", at: 0)], beside: [])
        let second = tokens.hold([quote("one two six ten a or less", at: 0)], beside: first)
        #expect(InlineQuotes.label(of: first[0]) == InlineQuotes.label(of: second[0]))
        #expect(InlineQuotes.token(of: first[0]) != InlineQuotes.token(of: second[0]))
    }

    @Test func undoBringsADeletedQuoteBack() {
        var text = "ab"
        var quotes = [quote("fits best", at: 1)]
        let tokens = QuoteTokens()
        let field = tokens.field(
            text: Binding(get: { text }, set: { text = $0 }), quotes: Binding(get: { quotes }, set: { quotes = $0 }))
        let before = field.wrappedValue
        field.wrappedValue = "ab"
        #expect(quotes.isEmpty)
        field.wrappedValue = before
        #expect(text == "ab")
        #expect(quotes.map(\.at) == [1])
        #expect(quotes.first?.lines == ["fits best"])
    }

    @Test func theCursorStepsOverAQuote() {
        let token = NSRange(location: 4, length: 10)
        func move(_ now: NSRange, from last: NSRange) -> NSRange {
            InlineQuotes.offTokens(now, from: last, tokens: [token])
        }
        #expect(move(NSRange(location: 5, length: 0), from: NSRange(location: 4, length: 0)).location == 14)
        #expect(move(NSRange(location: 13, length: 0), from: NSRange(location: 14, length: 0)).location == 4)
        #expect(move(NSRange(location: 2, length: 4), from: NSRange(location: 2, length: 2)) == NSRange(2..<14))
        #expect(move(NSRange(location: 2, length: 11), from: NSRange(location: 2, length: 12)) == NSRange(2..<4))
    }

    @Test func aSentMessageHasEveryWordYouPicked() {
        let long = "one two three four five six seven"
        // Inside a sentence, in quotation marks.
        #expect([quote(long, at: 4)].message("Why ?") == "Why “\(long)”?")
        // Starting a line, a quote of its own.
        #expect([quote(long, at: 0)].message(" Why?") == "> Atlas: \(long)\n\nWhy?")
        #expect([quote(long, at: 4)].message("Hi.\n Why?") == "Hi.\n\n> Atlas: \(long)\n\nWhy?")
        #expect([quote("a\nb", at: 4)].message("See  ok") == "See\n\n> Atlas: a\n> b\n\nok")
        // In a room it still addresses the Bot.
        #expect([quote("fast", at: 0, mention: "atlas")].message(" Why?") == "> Atlas: fast\n\n@atlas Why?")
    }
}

#if os(macOS)
    import AppKit

    /// Words you pick go in the box at its cursor, as typing would put them there.
    @MainActor @Suite(.serialized, .hostedTimeLimit) struct QuoteFieldTests {
        @Observable final class Draft {
            var text = "Why now?"
            var quotes: [QuotedMessage] = []
            let tokens = QuoteTokens()
        }

        private struct BoxHost: View {
            @Bindable var draft: Draft
            var body: some View {
                MessageBox(
                    conversation: "atlas", text: draft.tokens.field(text: $draft.text, quotes: $draft.quotes),
                    placeholder: "Message", isRunning: false, canSend: true, stopLabel: "Stop",
                    quotes: $draft.quotes, quoteTokens: draft.tokens, startCall: {}, send: { _ in }, stop: {},
                    now: { Date(timeIntervalSinceReferenceDate: 0) }
                )
                .transaction { $0.disablesAnimations = true }
                .frame(width: 600)
            }
        }

        @Test func pickedWordsGoInAtTheCursorAndUndoTakesThemOut() async throws {
            let draft = Draft()
            let window = FocusWindow.make(width: 760, height: 300, style: [.borderless])
            let editor = try KeyWindow.focusField(in: window, showing: BoxHost(draft: draft))
            // The field starts watching its editor a turn after focus.
            for _ in 0..<20 { await Task.yield() }
            editor.setSelectedRange(NSRange(location: 3, length: 0))

            draft.quotes.add(QuotedMessage(author: "Atlas", selection: "fits best"))
            try await poll("the quote in the box", step: { window.contentView?.layoutSubtreeIfNeeded() }) {
                draft.quotes.first?.isPlaced == true
            }
            #expect(draft.text == "Why  now?")
            #expect(draft.quotes.map(\.at) == [4])
            #expect(draft.quotes.message(draft.text) == "Why “fits best” now?")

            let live = try #require(window.firstResponder as? NSTextView)
            live.undoManager?.undo()
            try await poll("undo", step: { window.contentView?.layoutSubtreeIfNeeded() }) { draft.quotes.isEmpty }
            #expect(draft.text == "Why now?")
        }
    }
#endif
