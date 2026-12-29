import SwiftUI

/// An icon with no glass behind it, for the message box's quiet buttons and the Mac's hover bar:
/// glass around them read as a row of filled discs. `inset` keeps the spot a glass button took, so
/// the whole circle stays clickable.
struct BareButtonStyle: ButtonStyle {
    var inset: CGFloat = 0
    /// A quiet disc behind the icon: the message box's secondary buttons.
    var filled = false
    /// The disc's colour, where it isn't the quiet buttons' own.
    var fill: Color?

    func makeBody(configuration: Configuration) -> some View {
        BareLabel(configuration: configuration, inset: inset, filled: filled, custom: fill)
    }

    private struct BareLabel: View {
        let configuration: Configuration
        let inset: CGFloat
        let filled: Bool
        let custom: Color?
        @Environment(\.isEnabled) private var isEnabled
        #if os(macOS)
            @State private var isOver = false
            @Environment(\.accessibilityReduceMotion) private var reduceMotion
            @Environment(\.colorSchemeContrast) private var contrast
        #endif

        #if os(macOS)
            /// The web's disc (`composer-disc`): the text's colour thinned, a step stronger under the
            /// pointer. In a colour of its own it brightens instead. It gives a little when pressed.
            var body: some View {
                let isLit = isOver && isEnabled
                configuration.label
                    .padding(inset)
                    .background {
                        Circle()
                            .fill(custom ?? Theme.ink.opacity(filled ? (isLit ? 0.14 : 0.08) : (isLit ? 0.08 : 0)))
                            .brightness(custom != nil && isLit ? 0.05 : 0)
                            .animation(DesktopControls.fade(reduceMotion), value: isLit)
                    }
                    .overlay {
                        if filled, custom == nil, contrast == .increased {
                            Circle().strokeBorder(DesktopFormControls.edge(contrast), lineWidth: 1)
                                .allowsHitTesting(false)
                        }
                    }
                    .onHover { isOver = $0 }
                    .contentShape(Circle())
                    .opacity(isEnabled ? 1 : 0.4)
                    .scaleEffect(configuration.isPressed && !reduceMotion ? 0.88 : 1)
                    .brightness(configuration.isPressed && reduceMotion ? -0.08 : 0)
                    .animation(.snappy(duration: 0.15), value: configuration.isPressed)
                    .clickable()
            }
        #else
            /// A set colour, not `.fill`: that one follows the label's style, and a menu's label
            /// (Attach) came out darker than a button's.
            private static let fill = Color(uiColor: .secondarySystemFill)

            var body: some View {
                configuration.label
                    .padding(inset)
                    .background { if filled { Circle().fill(custom ?? Self.fill) } }
                    .contentShape(Circle())
                    .opacity(!isEnabled ? 0.4 : configuration.isPressed ? 0.6 : 1)
                    .clickable()
            }
        #endif
    }
}

extension ButtonStyle where Self == BareButtonStyle {
    static var bare: BareButtonStyle { BareButtonStyle() }
    static func bare(inset: CGFloat, filled: Bool = false) -> BareButtonStyle {
        BareButtonStyle(inset: inset, filled: filled)
    }
}
