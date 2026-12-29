#if os(macOS)
    import CoreGraphics
    import HermesKit
    import Testing

    @testable import UsualUI

    /// Sessions as tabs in the main window: which are open, and where closing one goes.
    @MainActor struct SessionTabsTests {
        private let a = "session:default:a"
        private let b = "session:default:b"
        private let c = "session:default:c"
        private var all: Set<Contact.ID> { [a, b, c] }

        /// `ids` open in tabs, visited in that order.
        private func opened(_ ids: [Contact.ID]) -> SessionTabs {
            let tabs = SessionTabs()
            for id in ids {
                tabs.add(id)
                tabs.show(id, listed: all)
            }
            return tabs
        }

        @Test func aPlainPickTakesTheTabYouAreIn() {
            let tabs = opened([a])
            tabs.show(b, listed: all)
            #expect(tabs.ids == [b])
        }

        @Test func openingInANewTabGoesBesideTheCurrentOneAndNeverTwice() {
            let tabs = opened([a, b])
            tabs.show(a, listed: all)
            tabs.add(c)
            tabs.add(c)
            #expect(tabs.ids == [a, c, b])
        }

        @Test func aBlankTabIsOneAndItsSessionOpensBesideTheOthers() {
            let tabs = opened([a])
            tabs.addBlank()
            tabs.addBlank()
            tabs.show(SessionRef.newID, listed: all)
            #expect(tabs.isBlank && tabs.ids == [a])
            // The first message made it.
            tabs.show(b, listed: all)
            #expect(!tabs.isBlank && tabs.ids == [a, b])
        }

        @Test func newSessionIsATabOnlyAmongTabs() {
            let one = opened([a])
            one.show(SessionRef.newID, listed: all)
            #expect(!one.isBlank)
            let two = opened([a, b])
            two.show(SessionRef.newID, listed: all)
            #expect(two.isBlank)
            // Going back to one of them leaves the blank tab.
            two.show(a, listed: all)
            #expect(!two.isBlank && two.ids == [a, b])
        }

        @Test func closingGoesToTheTabYouWereInBefore() {
            let tabs = opened([a, b, c])
            tabs.show(a, listed: all)
            #expect(tabs.close(a, listed: all) == c)
            #expect(tabs.ids == [b, c])
            tabs.addBlank()
            #expect(tabs.close(SessionRef.newID, listed: all) == c)
            #expect(!tabs.isBlank)
        }

        @Test func aSessionTheGatewayNoLongerListsIsNeitherShownNorGoneTo() {
            let tabs = opened([a, b, c])
            #expect(tabs.open(listed: [a, c]) == [a, c])
            #expect(tabs.close(c, listed: [a, c]) == a)
        }

        @Test func onlySessionsBecomeTabs() {
            let tabs = SessionTabs()
            tabs.add("default")
            tabs.add(SessionRef.newID)
            #expect(tabs.ids.isEmpty)
        }

        @Test func pastTheMostTheOneLeftLongestGoes() {
            let ids = (0...SessionTabs.most).map { "session:default:\($0)" }
            let tabs = SessionTabs()
            for id in ids {
                tabs.add(id)
                tabs.show(id, listed: Set(ids))
            }
            #expect(tabs.ids == Array(ids.dropFirst()))
        }

        @Test(
            arguments: [
                (900, 2, 220, false), (528, 4, 116, true), (300, 1, 216, false),
            ] as [(CGFloat, Int, CGFloat, Bool)])
        func tabsShrinkThenTheStripScrolls(strip: CGFloat, count: Int, tab: CGFloat, isCrowded: Bool) {
            let fit = SessionTabFit(strip: strip, count: count)
            #expect(fit.tab == tab)
            #expect(fit.isCrowded == isCrowded)
        }
    }
#endif
