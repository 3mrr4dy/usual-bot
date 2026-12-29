import SwiftUI

/// `.borderedProminent` (or `.glassProminent` on something floating) in the app's ink, with a label
/// that reads on it: SwiftUI draws a prominent button's label white, and in dark mode ink is near
/// white. iPhone takes ink's own contrast colour for the label. The Mac draws the button itself, as
/// the web does, since its own goes unfilled in a window behind others whatever the label's colour.
struct InkProminentButtonStyle: PrimitiveButtonStyle {
    var glass = false

    func makeBody(configuration: Configuration) -> some View {
        #if os(macOS)
            Button(configuration)
                .buttonStyle(DesktopFilledButtonStyle(tone: .primary))
                .desktopFocusRing(in: Capsule())
        #else
            Group {
                if glass {
                    Button(configuration).buttonStyle(.glassProminent)
                } else {
                    Button(configuration).buttonStyle(.borderedProminent)
                }
            }
            .tint(Theme.primary)
            .foregroundStyle(Theme.primaryInk)
        #endif
    }
}

extension PrimitiveButtonStyle where Self == InkProminentButtonStyle {
    /// The primary button in content: Sign In, New Routine, Allow once.
    static var inkProminent: InkProminentButtonStyle { InkProminentButtonStyle() }
    /// The primary button floating over something, in glass.
    static var inkGlassProminent: InkProminentButtonStyle { InkProminentButtonStyle(glass: true) }
}

extension Theme {
    /// The tint for a prominent button the Mac draws itself, such as a sheet's in its toolbar: ink,
    /// and in dark mode a grey white text reads on.
    static let prominent = Color(light: 0x1C1C1C, dark: 0x636366)
}

extension View {
    /// The primary button, as `.inkProminent`: once iPhone's alone, now the same on both.
    func phoneInkProminent() -> some View {
        buttonStyle(.inkProminent)
    }
}
