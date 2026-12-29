import SwiftUI

extension View {
    /// SwiftUI specifies which edge carries the arrow. The desktop presenter wants the side of
    /// the anchor to place the panel on. Leave the phone's preferred direction unchanged.
    func clientPopover<Content: View>(
        isPresented: Binding<Bool>, arrowEdge: Edge, @ViewBuilder content: @escaping () -> Content
    ) -> some View {
        #if os(macOS)
            desktopPopover(isPresented: isPresented, edge: arrowEdge == .bottom ? .top : .bottom, content: content)
        #else
            popover(isPresented: isPresented, arrowEdge: arrowEdge, content: content)
        #endif
    }

    /// A popover with the web's look: a solid surface by this view with no arrow, in place of the
    /// Mac's frosted one (`popover`), which iPhone still has. `edge` is the side it goes on, or the
    /// other where there's no room; `alignment` lines it up with this view. It has the keyboard
    /// while it's open. Esc or a click elsewhere closes it, and that click still counts, except on
    /// this view, which would only open it again.
    func desktopPopover(
        isPresented: Binding<Bool>, edge: Edge = .bottom, alignment: HorizontalAlignment = .center,
        @ViewBuilder content: @escaping () -> some View
    ) -> some View {
        #if os(macOS)
            background(
                DesktopPopoverAnchor(
                    isPresented: isPresented, isAbove: edge == .top,
                    alignment: alignment == .leading ? .start : alignment == .trailing ? .end : .center,
                    content: content
                )
                .accessibilityHidden(true)
            )
            .transformPreference(DesktopFloatIsOpen.self) { $0 = $0 || isPresented.wrappedValue }
        #else
            popover(isPresented: isPresented, arrowEdge: edge, content: content)
        #endif
    }
}

#if os(macOS)
    import AppKit

    private struct DesktopPopoverAnchor<Content: View>: NSViewRepresentable {
        @Binding var isPresented: Bool
        let isAbove: Bool
        let alignment: DesktopFloatPlacement.Alignment
        let content: () -> Content

        func makeCoordinator() -> DesktopPopoverPresenter { DesktopPopoverPresenter() }

        func makeNSView(context: Context) -> DesktopFloatAnchorView {
            let view = DesktopFloatAnchorView()
            context.coordinator.anchor = view
            return view
        }

        func updateNSView(_ view: DesktopFloatAnchorView, context: Context) {
            let presenter = context.coordinator
            presenter.isAbove = isAbove
            presenter.alignment = alignment
            presenter.rightToLeft = context.environment.layoutDirection == .rightToLeft
            presenter.zoom = context.environment.windowZoom
            presenter.closed = { isPresented = false }
            if isPresented {
                // What's around it goes with it: the zoom, the model's objects and its own actions.
                presenter.show(AnyView(content().environment(\.self, context.environment)))
            } else {
                presenter.dismiss()
            }
        }

        static func dismantleNSView(_ view: DesktopFloatAnchorView, coordinator: DesktopPopoverPresenter) {
            coordinator.dismiss()
        }
    }

    /// Shows one popover, and closes it.
    @MainActor final class DesktopPopoverPresenter {
        weak var anchor: DesktopFloatAnchorView?
        var isAbove = false
        var alignment = DesktopFloatPlacement.Alignment.center
        var rightToLeft = false
        var zoom = DynamicTypeSize.large
        /// It closed by itself.
        var closed: () -> Void = {}

        private var panel: DesktopFloatPanel?
        private var host: NSHostingController<DesktopPopoverRoot>?
        private var wanted: AnyView?
        private var monitor: Any?
        private var observers: [any NSObjectProtocol] = []

        /// The window is made on the next turn: this is asked for while SwiftUI is updating.
        func show(_ content: AnyView) {
            let isNew = wanted == nil
            wanted = content
            if let host {
                host.rootView = root(content)
            } else if isNew {
                DispatchQueue.main.async { [weak self] in MainActor.assumeIsolated { self?.present() } }
            }
        }

        private func root(_ content: AnyView) -> DesktopPopoverRoot {
            DesktopPopoverRoot(content: content, isAbove: isAbove, zoom: zoom) { [weak self] size in
                // Never from inside the layout that found it.
                DispatchQueue.main.async { MainActor.assumeIsolated { self?.fit(size) } }
            }
        }

        private func present() {
            guard panel == nil, let wanted else { return }
            guard let window = anchor?.window else { return leave() }
            let host = NSHostingController(rootView: root(wanted))
            host.sizingOptions = []
            let whole = host.sizeThatFits(in: CGSize(width: 10_000, height: 10_000))
            let room = DesktopFloat.shadowRoom * 2
            guard let frame = frame(CGSize(width: ceil(whole.width) - room, height: ceil(whole.height) - room))
            else { return leave() }
            let panel = DesktopFloatPanel()
            panel.onKey = { [weak self, weak panel] event in
                // Esc first ends what's being composed in a field, such as a Japanese word.
                guard event.keyCode == 53, (panel?.firstResponder as? NSTextView)?.hasMarkedText() != true
                else { return false }
                self?.leave()
                return true
            }
            self.panel = panel
            self.host = host
            panel.show(host.view, at: frame, over: window)
            watch(window)
        }

        private func frame(_ size: CGSize) -> CGRect? {
            guard let anchor, let window = anchor.window, let place = anchor.screenFrame else { return nil }
            var frame = DesktopFloatPlacement.dropdown(
                size: size, anchor: place, alignment: alignment, above: isAbove, rightToLeft: rightToLeft,
                within: DesktopFloatPanel.bounds(for: place, in: window))
            // Its content keeps its height, whatever room there is: it scrolls by itself or not at all.
            if frame.minY >= place.maxY {
                frame.origin.y = min(frame.minY, frame.maxY - size.height)
            } else {
                frame.origin.y = max(frame.minY, frame.maxY - size.height)
            }
            frame.size.height = size.height
            return frame
        }

        private func fit(_ size: CGSize) {
            guard let panel else { return }
            let size = CGSize(width: ceil(size.width), height: ceil(size.height))
            guard size != panel.surfaceFrame.size, let frame = frame(size) else { return }
            panel.place(frame)
        }

        func dismiss() {
            wanted = nil
            guard let panel else { return }
            if let monitor { NSEvent.removeMonitor(monitor) }
            monitor = nil
            observers.forEach(NotificationCenter.default.removeObserver)
            observers = []
            self.panel = nil
            host = nil
            panel.dismiss()
        }

        private func leave() {
            dismiss()
            closed()
        }

        private func watch(_ window: NSWindow) {
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) {
                [weak self] event in
                let kept = MainActor.assumeIsolated { self?.mouseDown(event) ?? false }
                return kept ? nil : event
            }
            let center = NotificationCenter.default
            let leave: @Sendable (Notification) -> Void = { [weak self] _ in
                MainActor.assumeIsolated { self?.leave() }
            }
            for name in [NSWindow.willCloseNotification, NSWindow.didResizeNotification] {
                observers.append(center.addObserver(forName: name, object: window, queue: .main, using: leave))
            }
            observers.append(
                center.addObserver(
                    forName: NSApplication.didResignActiveNotification, object: nil, queue: .main, using: leave))
        }

        /// `true` for a click that goes no further.
        private func mouseDown(_ event: NSEvent) -> Bool {
            guard let panel else { return false }
            let point = NSEvent.mouseLocation
            // In it, or in a menu or popover opened from it.
            if event.window !== panel, panel.holds(event.window) { return false }
            if event.window === panel, panel.surfaceFrame.contains(point) { return false }
            let isOnControl = anchor?.screenFrame?.contains(point) == true
            leave()
            return isOnControl || event.window === panel
        }
    }

    private struct DesktopPopoverRoot: View {
        let content: AnyView
        let isAbove: Bool
        let zoom: DynamicTypeSize
        let sized: (CGSize) -> Void

        var body: some View {
            content
                .keepsWindowZoom()
                .fixedSize()
                .modifier(DesktopFloatSurface())
                .onGeometryChange(for: CGSize.self) {
                    $0.size
                } action: {
                    sized($0)
                }
                .accessibilityElement(children: .contain)
                .modifier(DesktopFloatPop(from: isAbove ? .bottom : .top))
                .padding(DesktopFloat.shadowRoom)
                .environment(\.windowZoom, zoom)
        }
    }
#endif
