#if os(macOS)
    import AppKit
    import SwiftUI

    /// Settings' window at the zoom: its narrowest and its size grow with what's in it, but never
    /// past the screen, where the page scrolls instead.
    struct SettingsWindowFrame: ViewModifier {
        @Environment(\.windowZoom) private var zoom
        /// The screen it's on, less the menu bar and the Dock.
        @State private var room = NSScreen.main?.visibleFrame.size ?? CGSize(width: 1280, height: 720)
        /// The zoom the window was last sized for: it may change while Settings is closed.
        @AppStorage("settingsWindowZoom") private var sizedFor = 1.0

        func body(content: Content) -> some View {
            let factor = Zoom.factor(zoom)
            let least = Self.fitted(SettingsShellLook.minimum, factor: factor, room: room)
            let ideal = Self.fitted(SettingsShellLook.ideal, factor: factor, room: room)
            content
                .frame(
                    minWidth: least.width, idealWidth: ideal.width, maxWidth: .infinity,
                    minHeight: least.height, idealHeight: ideal.height, maxHeight: .infinity
                )
                .background(
                    SettingsWindowSizer(factor: factor, sizedFor: $sizedFor, room: $room).accessibilityHidden(true))
        }

        /// `size` grown by `factor`, with a margin left on a small screen.
        static func fitted(_ size: CGSize, factor: CGFloat, room: CGSize) -> CGSize {
            CGSize(
                width: min((size.width * factor).rounded(), room.width - 24),
                height: min((size.height * factor).rounded(), room.height - 24))
        }
    }

    private struct SettingsWindowSizer: NSViewRepresentable {
        let factor: CGFloat
        @Binding var sizedFor: Double
        @Binding var room: CGSize

        func makeNSView(context: Context) -> Sizer { Sizer() }

        func updateNSView(_ view: Sizer, context: Context) {
            view.apply = {
                guard let window = view.window, let screen = window.screen ?? NSScreen.main else { return }
                let visible = screen.visibleFrame
                if room != visible.size { room = visible.size }
                let old = window.frame
                // A new window opens at its default size whatever it was last sized for.
                let isNew = abs(old.width - SettingsShellLook.ideal.width) < 1
                let ratio = factor / (isNew ? 1 : max(CGFloat(sizedFor), 0.1))
                if sizedFor != Double(factor) { sizedFor = Double(factor) }
                guard abs(ratio - 1) > 0.001, !window.styleMask.contains(.fullScreen) else { return }
                let size = CGSize(
                    width: min((old.width * ratio).rounded(), visible.width),
                    height: min((old.height * ratio).rounded(), visible.height))
                // Its top stays put, and all of it on the screen.
                let x = min(max(old.midX - size.width / 2, visible.minX), visible.maxX - size.width)
                let y = min(max(old.maxY - size.height, visible.minY), visible.maxY - size.height)
                window.setFrame(CGRect(x: x, y: y, width: size.width, height: size.height), display: true)
            }
            if view.factor != factor {
                view.factor = factor
                view.applySoon()
            }
        }

        final class Sizer: NSView {
            var factor: CGFloat?
            var apply: () -> Void = {}

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                if window != nil { applySoon() }
            }

            /// Never from inside the update that asked for it.
            func applySoon() {
                DispatchQueue.main.async { [weak self] in MainActor.assumeIsolated { self?.apply() } }
            }
        }
    }
#endif
