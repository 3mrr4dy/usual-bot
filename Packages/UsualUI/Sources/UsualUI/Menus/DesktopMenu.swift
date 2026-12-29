#if os(macOS)
    import AppKit
    import SwiftUI

    /// A button that opens the app's own menu, as the web's dropdowns do: on the press, so you can
    /// drag to a row and let go, and from the keyboard with Space or ↓. With VoiceOver on it opens
    /// the system's menu with the same rows. `look` is told while it's open.
    struct DesktopMenuButton<Look: View>: View {
        var alignment = DesktopFloatPlacement.Alignment.start
        /// Worked out as it opens, not on every update.
        let entries: @MainActor () -> [DesktopMenuEntry]
        @ViewBuilder let look: (Bool) -> Look
        @State private var isOpen = false
        @State private var anchor = MenuAnchor.Place()
        @Environment(\.windowZoom) private var zoom
        @Environment(\.layoutDirection) private var direction

        var body: some View {
            Button {
                // A press opened it already; this is VoiceOver's, or the keyboard's.
                if !isOpen { open() }
            } label: {
                look(isOpen)
            }
            .buttonStyle(OpensOnPress { if !NSWorkspace.shared.isVoiceOverEnabled { open() } })
            .onKeyPress(.downArrow) {
                open()
                return .handled
            }
            .background(MenuAnchor(place: anchor).accessibilityHidden(true))
            .transformPreference(DesktopFloatIsOpen.self) { $0 = $0 || isOpen }
        }

        private func open() {
            guard !isOpen else { return }
            let entries = self.entries().tidied
            guard !entries.isEmpty, let view = anchor.view else { return }
            isOpen = true
            DesktopMenuCenter.shared.open(
                entries, from: view, alignment: alignment, zoom: zoom, rightToLeft: direction == .rightToLeft
            ) { isOpen = false }
        }
    }

    private struct MenuAnchor: NSViewRepresentable {
        /// Where the button is, once it's in a window.
        @MainActor final class Place {
            weak var view: DesktopFloatAnchorView?
        }

        let place: Place

        func makeNSView(context: Context) -> DesktopFloatAnchorView { DesktopFloatAnchorView() }
        func updateNSView(_ view: DesktopFloatAnchorView, context: Context) { place.view = view }

        static func dismantleNSView(_ view: DesktopFloatAnchorView, coordinator: ()) {
            DesktopMenuCenter.shared.close(from: view)
        }
    }

    // MARK: - The open menu

    /// One menu on screen: the first, or a submenu.
    @MainActor @Observable final class DesktopMenuModel {
        let entries: [DesktopMenuEntry]
        /// The row the pointer or the keyboard is on.
        var highlighted: Int?
        /// The row whose submenu shows.
        var opened: Int?
        /// The row the keyboard went to, to scroll to.
        var revealed: Int?
        /// Each row's top and bottom, from the menu's top.
        @ObservationIgnored var rows: [Int: ClosedRange<CGFloat>] = [:]

        init(_ entries: [DesktopMenuEntry]) { self.entries = entries }

        var titles: [String?] { entries.map(\.choosable) }

        func row(at y: CGFloat) -> Int? {
            rows.first { $0.value.contains(y) }?.key
        }
    }

    /// The app's one open menu. It has the keyboard while it's open, and a click anywhere else, Esc,
    /// a ⌘ shortcut or leaving the window closes it; that click does nothing more, as with the
    /// system's menus.
    @MainActor final class DesktopMenuCenter {
        static let shared = DesktopMenuCenter()

        private struct Level {
            let model: DesktopMenuModel
            let panel: DesktopFloatPanel
            let host: NSHostingController<DesktopMenuSurface>
        }

        private var levels: [Level] = []
        private weak var anchor: DesktopFloatAnchorView?
        private var closed: () -> Void = {}
        private var zoom = DynamicTypeSize.large
        private var rightToLeft = false
        private var monitor: Any?
        private var observers: [any NSObjectProtocol] = []

        /// The mouse button that opened it is still down, or came up without going anywhere.
        private var openedAt = Date.distantPast
        private var pressedAt = CGPoint.zero
        /// Where the pointer last was on the row whose submenu shows.
        private var apex = CGPoint.zero
        private var waiting: DispatchWorkItem?
        private var typed = ""
        private var typedAt = Date.distantPast

        func open(
            _ entries: [DesktopMenuEntry], from anchor: DesktopFloatAnchorView,
            alignment: DesktopFloatPlacement.Alignment, zoom: DynamicTypeSize, rightToLeft: Bool,
            closed: @escaping () -> Void
        ) {
            close()
            guard let window = anchor.window, let frame = anchor.screenFrame else { return closed() }
            if NSWorkspace.shared.isVoiceOverEnabled {
                // Its own tracking loop, so not from inside the button's action.
                DispatchQueue.main.async {
                    MainActor.assumeIsolated {
                        let menu = DesktopSystemMenu.make(entries)
                        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: -DesktopFloat.gap), in: anchor)
                        closed()
                    }
                }
                return
            }
            self.anchor = anchor
            self.closed = closed
            self.zoom = zoom
            self.rightToLeft = rightToLeft
            openedAt = .now
            pressedAt = NSEvent.mouseLocation
            typed = ""
            let event = NSApp.currentEvent?.type
            let byKeyboard = event == .keyDown || event == .keyUp
            let bounds = DesktopFloatPanel.bounds(for: frame, in: window)
            add(entries, over: window, highlightFirst: byKeyboard) { size in
                DesktopFloatPlacement.dropdown(
                    size: size, anchor: frame, alignment: alignment, rightToLeft: rightToLeft, within: bounds)
            }
            watch(window)
        }

        func close(from view: DesktopFloatAnchorView) {
            if anchor === view { close() }
        }

        func close() {
            waiting?.cancel()
            guard !levels.isEmpty else { return }
            let levels = levels
            self.levels = []
            if let monitor { NSEvent.removeMonitor(monitor) }
            monitor = nil
            observers.forEach(NotificationCenter.default.removeObserver)
            observers = []
            // The submenus first: each is a child of the one before.
            for level in levels.reversed() { level.panel.dismiss() }
            let closed = closed
            self.closed = {}
            closed()
        }

        // MARK: Levels

        private func add(
            _ entries: [DesktopMenuEntry], over window: NSWindow, highlightFirst: Bool,
            place: (CGSize) -> CGRect
        ) {
            let model = DesktopMenuModel(entries.tidied)
            if highlightFirst { model.highlighted = DesktopMenuSteps.move(1, from: nil, in: model.titles) }
            let depth = levels.count
            var surface = DesktopMenuSurface(
                model: model, zoom: zoom, rightToLeft: rightToLeft, isSubmenu: depth > 0,
                moved: { [weak self] in self?.pointerMoved() },
                choose: { [weak self] in self?.choose($0, in: depth) })
            let room = DesktopFloat.shadowRoom * 2
            let host = NSHostingController(rootView: surface)
            host.sizingOptions = []
            // As wide as its longest row, between the web's least and most; then as tall as that makes it.
            let scale = Zoom.factor(zoom)
            let wide = host.sizeThatFits(in: CGSize(width: 10_000, height: 10_000)).width - room
            let width = min(max(ceil(wide), DesktopFloat.minWidth * scale), DesktopFloat.maxWidth * scale)
            surface.width = width
            host.rootView = surface
            let tall = host.sizeThatFits(in: CGSize(width: width + room, height: 10_000)).height - room
            let frame = place(CGSize(width: width, height: ceil(tall)))
            surface.height = frame.height
            surface.scrolls = frame.height < ceil(tall)
            surface.isAbove = levels.isEmpty && frame.minY > (anchor?.screenFrame?.midY ?? .infinity)
            host.rootView = surface
            let panel = DesktopFloatPanel()
            panel.takesKeys = depth == 0
            if depth == 0 {
                panel.onKey = { [weak self] in self?.key($0) ?? false }
                panel.onCommand = { [weak self] in self?.close() }
            }
            levels.append(Level(model: model, panel: panel, host: host))
            panel.show(host.view, at: frame, over: window)
        }

        private func openSubmenu(_ row: Int, in depth: Int, highlightFirst: Bool) {
            waiting?.cancel()
            guard levels.indices.contains(depth) else { return }
            let level = levels[depth]
            guard level.model.opened != row, case .submenu(let menu) = level.model.entries[row], !menu.isDisabled,
                let span = level.model.rows[row]
            else {
                if highlightFirst, levels.indices.contains(depth + 1) { step(1, from: nil, in: depth + 1) }
                return
            }
            closeSubmenus(of: depth)
            level.model.opened = row
            level.model.highlighted = row
            let frame = level.panel.surfaceFrame
            let rowFrame = CGRect(
                x: frame.minX, y: frame.maxY - span.upperBound, width: frame.width,
                height: span.upperBound - span.lowerBound)
            let bounds = DesktopFloatPanel.bounds(for: rowFrame, in: level.panel)
            let inset = Theme.zoomed(DesktopFloat.padding, for: zoom)
            let rightToLeft = rightToLeft
            add(menu.entries, over: level.panel, highlightFirst: highlightFirst) { size in
                DesktopFloatPlacement.submenu(
                    size: size, row: rowFrame, menu: frame, inset: inset, rightToLeft: rightToLeft, within: bounds)
            }
        }

        private func closeSubmenus(of depth: Int) {
            guard levels.count > depth + 1 else { return }
            let closing = levels[(depth + 1)...]
            levels.removeLast(closing.count)
            for level in closing.reversed() { level.panel.dismiss() }
            levels[depth].model.opened = nil
        }

        private func choose(_ row: Int, in depth: Int) {
            guard levels.indices.contains(depth) else { return }
            let entries = levels[depth].model.entries
            guard entries.indices.contains(row) else { return }
            switch entries[row] {
            case .item(let item) where !item.isDisabled:
                close()
                // Once the window it came from has the keyboard back: a rename's field takes it next.
                DispatchQueue.main.async { MainActor.assumeIsolated { item.action() } }
            case .submenu:
                openSubmenu(row, in: depth, highlightFirst: false)
            default:
                break
            }
        }

        // MARK: The pointer

        /// `isSettled`: it rested on its way to a submenu, so the row it's on takes over.
        private func pointerMoved(isSettled: Bool = false) {
            let point = NSEvent.mouseLocation
            guard let depth = levels.lastIndex(where: { $0.panel.surfaceFrame.contains(point) }) else {
                waiting?.cancel()
                // Off the menu nothing is chosen, except the row a submenu hangs from.
                if let last = levels.last { last.model.highlighted = nil }
                return
            }
            let level = levels[depth]
            let row = level.model.row(at: level.panel.surfaceFrame.maxY - point.y)
            if let opened = level.model.opened, row != opened, levels.count > depth + 1 {
                if !isSettled,
                    DesktopFloatPlacement.isHeading(point, from: apex, to: levels[depth + 1].panel.surfaceFrame)
                {
                    wait(0.3) { $0.pointerMoved(isSettled: true) }
                    return
                }
                closeSubmenus(of: depth)
            }
            let chosen = row.flatMap { level.model.titles[$0] == nil ? nil : $0 }
            if chosen != nil, chosen == level.model.opened { apex = point }
            guard level.model.highlighted != chosen else { return }
            waiting?.cancel()
            level.model.highlighted = chosen
            if let chosen, case .submenu = level.model.entries[chosen], level.model.opened != chosen {
                apex = point
                wait(0.1) { $0.openSubmenu(chosen, in: depth, highlightFirst: false) }
            }
        }

        private func wait(_ delay: TimeInterval, then action: @escaping @MainActor (DesktopMenuCenter) -> Void) {
            waiting?.cancel()
            let work = DispatchWorkItem { [weak self] in
                MainActor.assumeIsolated { if let self { action(self) } }
            }
            waiting = work
            DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
        }

        private func watch(_ window: NSWindow) {
            monitor = NSEvent.addLocalMonitorForEvents(
                matching: [
                    .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseUp, .leftMouseDragged, .scrollWheel,
                ]
            ) { [weak self] event in
                let kept = MainActor.assumeIsolated { self?.mouse(event) ?? false }
                return kept ? nil : event
            }
            let center = NotificationCenter.default
            let leave: @Sendable (Notification) -> Void = { [weak self] _ in
                MainActor.assumeIsolated { self?.close() }
            }
            for name in [NSWindow.willCloseNotification, NSWindow.didResizeNotification, NSWindow.didMoveNotification] {
                observers.append(center.addObserver(forName: name, object: window, queue: .main, using: leave))
            }
            observers.append(
                center.addObserver(
                    forName: NSApplication.didResignActiveNotification, object: nil, queue: .main, using: leave))
            if let panel = levels.first?.panel {
                observers.append(
                    center.addObserver(
                        forName: NSWindow.didResignKeyNotification, object: panel, queue: .main, using: leave))
            }
        }

        /// `true` for an event that goes no further.
        private func mouse(_ event: NSEvent) -> Bool {
            let point = NSEvent.mouseLocation
            let depth = levels.lastIndex { $0.panel.surfaceFrame.contains(point) }
            switch event.type {
            case .leftMouseDragged:
                pointerMoved()
                return false
            case .leftMouseUp:
                guard let depth else { return false }
                // The press that opened it, let go where it was.
                let moved = hypot(point.x - pressedAt.x, point.y - pressedAt.y) > 4
                guard moved || Date.now.timeIntervalSince(openedAt) > 0.3 else { return false }
                let level = levels[depth]
                if let row = level.model.row(at: level.panel.surfaceFrame.maxY - point.y) { choose(row, in: depth) }
                return false
            case .scrollWheel:
                return depth == nil
            default:
                guard depth == nil else { return event.type != .leftMouseDown }
                close()
                return true
            }
        }

        // MARK: The keyboard

        private func step(_ offset: Int, from current: Int?, in depth: Int) {
            highlight(DesktopMenuSteps.move(offset, from: current, in: levels[depth].model.titles), in: depth)
        }

        private func highlight(_ row: Int?, in depth: Int) {
            waiting?.cancel()
            levels[depth].model.highlighted = row
            levels[depth].model.revealed = row
        }

        private func key(_ event: NSEvent) -> Bool {
            guard let model = levels.last?.model else { return false }
            let depth = levels.count - 1
            let isTyping = !typed.isEmpty && Date.now.timeIntervalSince(typedAt) < 1
            switch DesktopMenuKey(
                code: event.keyCode, characters: event.characters ?? "", rightToLeft: rightToLeft, isTyping: isTyping)
            {
            case .move(let offset): step(offset, from: model.highlighted, in: depth)
            case .first: step(1, from: nil, in: depth)
            case .last: step(-1, from: nil, in: depth)
            case .choose:
                guard let row = model.highlighted else { break }
                if case .submenu = model.entries[row] {
                    openSubmenu(row, in: depth, highlightFirst: true)
                } else {
                    choose(row, in: depth)
                }
            case .openSubmenu:
                if let row = model.highlighted { openSubmenu(row, in: depth, highlightFirst: true) }
            case .back:
                if depth > 0 { closeSubmenus(of: depth - 1) }
            case .close:
                // A submenu first, then the menu.
                if depth > 0 { closeSubmenus(of: depth - 1) } else { close() }
            case .type(let letters):
                typed = isTyping ? typed + letters : letters
                typedAt = .now
                if let row = DesktopMenuSteps.find(typed, from: model.highlighted, in: model.titles) {
                    highlight(row, in: depth)
                }
            case .nothing:
                break
            }
            return true
        }
    }

    // MARK: - Drawing

    private let menuSpace = "desktopMenu"

    /// A menu's surface with its rows, and its shadow's room around it.
    struct DesktopMenuSurface: View {
        let model: DesktopMenuModel
        let zoom: DynamicTypeSize
        let rightToLeft: Bool
        let isSubmenu: Bool
        let moved: () -> Void
        let choose: (Int) -> Void
        /// Set once it's been measured.
        var width: CGFloat?
        var height: CGFloat?
        var scrolls = false
        var isAbove = false

        var body: some View {
            Group {
                if scrolls {
                    ScrollViewReader { scroller in
                        ScrollView { rows }
                            .onChange(of: model.revealed) { _, row in
                                if let row { scroller.scrollTo(row) }
                            }
                    }
                } else {
                    rows
                }
            }
            .frame(width: width, height: height)
            .fixedSize(horizontal: width == nil, vertical: height == nil)
            .coordinateSpace(.named(menuSpace))
            .modifier(DesktopFloatSurface())
            .onContinuousHover { _ in moved() }
            .accessibilityElement(children: .contain)
            .modifier(DesktopFloatPop(from: origin, duration: isSubmenu ? 0.12 : DesktopTokens.popDuration))
            .padding(DesktopFloat.shadowRoom)
            .environment(\.windowZoom, zoom)
            .environment(\.dynamicTypeSize, zoom)
            .environment(\.layoutDirection, rightToLeft ? .rightToLeft : .leftToRight)
        }

        private var origin: UnitPoint { isSubmenu ? .topLeading : isAbove ? .bottom : .top }

        private var rows: some View {
            let icons = model.entries.showIcons
            return VStack(alignment: .leading, spacing: 0) {
                ForEach(model.entries.indices, id: \.self) { index in
                    DesktopMenuRow(
                        entry: model.entries[index], showsIcon: icons,
                        isHighlighted: model.highlighted == index || model.opened == index,
                        choose: { choose(index) }
                    )
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named(menuSpace))
                    } action: { frame in
                        model.rows[index] = frame.minY...max(frame.minY, frame.maxY)
                    }
                    .id(index)
                }
            }
            .padding(Theme.zoomed(DesktopFloat.padding, for: zoom))
        }
    }

    /// A row. The menu itself takes the clicks (`DesktopMenuCenter.mouse`), so one can start on the
    /// button and end here.
    private struct DesktopMenuRow: View {
        let entry: DesktopMenuEntry
        let showsIcon: Bool
        let isHighlighted: Bool
        let choose: () -> Void
        @Environment(\.windowZoom) private var zoom
        @Environment(\.colorSchemeContrast) private var contrast

        private func zoomed(_ length: CGFloat) -> CGFloat { Theme.zoomed(length, for: zoom) }

        var body: some View {
            switch entry {
            case .item(let item):
                let tint = item.isDestructive ? Theme.danger : Theme.ink
                box(icon: item.systemImage, tint: tint, isDestructive: item.isDestructive) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: item.title).lineLimit(1).truncationMode(.tail)
                        if let detail = item.detail {
                            Text(verbatim: detail)
                                .scaledFont(size: 12.5)
                                .foregroundStyle(Theme.secondaryInk)
                                .lineLimit(3)
                        }
                    }
                } end: {
                    if let shortcut = item.shortcut {
                        Text(verbatim: shortcut.keys).scaledFont(size: 12.5).foregroundStyle(Theme.secondaryInk)
                    }
                    if item.isChecked { Image(systemName: "checkmark").scaledFont(size: 12, weight: .semibold) }
                }
                .opacity(item.isDisabled ? 0.5 : 1)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: item.title))
                .accessibilityValue(Text(verbatim: item.detail ?? ""))
                .accessibilityAddTraits(item.isChecked ? [.isButton, .isSelected] : .isButton)
                .accessibilityAction { choose() }
                .disabled(item.isDisabled)
            case .submenu(let menu):
                box(icon: menu.systemImage, tint: Theme.ink) {
                    Text(verbatim: menu.title).lineLimit(1).truncationMode(.tail)
                } end: {
                    // Turns round by itself where the words run right to left.
                    Image(systemName: "chevron.forward")
                        .scaledFont(size: 11, weight: .semibold)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .opacity(menu.isDisabled ? 0.5 : 1)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: menu.title))
                .accessibilityAddTraits(.isButton)
                .accessibilityAction { choose() }
                .disabled(menu.isDisabled)
            case .separator:
                Rectangle()
                    .fill(contrast == .increased ? Theme.secondaryInk : DesktopFloat.separator)
                    .frame(height: 1)
                    .padding(.horizontal, zoomed(10))
                    .padding(.vertical, zoomed(6))
                    .accessibilityHidden(true)
            case .heading(let title):
                words(title, weight: .medium).padding(.top, zoomed(8)).padding(.bottom, zoomed(4))
                    .accessibilityAddTraits(.isHeader)
            case .note(let note):
                words(note, weight: .regular).padding(.top, zoomed(4)).padding(.bottom, zoomed(6))
            }
        }

        private func words(_ text: String, weight: Font.Weight) -> some View {
            Text(verbatim: text)
                .scaledFont(size: 12.5, weight: weight)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: zoomed(256), alignment: .leading)
                .padding(.horizontal, zoomed(10))
        }

        private func box(
            icon: String?, tint: Color, isDestructive: Bool = false, @ViewBuilder label: () -> some View,
            @ViewBuilder end: () -> some View
        ) -> some View {
            let shape = RoundedRectangle(cornerRadius: zoomed(DesktopFloat.rowRadius), style: .continuous)
            let fill = isDestructive ? Theme.danger.opacity(0.12) : DesktopFloat.selection
            return HStack(spacing: zoomed(10)) {
                if showsIcon, let icon {
                    Image(systemName: icon)
                        .scaledFont(size: 14)
                        .foregroundStyle(isDestructive ? tint : Theme.secondaryInk)
                        .frame(width: zoomed(18))
                }
                label()
                Spacer(minLength: zoomed(14))
                end()
            }
            .scaledFont(size: 14)
            .foregroundStyle(tint)
            .padding(.horizontal, zoomed(10))
            .padding(.vertical, zoomed(4))
            .frame(minHeight: zoomed(DesktopFloat.row))
            .background { if isHighlighted { shape.fill(fill) } }
            // The fill alone is faint: a clear edge with Increase Contrast.
            .overlay { if isHighlighted, contrast == .increased { shape.strokeBorder(tint, lineWidth: 1) } }
            .contentShape(shape)
        }
    }
#endif
