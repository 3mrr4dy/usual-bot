#if os(macOS)
    import SwiftUI

    /// How the Mac's own controls look and answer the pointer and the keyboard, with the web app's
    /// sizes and timings (`IconButton.tsx`, `button.tsx`, `SessionSidebar.tsx`, `chatHeader.css`).
    /// Colours come from `Theme`, corners from `DesktopTokens`.
    enum DesktopControls {
        /// A plain icon button, and the glyph in it.
        static let icon: CGFloat = 36
        static let iconGlyph: CGFloat = 15
        /// A session's row, and its corners: a little tighter than a chat's 12.
        static let row: CGFloat = 36
        static let rowRadius: CGFloat = 10
        /// A card's button.
        static let cardButton: CGFloat = 30
        /// How far a button shrinks as it's pressed. One that opens a menu stays its size: the menu
        /// is placed against it as it's pressed.
        static let pressedScale: CGFloat = 0.97

        /// The bars above a message box, over the pane's own colour; and a chip under the pointer.
        static let statusWash = Color(light: 0x111111, dark: 0xF0F0F0, lightOpacity: 0.055, darkOpacity: 0.09)

        /// For colours and fades. Under Reduce Motion they change at once.
        static func fade(_ reduceMotion: Bool, _ duration: Double = 0.1) -> Animation? {
            reduceMotion ? nil : .easeOut(duration: duration)
        }
    }

    // MARK: - Words

    /// The sidebar's text styles, by what the words are for.
    enum DesktopText {
        /// The account's name.
        case name
        /// The line under it.
        case subline
        /// A session's name.
        case row
        /// A heading over rows, and what a row says at its end.
        case caption

        var size: CGFloat {
            switch self {
            case .name: 13.5
            case .subline: 11.5
            case .row: 14
            case .caption: 12
            }
        }

        var weight: Font.Weight? { self == .name ? .medium : nil }
        var color: Color { self == .name || self == .row ? Theme.ink : Theme.secondaryInk }
    }

    extension View {
        /// `weight` and `color` where these words stand out from, or behind, their style.
        func desktopText(_ style: DesktopText, weight: Font.Weight? = nil, color: Color? = nil) -> some View {
            scaledFont(size: style.size, weight: weight ?? style.weight)
                .foregroundStyle(color ?? style.color)
        }
    }

    // MARK: - Dots

    /// A small dot: a state, or something new. `edge` rings it in what's behind it, where it sits
    /// on something. It says nothing to VoiceOver: what it's on does.
    struct DesktopDot: View {
        let color: Color
        var size: CGFloat = 8
        var edge: Color?
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            Circle()
                .fill(color)
                .zoomedFrame(width: size, height: size)
                .overlay { if let edge { Circle().strokeBorder(edge, lineWidth: 2) } }
                .animation(DesktopControls.fade(reduceMotion, 0.2), value: color)
                .accessibilityHidden(true)
        }
    }

    // MARK: - Keyboard focus

    /// The web's ring: 3 pt of its blue at half strength around a button, 2 pt of it whole inside a
    /// row, which would touch the rows beside it.
    private struct DesktopFocusRing<Outline: InsettableShape>: ViewModifier {
        let shape: Outline
        let isInside: Bool
        @FocusState private var isFocused: Bool
        @Environment(\.colorSchemeContrast) private var contrast

        func body(content: Content) -> some View {
            content
                .focused($isFocused)
                .focusEffectDisabled()
                .overlay {
                    if isFocused {
                        ring.allowsHitTesting(false).accessibilityHidden(true)
                    }
                }
        }

        @ViewBuilder private var ring: some View {
            if isInside {
                shape.strokeBorder(Theme.newLine, lineWidth: 2)
            } else {
                // Inset by minus its width, so all of it is outside the button.
                shape.inset(by: -3)
                    .strokeBorder(Theme.newLine.opacity(contrast == .increased ? 1 : 0.5), lineWidth: 3)
            }
        }
    }

    extension View {
        /// The keyboard's place, in place of the system's ring. Set on the button itself, after its
        /// style: it's the button that takes the focus.
        func desktopFocusRing(in shape: some InsettableShape, inside: Bool = false) -> some View {
            modifier(DesktopFocusRing(shape: shape, isInside: inside))
        }
    }

    // MARK: - Fills

    /// What a row or button shows behind it: nothing, a wash under the pointer, or a fill while
    /// it's chosen or open.
    private struct DesktopFill<Outline: Shape>: ViewModifier {
        let shape: Outline
        let isOn: Bool
        let isHovered: Bool
        var fill = Theme.selection
        let wash: Color
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        func body(content: Content) -> some View {
            content
                .background {
                    ZStack {
                        if isOn {
                            shape.fill(fill)
                        } else if isHovered {
                            // A window behind others still tracks the pointer passing over it.
                            WhileActive { shape.fill(wash) }
                        }
                    }
                    .animation(DesktopControls.fade(reduceMotion), value: isHovered)
                }
                .contentShape(shape)
        }
    }

    extension View {
        /// A session's row, whose own view knows whether the pointer is on it. All of it takes the
        /// click.
        func desktopRow(isOn: Bool, isHovered: Bool, fill: Color = Theme.selection) -> some View {
            modifier(
                DesktopFill(
                    shape: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), isOn: isOn,
                    isHovered: isHovered, fill: fill, wash: Theme.ink.opacity(0.04)))
        }
    }

    // MARK: - Buttons

    /// An icon alone in a round target: grey at rest, ink on a quiet disc under the pointer.
    struct DesktopIconButtonStyle: ButtonStyle {
        var side = DesktopControls.icon

        func makeBody(configuration: Configuration) -> some View {
            DesktopPress(configuration: configuration, shape: Circle(), wash: Theme.selection) { label, isHovered in
                label
                    .labelStyle(.iconOnly)
                    .scaledFont(size: DesktopControls.iconGlyph)
                    .foregroundStyle(isHovered ? Theme.ink : Theme.secondaryInk)
                    .zoomedFrame(width: side, height: side)
            }
        }
    }

    /// A wide row that opens something, such as the account. `isOpen` while what it opens shows.
    struct DesktopRowButtonStyle<Outline: InsettableShape>: ButtonStyle {
        let shape: Outline
        var isOpen = false

        func makeBody(configuration: Configuration) -> some View {
            DesktopPress(
                configuration: configuration, shape: shape, wash: Theme.selection.opacity(0.6), isOn: isOpen,
                opensMenu: true
            ) { label, _ in label }
        }
    }

    /// A quiet chip over the message box's card. It opens something, so it doesn't shrink.
    struct DesktopChipStyle: ButtonStyle {
        var isOpen = false

        func makeBody(configuration: Configuration) -> some View {
            DesktopPress(
                configuration: configuration, shape: Capsule(), wash: DesktopControls.statusWash, isOn: isOpen,
                opensMenu: true
            ) { label, isHovered in
                label
                    .scaledFont(size: 12.5)
                    .foregroundStyle(isHovered || isOpen ? Theme.ink : Theme.secondaryInk)
                    .lineLimit(1)
                    .padding(.leading, 9)
                    .padding(.trailing, 10)
                    .zoomedFrame(height: 28)
                    .fixedSize()
            }
        }
    }

    /// The words of a line above the message box, up to its action.
    struct DesktopStripStyle: ButtonStyle {
        func makeBody(configuration: Configuration) -> some View {
            DesktopPress(
                configuration: configuration, shape: Rectangle(), wash: Theme.ink.opacity(0.04), opensMenu: true
            ) { label, _ in label }
        }
    }

    /// A line's one thing to do, in words, with no fill until the pointer is on it.
    struct DesktopActionStyle: ButtonStyle {
        func makeBody(configuration: Configuration) -> some View {
            DesktopPress(configuration: configuration, shape: Capsule(), wash: Theme.ink.opacity(0.09)) { label, _ in
                label
                    .scaledFont(size: 13, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                    .padding(.horizontal, 10)
                    .zoomedFrame(height: 28)
                    .fixedSize()
            }
        }
    }

    /// A card's other buttons, as tall as the filled one beside them (`defaultAnswerButton`).
    struct DesktopPillStyle: ButtonStyle {
        enum Tone {
            /// Words alone, grey until the pointer is on them: Skip, Not Now, Don't Allow.
            case quiet
            /// A soft fill: one of several alike, such as an app's Connect.
            case soft
        }

        var fill = false
        var tone = Tone.quiet

        func makeBody(configuration: Configuration) -> some View {
            let isSoft = tone == .soft
            DesktopPress(
                configuration: configuration, shape: Capsule(), wash: Theme.ink.opacity(isSoft ? 0.06 : 0.08)
            ) { label, isHovered in
                label
                    .scaledFont(size: 13, weight: .medium)
                    .foregroundStyle(isSoft || isHovered ? Theme.ink : Theme.secondaryInk)
                    .lineLimit(1)
                    .padding(.horizontal, 12)
                    .zoomedFrame(minHeight: DesktopControls.cardButton)
                    .frame(maxWidth: fill ? .infinity : nil)
                    .background(Theme.ink.opacity(isSoft ? 0.08 : 0), in: Capsule())
            }
        }
    }

    /// An answer to pick in a card: a plain row that shows its shape under the pointer, and keeps
    /// it while it's picked.
    struct DesktopChoiceStyle: ButtonStyle {
        var isPicked = false

        static let shape = RoundedRectangle(cornerRadius: 13, style: .continuous)

        func makeBody(configuration: Configuration) -> some View {
            DesktopPress(
                configuration: configuration, shape: Self.shape,
                wash: Theme.ink.opacity(configuration.isPressed ? 0.08 : 0.045), isOn: isPicked, opensMenu: true
            ) { label, _ in label.padding(8) }
        }
    }

    /// What these styles do: the fill, the press, the dimming while it's off, and the pointing hand.
    private struct DesktopPress<Outline: Shape, Label: View>: View {
        let configuration: ButtonStyleConfiguration
        let shape: Outline
        let wash: Color
        var isOn = false
        var opensMenu = false
        @ViewBuilder let label: (ButtonStyleConfiguration.Label, Bool) -> Label

        @State private var isOver = false
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            let isHovered = isOver && isEnabled
            let shrinks = configuration.isPressed && !opensMenu && !reduceMotion
            label(configuration.label, isHovered)
                .modifier(DesktopFill(shape: shape, isOn: isOn, isHovered: isHovered, wash: wash))
                .opacity(isEnabled ? 1 : 0.5)
                .scaleEffect(shrinks ? DesktopControls.pressedScale : 1)
                .animation(DesktopControls.fade(reduceMotion), value: shrinks)
                .onHover { isOver = $0 }
                .clickable()
        }
    }
#endif
