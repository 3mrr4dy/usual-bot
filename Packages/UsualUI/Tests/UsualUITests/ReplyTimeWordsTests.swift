import Foundation
import Testing

@testable import UsualUI

@MainActor
struct ReplyTimeWordsTests {
    @Test func aTimeReadsShortOnScreenAndInWordsToVoiceOver() {
        #expect(ReplyTimeWords.shown(134.6) == "2m 14s")
        #expect(ReplyTimeWords.spoken(46.7) == "46 seconds")
    }
}
