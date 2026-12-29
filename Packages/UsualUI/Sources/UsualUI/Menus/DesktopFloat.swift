import SwiftUI

extension View {
    /// The web's solid surface behind what a system popover shows, in place of the Mac's frosted
    /// glass. For a popover that stays the system's: one opened with `desktopPopover` has it
    /// already. The system still draws its own corners and arrow. iPhone is left as it was.
    func desktopPopoverSurface() -> some View {
        #if os(macOS)
            background(DesktopFloat.surface).presentationBackground(DesktopFloat.surface)
        #else
            self
        #endif
    }
}

#if os(macOS)
    import AppKit

    /// What floats on the Mac: menus and popovers, with the web's sizes and colours
    /// (`surfaces.css`, `menuLook.ts`). In dark it's a step lighter than the pane, and so is what's
    /// chosen on it.
    enum DesktopFloat {
        static let surface = DesktopTokens.popoverFloating
        static let selection = DesktopTokens.popoverSelection
        static let edge = DesktopTokens.popoverEdge
        static let separator = DesktopTokens.popoverBorder

        static let radius = DesktopTokens.floatRadius
        static let padding = DesktopTokens.floatPad
        /// A row's corners stay parallel to the menu's.
        static let rowRadius = DesktopTokens.floatRowRadius
        static let row: CGFloat = 34
        static let minWidth: CGFloat = 160
        static let maxWidth: CGFloat = 320
        /// Between the control and what it opens, and between a menu and its submenu.
        static let gap: CGFloat = 6
        static let submenuGap: CGFloat = 4
        /// The least kept from the screen's edges.
        static let margin: CGFloat = 8
        /// Room around it for its shadow, in the window it's drawn in.
        static let shadowRoom: CGFloat = 40
    }

    /// The surface itself (`DesktopSurface`), its corners cut from what's in it.
    struct DesktopFloatSurface: ViewModifier {
        @Zoomed private var radius = DesktopFloat.radius

        func body(content: Content) -> some View {
            let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
            content.clipShape(shape).desktopLayer(.popup, in: shape)
        }
    }

    /// Grows out of the control it belongs to. Under Reduce Motion it's there at once.
    struct DesktopFloatPop: ViewModifier {
        let from: UnitPoint
        var duration = DesktopTokens.popDuration
        @State private var isShown = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        func body(content: Content) -> some View {
            let shown = isShown || reduceMotion
            content
                .scaleEffect(shown ? 1 : 0.96, anchor: from)
                .opacity(shown ? 1 : 0)
                .onAppear {
                    withAnimation(DesktopMotion.reveal(duration)) { isShown = true }
                }
        }
    }

    // MARK: - Where it goes

    /// Where something that floats goes, in screen points with y growing upward, as AppKit counts
    /// them. The frames are the surface's own, without its shadow's room.
    enum DesktopFloatPlacement {
        enum Alignment { case start, center, end }

        /// Under `anchor`, or over it: `above` says which is wanted, and the other is taken when
        /// only it has the room, or has more. Moved sideways, and made shorter, to stay in `bounds`.
        static func dropdown(
            size: CGSize, anchor: CGRect, alignment: Alignment, above: Bool = false, rightToLeft: Bool = false,
            within bounds: CGRect
        ) -> CGRect {
            let inside = bounds.insetBy(dx: DesktopFloat.margin, dy: DesktopFloat.margin)
            let over = inside.maxY - anchor.maxY - DesktopFloat.gap
            let under = anchor.minY - DesktopFloat.gap - inside.minY
            let (wanted, other) = above ? (over, under) : (under, over)
            let goesAbove = above == (wanted >= size.height || wanted >= other)
            let height = max(0, min(size.height, goesAbove ? over : under))
            let x: CGFloat
            switch alignment {
            case .center: x = anchor.midX - size.width / 2
            case .start: x = rightToLeft ? anchor.maxX - size.width : anchor.minX
            case .end: x = rightToLeft ? anchor.minX : anchor.maxX - size.width
            }
            return CGRect(
                x: clamp(x, inside.minX, inside.maxX - size.width),
                y: goesAbove ? anchor.maxY + DesktopFloat.gap : anchor.minY - DesktopFloat.gap - height,
                width: size.width, height: height)
        }

        /// Beside its menu, its first row level with the row that opened it: on the side the words
        /// run toward, or the other when only that has room.
        static func submenu(
            size: CGSize, row: CGRect, menu: CGRect, inset: CGFloat = DesktopFloat.padding, rightToLeft: Bool = false,
            within bounds: CGRect
        ) -> CGRect {
            let inside = bounds.insetBy(dx: DesktopFloat.margin, dy: DesktopFloat.margin)
            let right = menu.maxX + DesktopFloat.submenuGap
            let left = menu.minX - DesktopFloat.submenuGap - size.width
            let fitsRight = right + size.width <= inside.maxX
            let fitsLeft = left >= inside.minX
            let goesRight = rightToLeft ? !fitsLeft && fitsRight : fitsRight || !fitsLeft
            let height = min(size.height, inside.height)
            return CGRect(
                x: clamp(goesRight ? right : left, inside.minX, inside.maxX - size.width),
                y: clamp(row.maxY + inset - height, inside.minY, inside.maxY - height),
                width: size.width, height: height)
        }

        /// Whether a pointer that was at `apex`, on the row that opened `submenu`, is on its way
        /// there: it passes over the rows between, which mustn't close it.
        static func isHeading(_ point: CGPoint, from apex: CGPoint, to submenu: CGRect) -> Bool {
            let edge = submenu.midX >= apex.x ? submenu.minX : submenu.maxX
            let whole = edge - apex.x
            guard abs(whole) > 1 else { return false }
            let part = (point.x - apex.x) / whole
            guard part > 0, part <= 1 else { return false }
            let low = apex.y + (submenu.minY - apex.y) * part
            let high = apex.y + (submenu.maxY - apex.y) * part
            return point.y >= low && point.y <= high
        }

        private static func clamp(_ value: CGFloat, _ low: CGFloat, _ high: CGFloat) -> CGFloat {
            high < low ? low : min(max(value, low), high)
        }
    }

    // MARK: - What it's drawn in

    /// The window a menu or popover is drawn in, a child of the window it was opened from, so
    /// nothing there clips it. Clear: the surface, its corners and its shadow are SwiftUI's.
    final class DesktopFloatPanel: NSPanel {
        /// A submenu leaves the keys with the menu that opened it.
        var takesKeys = true
        /// Sees each key before what's inside does; `true` keeps it.
        var onKey: ((NSEvent) -> Bool)?
        /// A ⌘ shortcut, which goes on to the menu bar.
        var onCommand: (() -> Void)?
        private weak var opener: NSWindow?

        init() {
            super.init(
                contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
            isOpaque = false
            backgroundColor = .clear
            hasShadow = false
            isReleasedWhenClosed = false
            hidesOnDeactivate = false
            animationBehavior = .none
            acceptsMouseMovedEvents = true
            autorecalculatesKeyViewLoop = true
            collectionBehavior = [.transient, .ignoresCycle, .fullScreenAuxiliary]
        }

        override var canBecomeKey: Bool { takesKeys }
        override var canBecomeMain: Bool { false }

        override func sendEvent(_ event: NSEvent) {
            if event.type == .keyDown, onKey?(event) == true { return }
            super.sendEvent(event)
        }

        override func performKeyEquivalent(with event: NSEvent) -> Bool {
            if let onCommand, event.modifierFlags.contains(.command) {
                onCommand()
                return false
            }
            return super.performKeyEquivalent(with: event)
        }

        /// The surface's frame on screen.
        var surfaceFrame: CGRect { frame.insetBy(dx: DesktopFloat.shadowRoom, dy: DesktopFloat.shadowRoom) }

        func place(_ surface: CGRect) {
            setHostedFrame(surface.insetBy(dx: -DesktopFloat.shadowRoom, dy: -DesktopFloat.shadowRoom))
        }

        /// `host` draws the surface with `DesktopFloat.shadowRoom` around it.
        func show(_ host: NSView, at surface: CGRect, over window: NSWindow) {
            opener = window
            appearance = window.effectiveAppearance
            holdHostingView(host, size: surface.size)
            place(surface)
            level = window.level
            window.addChildWindow(self, ordered: .above)
            if takesKeys { makeKeyAndOrderFront(nil) } else { orderFront(nil) }
        }

        /// Fades out, and takes no click meant for what's behind it. The window it was opened from
        /// has the keyboard back at once, where it was.
        func dismiss() {
            onKey = nil
            onCommand = nil
            ignoresMouseEvents = true
            let hadKeys = isKeyWindow
            takesKeys = false
            if hadKeys, let opener, opener.isVisible { opener.makeKey() }
            guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return remove() }
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.09
                animator().alphaValue = 0
            }
            // Holds the panel until it's gone.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { MainActor.assumeIsolated { self.remove() } }
        }

        private func remove() {
            parent?.removeChildWindow(self)
            orderOut(nil)
            contentView = nil
        }

        /// Whether `window` is this one or was opened from it, such as a menu in a popover.
        func holds(_ window: NSWindow?) -> Bool {
            var next = window
            while let window = next {
                if window === self { return true }
                next = window.sheetParent ?? window.parent
            }
            return false
        }

        /// The screen a control is on, without the menu bar and the Dock.
        static func bounds(for anchor: CGRect, in window: NSWindow) -> CGRect {
            let centre = CGPoint(x: anchor.midX, y: anchor.midY)
            let screen = NSScreen.screens.first { $0.frame.contains(centre) } ?? window.screen
            return screen?.visibleFrame ?? window.frame
        }
    }

    /// Finds a control on screen. It sits behind the control and takes no clicks.
    final class DesktopFloatAnchorView: NSView {
        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        var screenFrame: CGRect? { window?.convertToScreen(convert(bounds, to: nil)) }
    }

    /// Something opened from inside this view is showing, so a control that shows only under the
    /// pointer stays while it does.
    struct DesktopFloatIsOpen: PreferenceKey {
        static let defaultValue = false
        static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
    }
#endif
