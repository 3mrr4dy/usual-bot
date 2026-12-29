#if os(macOS)
    import Testing

    @testable import UsualUI

    /// Typing at an open select.
    struct SelectTypingTests {
        private let start = ContinuousClock.now
        private let names = ["Automatic", "Arabic", "Élan", "أحمد", "إدارة", "Follow System"]

        @Test func lettersNarrowUntilAPause() {
            var typing = SelectTyping()
            #expect(typing.type("a", at: start, names: names, from: nil) == 0)
            #expect(typing.type("r", at: start + .milliseconds(300), names: names, from: 0) == 1)
            #expect(typing.type("f", at: start + .milliseconds(1400), names: names, from: 1) == 5)
            #expect(typing.isUnderWay(at: start + .milliseconds(1500)))
            #expect(typing.type(" ", at: start + .milliseconds(1500), names: names, from: 5) == nil)
        }

        @Test func theSameLetterGoesToTheNextAndRoundAgain() {
            var typing = SelectTyping()
            #expect(typing.type("a", at: start, names: names, from: 0) == 1)
            #expect(typing.type("a", at: start + .milliseconds(200), names: names, from: 1) == 0)
        }

        @Test func accentsAndArabicSpellingDoNotCount() {
            var typing = SelectTyping()
            #expect(typing.type("e", at: start, names: names, from: nil) == 2)
            var arabic = SelectTyping()
            #expect(arabic.type("ا", at: start, names: names, from: 0) == 3)
            #expect(arabic.type("د", at: start + .milliseconds(200), names: names, from: 3) == 4)
            #expect(arabic.type("ارة", at: start + .milliseconds(400), names: names, from: 4) == 4)
        }

        @Test func keysThatTypeNothingAreLeftAlone() {
            #expect(["a", "أ", "5"].allSatisfy { SelectTyping.isName($0) })
            #expect(!["", " ", "\t", "\r", "\u{1B}", "\u{F700}"].contains { SelectTyping.isName($0) })
        }
    }
#endif
