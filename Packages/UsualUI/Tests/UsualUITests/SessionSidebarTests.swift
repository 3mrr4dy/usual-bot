#if os(macOS)
    import Foundation
    import Testing

    @testable import UsualUI

    struct SessionSidebarTests {
        @Test func sessionsGoUnderTheDayTheyWereLastUsed() throws {
            let calendar = Calendar.current
            let now = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 29, hour: 9)))
            func age(daysAgo days: Int) throws -> SessionAge {
                SessionAge(try #require(calendar.date(byAdding: .day, value: -days, to: now)), now: now)
            }
            #expect(try age(daysAgo: 0) == .today)
            #expect(try age(daysAgo: 1) == .yesterday)
            #expect(try age(daysAgo: 7) == .week)
            #expect(try age(daysAgo: 8) == .month)
            #expect(try age(daysAgo: 31) == .older)
            #expect(SessionAge(nil, now: now) == .older)
        }

        @Test func aNumberSignStaysBeforeItsNumberInArabic() {
            let title = TextDirection.keepingNumberSigns("جلسة #2")
            #expect(title == "جلسة \u{2066}#2\u{2069}")
            #expect(TextDirection.of(title) == .rightToLeft)
            #expect(TextDirection.keepingNumberSigns("Plan # two") == "Plan # two")
        }
    }
#endif
