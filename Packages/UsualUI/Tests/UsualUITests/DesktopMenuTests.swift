#if os(macOS)
    import CoreGraphics
    import Testing

    @testable import UsualUI

    /// The Mac's own menus, without opening one: what they hold, the keys, and where they go.
    @MainActor struct DesktopMenuTests {
        private func row(_ title: String, icon: String? = "star", isDisabled: Bool = false) -> DesktopMenuEntry {
            .action(title, systemImage: icon, isDisabled: isDisabled) {}
        }

        // MARK: Rows

        @Test func separatorsLeftByMissingItemsGo() {
            let entries: [DesktopMenuEntry] = [
                .separator, row("Copy"), .separator, .separator, row("Export"), .separator,
            ]
            #expect(entries.tidied.map(\.isSeparator) == [false, true, false])
            #expect([DesktopMenuEntry.separator].tidied.isEmpty)
        }

        @Test func iconsShowOnlyWhenEveryRowHasOne() {
            #expect([row("Copy"), .note("Here only"), .separator, row("Export")].showIcons)
            #expect(![row("Copy"), row("Export", icon: nil)].showIcons)
            #expect(![DesktopMenuEntry.note("Nothing here")].showIcons)
        }

        @Test func aDisabledRowAHeadingAndANoteCantBeChosen() {
            let entries: [DesktopMenuEntry] = [
                .heading("Atlas"), row("Copy"), row("Export", isDisabled: true), .note("Offline"),
                .menu("Mute", entries: [row("For 1 Hour")]),
            ]
            #expect(entries.map(\.choosable) == [nil, "Copy", nil, nil, "Mute"])
        }

        // MARK: The keyboard

        @Test func arrowsPassWhatCantBeChosenAndStopAtTheEnds() {
            let titles = [nil, "Copy", nil, "Export", nil]
            #expect(DesktopMenuSteps.move(1, from: nil, in: titles) == 1)
            #expect(DesktopMenuSteps.move(-1, from: nil, in: titles) == 3)
            #expect(DesktopMenuSteps.move(1, from: 1, in: titles) == 3)
            #expect(DesktopMenuSteps.move(1, from: 3, in: titles) == 3)
            #expect(DesktopMenuSteps.move(-1, from: 1, in: titles) == 1)
            #expect(DesktopMenuSteps.move(1, from: nil, in: [nil]) == nil)
        }

        @Test func typingFindsARow() {
            let titles = ["Pin", "Rename", nil, "Restore", "Élan", "نسخ الرابط"]
            #expect(DesktopMenuSteps.find("r", from: nil, in: titles) == 1)
            // The same letter again goes on to the next, and round.
            #expect(DesktopMenuSteps.find("r", from: 1, in: titles) == 3)
            #expect(DesktopMenuSteps.find("rr", from: 3, in: titles) == 1)
            #expect(DesktopMenuSteps.find("res", from: 1, in: titles) == 3)
            #expect(DesktopMenuSteps.find("ren", from: 1, in: titles) == 1)
            #expect(DesktopMenuSteps.find("e", from: nil, in: titles) == 4)
            #expect(DesktopMenuSteps.find("نس", from: nil, in: titles) == 5)
            #expect(DesktopMenuSteps.find("z", from: 1, in: titles) == nil)
        }

        private func key(
            _ code: UInt16, _ characters: String = "", rightToLeft: Bool = false, isTyping: Bool = false
        ) -> DesktopMenuKey {
            DesktopMenuKey(code: code, characters: characters, rightToLeft: rightToLeft, isTyping: isTyping)
        }

        @Test func theArrowsAcrossFollowTheReadingDirection() {
            #expect(key(124) == .openSubmenu)
            #expect(key(123) == .back)
            #expect(key(123, rightToLeft: true) == .openSubmenu)
            #expect(key(124, rightToLeft: true) == .back)
        }

        @Test func spaceChoosesUnlessANameIsBeingTyped() {
            #expect(key(49, " ") == .choose)
            #expect(key(49, " ", isTyping: true) == .type(" "))
            #expect(key(36, "\r") == .choose)
            #expect(key(53, "\u{1B}") == .close)
            #expect(key(0, "a") == .type("a"))
            // Tab and a function key are kept, and do nothing.
            #expect(key(48, "\t") == .nothing)
            #expect(key(122, "\u{F704}") == .nothing)
        }

        // MARK: Where it goes

        private let screen = CGRect(x: 0, y: 0, width: 1000, height: 800)
        private let size = CGSize(width: 200, height: 300)

        @Test func aMenuHangsUnderItsButtonByItsStartOrEnd() {
            let button = CGRect(x: 400, y: 700, width: 72, height: 36)
            func frame(_ alignment: DesktopFloatPlacement.Alignment, rightToLeft: Bool = false) -> CGRect {
                DesktopFloatPlacement.dropdown(
                    size: size, anchor: button, alignment: alignment, rightToLeft: rightToLeft, within: screen)
            }
            #expect(frame(.start) == CGRect(x: 400, y: 394, width: 200, height: 300))
            #expect(frame(.end).maxX == button.maxX)
            #expect(frame(.start, rightToLeft: true).maxX == button.maxX)
            #expect(frame(.end, rightToLeft: true).minX == button.minX)
        }

        @Test func aMenuGoesOverAButtonAtTheFootAndStaysOnScreen() {
            let button = CGRect(x: 950, y: 20, width: 40, height: 28)
            let frame = DesktopFloatPlacement.dropdown(
                size: size, anchor: button, alignment: .start, within: screen)
            #expect(frame.minY == button.maxY + DesktopFloat.gap)
            #expect(frame.maxX == screen.maxX - DesktopFloat.margin)
        }

        @Test func aMenuTooTallForEitherSideIsShortened() {
            let button = CGRect(x: 100, y: 500, width: 40, height: 28)
            let frame = DesktopFloatPlacement.dropdown(
                size: CGSize(width: 200, height: 2000), anchor: button, alignment: .start, within: screen)
            #expect(frame.maxY == button.minY - DesktopFloat.gap)
            #expect(frame.minY == screen.minY + DesktopFloat.margin)
        }

        @Test func aSubmenuOpensTheWayTheWordsRunOrWhereTheresRoom() {
            func frame(menuAt x: CGFloat, rightToLeft: Bool = false) -> CGRect {
                let menu = CGRect(x: x, y: 300, width: 200, height: 300)
                let row = CGRect(x: x, y: 500, width: 200, height: 34)
                return DesktopFloatPlacement.submenu(
                    size: size, row: row, menu: menu, rightToLeft: rightToLeft, within: screen)
            }
            #expect(frame(menuAt: 400).minX == 604)
            #expect(frame(menuAt: 400, rightToLeft: true).maxX == 396)
            #expect(frame(menuAt: 750).maxX == 746)
            #expect(frame(menuAt: 50, rightToLeft: true).minX == 254)
            // Its first row is level with the one that opened it.
            #expect(frame(menuAt: 400).maxY == 534 + DesktopFloat.padding)
        }

        @Test func aPointerOnItsWayToASubmenuKeepsItOpen() {
            let submenu = CGRect(x: 604, y: 240, width: 200, height: 300)
            let apex = CGPoint(x: 500, y: 517)
            #expect(DesktopFloatPlacement.isHeading(CGPoint(x: 550, y: 470), from: apex, to: submenu))
            #expect(!DesktopFloatPlacement.isHeading(CGPoint(x: 500, y: 470), from: apex, to: submenu))
            #expect(!DesktopFloatPlacement.isHeading(CGPoint(x: 450, y: 500), from: apex, to: submenu))
            // One that opened on the left.
            let left = CGRect(x: 100, y: 240, width: 200, height: 300)
            #expect(DesktopFloatPlacement.isHeading(CGPoint(x: 400, y: 470), from: apex, to: left))
        }
    }
#endif
