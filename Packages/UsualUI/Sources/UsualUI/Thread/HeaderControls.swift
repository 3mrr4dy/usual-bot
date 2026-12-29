#if os(macOS)
    import AppKit
    import SwiftUI

    /// The Mac chat header's row, as on the web (`chatHeader.css`): a Bot's or room's name in the
    /// middle with its controls either side, or a session's title at the left. At rest it shows the
    /// name and Share; the pointer over the bar brings the rest. It keeps the hover itself, so the
    /// chat under it isn't updated as the pointer comes and goes.
    struct MacHeaderRow<Top: View, Leading: View, Actions: View>: View {
        let centersTop: Bool
        /// Room for the window's buttons, in a chat's own window.
        let isOwnWindow: Bool
        let top: Top
        let leading: Leading
        let actions: Actions
        @State private var isHovered = false
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize

        var body: some View {
            let start = isOwnWindow ? ThreadPane.ownWindowLeading : centersTop ? 12 : ThreadPane.contentMargin
            Group {
                if centersTop {
                    CenteredHeader(zoom: Theme.zoomed(1, for: dynamicTypeSize)) {
                        HStack(spacing: 2) { leading }
                            .padding(.leading, start - 12)
                            .staysAtPaneLeadingEdge()
                        HStack(spacing: 0) { top }
                        HStack(spacing: 2) { actions }
                    }
                    .padding(.horizontal, 12)
                } else {
                    HStack(spacing: 8) {
                        HStack(spacing: 2) {
                            top
                            leading
                        }
                        .staysAtPaneLeadingEdge()
                        Spacer(minLength: 0)
                        HStack(spacing: 2) { actions }
                    }
                    .padding(.leading, start)
                    .padding(.trailing, 12)
                }
            }
            .environment(\.headerIsHovered, isHovered)
            .background(PointerWatch(isInside: $isHovered).accessibilityHidden(true))
        }
    }

    /// The name in the exact middle, shortened before it reaches the wider of the two sides.
    struct CenteredHeader: Layout {
        var zoom: CGFloat = 1

        /// The most either side is offered: a narrow chat's tools fold into ••• (`ViewThatFits`).
        static func side(width: CGFloat, zoom: CGFloat) -> CGFloat { (width < 660 * zoom ? 116 : 236) * zoom }

        static func nameRoom(width: CGFloat, sides: CGFloat, zoom: CGFloat) -> CGFloat {
            max(0, min(DesktopTokens.nameMax * zoom, width - 2 * sides - 16))
        }

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            CGSize(
                width: proposal.width ?? 600,
                height: subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0)
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard subviews.count == 3 else { return }
            let side = ProposedViewSize(width: Self.side(width: bounds.width, zoom: zoom), height: nil)
            let sides = max(subviews[0].sizeThatFits(side).width, subviews[2].sizeThatFits(side).width)
            let name = ProposedViewSize(
                width: Self.nameRoom(width: bounds.width, sides: sides, zoom: zoom), height: nil)
            subviews[0].place(at: CGPoint(x: bounds.minX, y: bounds.midY), anchor: .leading, proposal: side)
            subviews[1].place(at: CGPoint(x: bounds.midX, y: bounds.midY), anchor: .center, proposal: name)
            subviews[2].place(at: CGPoint(x: bounds.maxX, y: bounds.midY), anchor: .trailing, proposal: side)
        }
    }

    extension EnvironmentValues {
        /// The pointer is over the chat's header.
        @Entry var headerIsHovered = false
    }

    extension View {
        /// Unseen until the pointer is over the header, the keyboard is on it or its menu is open,
        /// and always there for VoiceOver.
        func showsWithHeader() -> some View { modifier(ShowsWithHeader()) }

        /// The header's round and capsule controls: a thin wash over the pane, solid so the words
        /// passing behind don't mix with the icon.
        func headerDisc(isOn: Bool = false) -> some View { modifier(HeaderDisc(isOn: isOn)) }
    }

    private struct ShowsWithHeader: ViewModifier {
        @Environment(\.headerIsHovered) private var isHovered
        @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        @FocusState private var isFocused: Bool
        /// The menu it opened is showing, with the pointer on that.
        @State private var isOpen = false

        func body(content: Content) -> some View {
            let shows = isHovered || isFocused || isOpen || voiceOver
            content
                .focused($isFocused)
                .onPreferenceChange(DesktopFloatIsOpen.self) { isOpen = $0 }
                .opacity(shows ? 1 : 0)
                .allowsHitTesting(shows)
                .animation(DesktopControls.fade(reduceMotion, 0.14), value: shows)
        }
    }

    private struct HeaderDisc: ViewModifier {
        let isOn: Bool
        @State private var isHovered = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        func body(content: Content) -> some View {
            let lit = isHovered || isOn
            content
                .foregroundStyle(lit ? Theme.ink : Theme.secondaryInk)
                .background {
                    Capsule().fill(Theme.pane)
                        .overlay { Capsule().fill(Theme.ink.opacity(lit ? 0.10 : 0.05)) }
                        .overlay { Capsule().strokeBorder(Theme.ink.opacity(0.06), lineWidth: 1) }
                }
                .animation(DesktopControls.fade(reduceMotion, 0.14), value: lit)
                .contentShape(Capsule())
                // The system's own focus ring, where a button has no other, follows the disc.
                .contentShape(.focusEffect, Capsule())
                .onHover { isHovered = $0 }
        }
    }

    /// An icon in a 36 pt disc.
    struct HeaderIcon: View {
        let systemName: String
        var isOn = false

        var body: some View {
            Image(systemName: systemName)
                .scaledFont(size: 14, weight: .medium)
                .zoomedFrame(width: 36, height: 36)
                .headerDisc(isOn: isOn)
        }
    }

    /// A menu that looks like the header's buttons, lit while it's open.
    struct HeaderMenu<Look: View>: View {
        let alignment: DesktopFloatPlacement.Alignment
        let entries: @MainActor () -> [DesktopMenuEntry]
        @ViewBuilder let look: (Bool) -> Look

        var body: some View {
            DesktopMenuButton(alignment: alignment, entries: entries, look: look)
                .fixedSize()
                .desktopFocusRing(in: Capsule())
                .keepsWindowStill()
        }
    }

    /// Says when the pointer is over this view, and takes no clicks: the header's empty part is
    /// the title bar's, and `onHover` needs a shape that would answer for it.
    private struct PointerWatch: NSViewRepresentable {
        @Binding var isInside: Bool

        func makeNSView(context: Context) -> PointerWatchView { PointerWatchView() }
        func updateNSView(_ view: PointerWatchView, context: Context) { view.changed = { isInside = $0 } }
    }

    final class PointerWatchView: NSView {
        var changed: (Bool) -> Void = { _ in }

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        override func updateTrackingAreas() {
            super.updateTrackingAreas()
            guard trackingAreas.isEmpty else { return }
            // `.inVisibleRect` follows the view's size by itself.
            addTrackingArea(
                NSTrackingArea(
                    rect: .zero, options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
        }

        override func mouseEntered(with event: NSEvent) { changed(true) }
        override func mouseExited(with event: NSEvent) { changed(false) }
    }
#endif
