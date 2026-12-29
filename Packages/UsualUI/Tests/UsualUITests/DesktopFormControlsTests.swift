import SwiftUI
import Testing

@testable import UsualUI

struct SliderScaleTests {
    private let speed = SliderScale(range: 0.75...2, step: 0.25)

    @Test func valuesSnapToStepsWithinTheRange() {
        #expect(speed.snapped(1.1) == 1)
        #expect(speed.snapped(1.2) == 1.25)
        #expect(speed.snapped(0) == 0.75)
        #expect(speed.snapped(9) == 2)
        // The steps don't divide the range: the end can still be chosen, and never passed.
        #expect(SliderScale(range: 0...1, step: 0.4).snapped(1) == 1)
    }

    @Test func keysStepAndStopAtTheEnds() {
        #expect(speed.moved(1, by: 1) == 1.25)
        #expect(speed.moved(2, by: 1) == 2)
        #expect(speed.moved(0.75, by: -1) == 0.75)
        #expect(speed.page == 1)
        #expect(SliderScale(range: 0...100, step: 1).page == 10)
    }

    @Test(arguments: [false, true]) func aPointGivesTheValueDrawnThere(rightToLeft: Bool) {
        for value in stride(from: 0.75, through: 2, by: 0.25) {
            let x = speed.position(of: value, width: 220, knob: 20, rightToLeft: rightToLeft)
            #expect((10...210).contains(x))
            #expect(speed.value(at: x, width: 220, knob: 20, rightToLeft: rightToLeft) == value)
        }
    }

    @Test func rightToLeftStartsAtTheRight() {
        #expect(speed.position(of: 0.75, width: 220, knob: 20, rightToLeft: true) == 210)
        #expect(speed.value(at: 0, width: 220, knob: 20, rightToLeft: true) == 2)
    }

    @Test func noRoomOrNoRangeIsSafe() {
        #expect(speed.value(at: 5, width: 10, knob: 20, rightToLeft: false) == 0.75)
        #expect(SliderScale(range: 1...1, step: 1).position(of: 1, width: 100, knob: 20, rightToLeft: false) == 10)
    }
}

struct SegmentTests {
    @Test func arrowsStopAtTheEnds() {
        let options = ["a", "b", "c"]
        #expect(segmentAfter("a", by: 1, in: options) == "b")
        #expect(segmentAfter("c", by: 1, in: options) == "c")
        #expect(segmentAfter("a", by: -1, in: options) == "a")
        // A choice that's no longer offered starts again at the first.
        #expect(segmentAfter("gone", by: 1, in: options) == "a")
        #expect(segmentAfter("gone", by: 1, in: []) == "gone")
    }
}

#if os(macOS)
    @MainActor struct ClickableToneTests {
        /// Toolbars, menus and alerts lay out `.automatic` themselves, and tinted glass takes its
        /// caller's colour.
        @Test func onlyBorderedAndPlainGlassAreDrawnByTheApp() {
            #expect(ClickableButtonStyle<BorderedButtonStyle>.desktopTone == .soft)
            #expect(ClickableButtonStyle<BorderedProminentButtonStyle>.desktopTone == .primary)
            #expect(ClickableButtonStyle<GlassButtonStyle>.desktopTone == .floating)
            #expect(ClickableButtonStyle<DefaultButtonStyle>.desktopTone == nil)
            #expect(ClickableButtonStyle<GlassProminentButtonStyle>.desktopTone == nil)
            #expect(ClickableButtonStyle<PlainButtonStyle>.desktopTone == nil)
        }
    }
#endif
