#if os(macOS)
    import SwiftUI

    /// The web's buttons (`button.tsx`), as `.clickable(.bordered)`, `.clickable(.glass)` and
    /// `.inkProminent` draw them on the Mac.
    struct DesktopFilledButtonStyle: ButtonStyle {
        enum Tone {
            /// The one to press: ink, or red for one that deletes.
            case primary
            /// Any other, on a soft fill.
            case soft
            /// Over words or a picture, which mustn't show through.
            case floating
        }

        let tone: Tone
        /// As wide as there's room for.
        var fill = false
        /// Whatever size is set around it.
        var size: ControlSize?

        func makeBody(configuration: Configuration) -> some View {
            Filled(configuration: configuration, tone: tone, fill: fill, fixedSize: size)
        }

        /// Its least height, its words' size and the room beside them.
        static func metrics(_ size: ControlSize) -> (height: CGFloat, words: CGFloat, inset: CGFloat) {
            switch size {
            case .mini: (22, 11, 8)
            case .small: (26, 12, 10)
            case .large: (36, 14, 16)
            case .extraLarge: (40, 15, 20)
            default: (DesktopControls.cardButton, 13, 14)
            }
        }

        private struct Filled: View {
            let configuration: ButtonStyleConfiguration
            let tone: Tone
            let fill: Bool
            let fixedSize: ControlSize?
            @State private var isOver = false
            @Environment(\.isEnabled) private var isEnabled
            @Environment(\.controlSize) private var controlSize
            @Environment(\.appearsActive) private var appearsActive
            @Environment(\.colorSchemeContrast) private var contrast
            @Environment(\.accessibilityReduceMotion) private var reduceMotion

            private var isDestructive: Bool { configuration.role == .destructive }
            private var isHovered: Bool { isOver && isEnabled && appearsActive }

            var body: some View {
                let metrics = DesktopFilledButtonStyle.metrics(fixedSize ?? controlSize)
                let isShrunk = configuration.isPressed && !reduceMotion
                configuration.label
                    .scaledFont(size: metrics.words, weight: tone == .primary ? .semibold : .medium)
                    .foregroundStyle(words)
                    .padding(.horizontal, metrics.inset)
                    .zoomedFrame(minHeight: metrics.height)
                    .frame(maxWidth: fill ? .infinity : nil)
                    .background { surface }
                    .contentShape(Capsule())
                    .opacity(isEnabled ? 1 : 0.5)
                    .scaleEffect(isShrunk ? DesktopControls.pressedScale : 1)
                    .animation(DesktopControls.fade(reduceMotion), value: isShrunk)
                    .animation(DesktopControls.fade(reduceMotion), value: isHovered)
                    .onHover { isOver = $0 }
                    .clickable()
            }

            private var words: Color {
                if tone == .primary { return isDestructive ? .white : Theme.primaryInk }
                return isDestructive ? Theme.danger : Theme.ink
            }

            @ViewBuilder private var surface: some View {
                let isPressed = configuration.isPressed
                switch tone {
                case .primary:
                    // In a window behind others it stays filled, a little lighter.
                    Capsule().fill(isDestructive ? DesktopFormControls.dangerFill : Theme.primary)
                        .opacity(isPressed ? 0.8 : isHovered ? 0.9 : appearsActive ? 1 : 0.85)
                case .soft:
                    Capsule().fill(Theme.ink.opacity(isPressed ? 0.16 : isHovered ? 0.12 : 0.08))
                        .overlay { Capsule().strokeBorder(DesktopFormControls.edge(contrast), lineWidth: 1) }
                case .floating:
                    Capsule().fill(DesktopTokens.floating)
                        .overlay { Capsule().fill(Theme.ink.opacity(isPressed ? 0.1 : isHovered ? 0.06 : 0)) }
                        .overlay {
                            Capsule().strokeBorder(
                                contrast == .increased ? Theme.secondaryInk : Theme.border, lineWidth: 1)
                        }
                }
            }
        }
    }
#endif
