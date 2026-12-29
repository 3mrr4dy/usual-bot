import Testing

@testable import UsualUI

/// What of a session's unfinished answer shows.
struct StreamedTextTests {
    @Test(arguments: [
        // Half a word waits, in Arabic too.
        ("Tests pas", "Tests"), ("Tests pass ", "Tests pass"), ("Done.", "Done."), ("تم تجهيز الاخت", "تم تجهيز"),
        // So does what could still be something else.
        ("Total\n- ", "Total"), ("See\nMEDIA:/tmp/a b ", "See"), ("Look\n::preview{file=\"a b ", "Look"),
        ("Read [the guide](https://example.com/a", "Read"), ("Open https://example.com/a", "Open"),
        ("Costs\n| Plan | Price |\n", "Costs\n| Plan | Price |"), ("Costs\n| Plan | Pr", "Costs"),
        ("Seen <!-- hidden ", "Seen"),
        // Bold and code are drawn as they'll be, not as their signs.
        ("It is **very good ", "It is **very good**"), ("Run `swift test ", "Run `swift test`"),
    ])
    func theEndWaits(draft: String, shown: String) {
        #expect(StreamedText.shown(draft) == shown)
    }

    @Test func filesWaitForTheFinishedMessage() {
        let blocks = StreamedText.blocks(of: "Here.\nMEDIA:/tmp/plan.png\nMore words.")
        #expect(blocks.count == 2)
        #expect(!blocks.contains { if case .media = $0 { true } else { false } })
    }

    @Test func nothingShowsBeforeTheFirstWord() {
        #expect(StreamedText.blocks(of: "").isEmpty)
        #expect(StreamedText.blocks(of: "He").isEmpty)
    }
}
