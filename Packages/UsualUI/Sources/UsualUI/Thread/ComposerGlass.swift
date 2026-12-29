import SwiftUI

/// A symbol in one of the message box's round buttons, which are `composerButtonSize` across.
struct ComposerGlyph: View {
    let systemImage: String
    /// The symbol's size in a 28 pt button.
    var scale: CGFloat = 13
    var weight: Font.Weight = .semibold
    /// Send or a call: on the Bot's colour (ink in a room) rather than a bare icon.
    var prominent = false
    /// The box's text colour rather than its secondary one: ✕ and Stop while you dictate, the
    /// buttons to press then, which in grey read as off.
    var inked = false
    /// A spinner in the symbol's place and colour: Send pressed in the iPhone's dictation bar.
    var spinning = false
    /// A colour of its own, over the rest.
    var ink: Color?
    @Environment(\.composerButtonSize) private var size
    @Environment(\.chatContact) private var contact

    var body: some View {
        let side = size - ComposerGlass.inset * 2
        let ink =
            self.ink
            ?? (prominent
                ? (contact == nil ? Theme.primaryInk : Theme.userBubbleInk) : inked ? Theme.ink : Theme.secondaryInk)
        Group {
            if spinning {
                ProgressView().controlSize(.small).tint(ink)
            } else {
                Image(systemName: systemImage)
                    .font(.system(size: size * scale / 28, weight: weight))
                    .foregroundStyle(ink)
            }
        }
        .frame(width: side, height: side)
    }
}

/// The message box's round buttons. The prominent one, Send, Stop or a call, is in the Bot's colour,
/// or ink in a room: on iPhone a tinted Liquid Glass circle, on the Mac a flat disc as on the web,
/// since macOS draws tinted glass grey while its window isn't the one you're at. The rest are icons
/// on a quiet disc, so each reads as a button beside the box's text: as bare icons they read as part
/// of it.
struct ComposerGlass: ViewModifier {
    /// What the glass style draws around a label, so a button comes out `composerButtonSize` across.
    #if os(iOS)
        static let inset: CGFloat = 7
    #else
        static let inset: CGFloat = 4
    #endif
    let prominent: Bool
    /// The plain circle's colour, where it isn't the idle buttons' (`Theme.takeButton`).
    var fill: Color?
    /// Without its disc: a button that's only an aid, such as Saved Prompts.
    var bare = false
    @Environment(\.chatContact) private var contact

    func body(content: Content) -> some View {
        #if os(macOS)
            let main = contact?.accent ?? Theme.primary
            content.buttonStyle(BareButtonStyle(inset: Self.inset, filled: !bare, fill: prominent ? fill ?? main : fill))
        #else
            if prominent {
                content.buttonStyle(.clickable(.glassProminent)).tint(contact?.accent ?? Theme.primary)
                    .buttonBorderShape(.circle)
            } else {
                content.buttonStyle(BareButtonStyle(inset: Self.inset, filled: true, fill: fill))
            }
        #endif
    }
}

extension View {
    /// A round button in the message box: in the Bot's colour if `prominent` (Send, Stop, a call),
    /// an icon on a quiet disc otherwise.
    func composerGlass(prominent: Bool = false, fill: Color? = nil, bare: Bool = false) -> some View {
        modifier(ComposerGlass(prominent: prominent, fill: fill, bare: bare))
    }
}

#if os(macOS)
    /// What the message box is drawn on, as the web's capsule (`composer.css`): solid, a hairline a
    /// little firmer while you type or point at it, and in dark a lit upper edge. Circular corners:
    /// at one line they're half its height, where continuous ones left a straight, brighter end.
    struct ComposerCapsule: View {
        let cornerRadius: CGFloat
        let focused: Bool
        @State private var isOver = false
        @Environment(\.colorScheme) private var scheme
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .circular)
            let isDark = scheme == .dark
            shape
                .fill(Theme.surface)
                .shadow(color: .black.opacity(isDark ? 0.24 : 0.04), radius: 1.5, y: 1)
                .shadow(color: .black.opacity(isDark ? 0.28 : 0.07), radius: 12, y: 6)
                .overlay {
                    if isDark {
                        shape.inset(by: 1).strokeBorder(
                            LinearGradient(
                                stops: [
                                    .init(color: .white.opacity(0.06), location: 0),
                                    .init(color: .clear, location: 0.35),
                                ], startPoint: .top, endPoint: .bottom),
                            lineWidth: 1)
                    }
                }
                .overlay {
                    shape.strokeBorder(Theme.boxEdge, lineWidth: 1)
                    shape.strokeBorder(Theme.ink.opacity(focused ? 0.09 : isOver ? 0.05 : 0), lineWidth: 1)
                        .animation(DesktopControls.fade(reduceMotion), value: isOver)
                }
                .onHover { isOver = $0 }
        }
    }
#endif
