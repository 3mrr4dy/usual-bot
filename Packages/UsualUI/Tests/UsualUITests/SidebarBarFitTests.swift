#if os(macOS)
    import CoreGraphics
    import Testing

    @testable import UsualUI

    /// The sidebar's bar beside the window buttons, at the widths a list can have.
    struct SidebarBarFitTests {
        @Test(arguments: [(220, false), (250, false), (380, true)] as [(CGFloat, Bool)])
        func searchAndNewAlwaysFitAndCollapseWhereThereIsRoom(sidebar: CGFloat, toggle: Bool) {
            let fit = SidebarBarFit(sidebar: sidebar, hasSwitch: true, showsSessions: false)
            #expect(fit.showsNew && fit.showsSearch)
            #expect(fit.showsToggle == toggle)
        }

        @Test func aZoomedOutNarrowListDropsButtonsRatherThanOverlap() {
            let fit = SidebarBarFit(sidebar: 220 * 0.9, hasSwitch: true, showsSessions: false)
            #expect(fit.showsNew && !fit.showsSearch && !fit.showsToggle)
        }
    }
#endif
