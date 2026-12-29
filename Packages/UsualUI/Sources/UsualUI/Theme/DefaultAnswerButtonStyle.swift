import SwiftUI

extension View {
    /// The answer a card gives when you press Return, such as Allow once: filled in ink, white on
    /// black in light mode and black on white in dark, on both platforms. The Mac's is the size of a
    /// card's other buttons beside it (`DesktopPillStyle`), whatever control size is set around it.
    @ViewBuilder func defaultAnswerButton(fill: Bool = false) -> some View {
        #if os(macOS)
            buttonStyle(DesktopFilledButtonStyle(tone: .primary, fill: fill, size: .regular))
                .desktopFocusRing(in: Capsule())
        #else
            cardButton(prominent: true, fill: fill)
        #endif
    }
}
