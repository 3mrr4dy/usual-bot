#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// The Mac sidebar's footer, as the web app has it: the account, which opens a menu (the gateway,
    /// Needs You, the Inbox, Routines, Settings), then the Inbox and Settings as plain icons. The
    /// rail keeps only the account. It sits on the sidebar with no glass of its own; only what it
    /// opens floats.
    struct SidebarFooter: View {
        let model: AppModel
        let gateway: GatewayAddress
        let compact: Bool
        let showSettings: () -> Void

        @Environment(\.openWindow) private var openWindow
        @Environment(\.openURL) private var openURL
        @Environment(\.reportProblem) private var reportProblem
        @State private var open: FooterPopUp?
        /// The row Up, Down and the pointer last picked, by ID; Return presses it.
        @State private var highlighted: String?
        @State private var footerView = ViewProbe.Box()
        @State private var popUpView = ViewProbe.Box()
        /// A click outside closed the pop-up: its mouse-up is kept from the app too.
        @State private var closedByClick = false
        /// Needs You's Restart asks first, as every Restart does.
        @State private var confirmsRestart = false
        @Zoomed private var itemHeight = GatewayStatusButton.height
        /// From the footer to what it opens.
        @Zoomed private var gap: CGFloat = 8
        /// Between the footer's buttons.
        private static let spacing: CGFloat = 4
        /// From the rail's edge to what its account opens.
        private static let railGap: CGFloat = 8
        /// The rail: the window's three buttons with their margins, and room around its avatars.
        /// `ContactsSplitView` folds the list to this, and the rail's list opens just past it.
        static let railWidth: Double = 88
        @Zoomed private var zoomedRail = SidebarFooter.railWidth

        enum FooterPopUp { case menu, needsYou }

        private static let watched: NSEvent.EventTypeMask = [
            .keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseUp, .rightMouseUp, .otherMouseUp,
        ]

        var body: some View {
            HStack(spacing: Self.spacing) {
                GatewayStatusButton(model: model, gateway: gateway, compact: compact, isOpen: open == .menu) {
                    toggle(.menu)
                }
                if !compact {
                    FooterIconButton(title: "Apps", systemImage: "square.grid.2x2") { run(.apps) }
                        .tip("Apps")
                    FooterIconButton(title: "Inbox", systemImage: "tray", count: model.inbox.unreadCount) {
                        run(.inbox)
                    }
                    .tip("Inbox")
                    .accessibilityValue(
                        model.inbox.unreadCount > 0
                            ? Text("\(model.inbox.unreadCount) unread in the Inbox") : Text(verbatim: ""))
                    FooterIconButton(title: "Settings", systemImage: "gearshape") { run(.settings) }
                        .tip("Settings", shortcut: .settings)
                }
            }
            .fixedSize(horizontal: compact, vertical: false)
            .background(ViewProbe(box: footerView))
            // Above the footer and as wide as it. In the rail the footer is the account's circle
            // alone, so what it opens keeps its 260 pt and starts 8 pt past the rail's edge, all of
            // it over the chat: over the rail's own list, the chat list's scroll area took hits meant
            // for it (checked with the accessibility hit test, December 2026).
            .overlay(alignment: .bottomLeading) {
                if let open {
                    popUp(open)
                        .fixedSize(horizontal: false, vertical: true)
                        .background(ViewProbe(box: popUpView))
                        // After the probe, so a click on the moved pop-up counts as inside it.
                        .offset(x: compact ? railListShift : 0)
                        .padding(.bottom, itemHeight + gap)
                        .transition(.opacity)
                }
            }
            .animation(.easeOut(duration: 0.12), value: open)
            .onKeyEvents(Self.watched, enabled: open != nil || closedByClick) { handle($0) }
            .onReceive(NotificationCenter.default.publisher(for: NSWindow.didResignKeyNotification)) { note in
                if (note.object as? NSWindow) === footerView.view?.window { close() }
            }
            // Signing out, switching gateways or folding into the rail takes what it was about away.
            .onChange(of: compact) { close() }
            .onChange(of: model.activeGateway?.id) { close() }
            .confirmationDialog("Restart Hermes?", isPresented: $confirmsRestart, titleVisibility: .visible) {
                Button("Restart") { Task { await model.checkup.restartToFinish() } }
            } message: {
                Text(RestartWords.confirm(running: model.checkup.runningAtRestart))
            }
            #if DEBUG
                .task { await openForStills() }
            #endif
        }

        /// From the circle's left edge to 8 pt past the rail's, which the circle is centred in: half
        /// the rail and half the circle, then the gap. The rail and the circle grow with the zoom, so
        /// it's 8 at every zoom (the list at x 96 beside an 88 pt rail, measured December 2026).
        private var railListShift: CGFloat { max(Self.railWidth, zoomedRail) / 2 + itemHeight / 2 + Self.railGap }

        @ViewBuilder private func popUp(_ which: FooterPopUp) -> some View {
            if compact {
                contents(of: which).zoomedFrame(width: 260)
            } else {
                contents(of: which).frame(maxWidth: .infinity)
            }
        }

        @ViewBuilder private func contents(of which: FooterPopUp) -> some View {
            switch which {
            case .menu:
                FooterMenu(
                    model: model, gateway: gateway, rows: menuRows, highlighted: highlighted,
                    hover: hover, run: run)
            case .needsYou:
                NeedsYouList(
                    model: model, items: NeedsYou.items(in: model), highlighted: highlighted,
                    hover: hover, press: press)
            }
        }

        private func hover(_ id: String, _ inside: Bool) {
            highlighted = FooterEvents.hover(id, inside: inside, highlighted: highlighted)
        }

        private func toggle(_ which: FooterPopUp) {
            highlighted = nil
            let opening = open != which
            open = opening ? which : nil
            if opening, which == .needsYou {
                Task { await model.refreshPluginHealthIfDue() }
            }
        }

        private func close() {
            open = nil
            highlighted = nil
        }

        // MARK: - What each row does

        /// The menu's rows that do something, top to bottom, for the keys.
        private var menuRows: [FooterMenu.Row] {
            var rows: [FooterMenu.Row] = []
            if !model.link.isOnline, let code = model.linkCode {
                rows.append(.copyCode(code.rawValue))
                if reportProblem != nil { rows.append(.report) }
            }
            return rows + FooterMenu.always
        }

        private func run(_ row: FooterMenu.Row) {
            close()
            switch row {
            case .copyCode(let code): ReportPasteboard.copy(code)
            case .report: if let code = model.linkCode { reportProblem?(code) }
            case .gateways:
                // Settings › Gateway: every gateway, Add Gateway, Sign Out.
                model.requestedCheckup = true
                showSettings()
            // In the menu's place, above the same account.
            case .needsYou: toggle(.needsYou)
            // `RootView` opens the Routines window on its Inbox.
            case .inbox: model.requestedInbox = true
            case .routines: openWindow(id: RoutinesWindow.id)
            case .apps: DesktopWorkspace.shared.show(.apps, using: openWindow)
            case .settings: showSettings()
            }
        }

        private func press(_ item: NeedsYouItem) {
            close()
            if item == .worthDoing(.thisMacOnly) {
                openURL(WorthDoingRow.reachGuide)
            } else if case .worthDoing(.pluginRestart) = item {
                if model.checkup.canRestart {
                    Task {
                        await model.checkup.readRunningForRestart()
                        confirmsRestart = true
                    }
                } else {
                    // Settings › Gateway's row says to restart it where it runs.
                    model.requestedCheckup = true
                    showSettings()
                }
            } else {
                NeedsYou.draft(item, in: model)
            }
        }

        /// The IDs Up and Down move through, and what Return does with each.
        private var actions: [(id: String, run: () -> Void)] {
            switch open {
            case .menu: menuRows.map { row in (row.id, { run(row) }) }
            case .needsYou: NeedsYou.items(in: model).map { item in (item.id, { press(item) }) }
            case nil: []
            }
        }

        // MARK: - Keys and clicks

        private func handle(_ event: NSEvent) -> Bool {
            let input: FooterEvents.Input
            switch event.type {
            case .keyDown: input = .key(code: event.keyCode, modifiers: event.modifierFlags)
            case .leftMouseUp, .rightMouseUp, .otherMouseUp: input = .mouseUp
            default: input = .mouseDown(inside: contains(footerView, event) || contains(popUpView, event))
            }
            let outcome = FooterEvents.outcome(
                of: input, isOpen: open != nil, closedByClick: closedByClick, ids: actions.map(\.id),
                highlighted: highlighted)
            // The click that closed it has its mouse-up kept too, so nothing gets half a click.
            switch input {
            case .key: break
            case .mouseDown: closedByClick = outcome == .close
            case .mouseUp: closedByClick = false
            }
            switch outcome {
            case .pass: return false
            case .swallow: return true
            case .close: close()
            case .highlight(let id): highlighted = id
            case .run(let index): actions[index].run()
            }
            return true
        }

        private func contains(_ box: ViewProbe.Box, _ event: NSEvent) -> Bool {
            guard let view = box.view, view.window === event.window else { return false }
            return view.bounds.contains(view.convert(event.locationInWindow, from: nil))
        }

        #if DEBUG
            /// `USUALBOT_OPEN_FOOTER=menu`, `needs-you` or `draft` (the list's first row pressed),
            /// shortly after sign-in, for stills taken from outside the app (`screencapture -l`).
            private func openForStills() async {
                let asked = ProcessInfo.processInfo.environment["USUALBOT_OPEN_FOOTER"]
                guard let asked, model.isSignedIn else { return }
                // sleep-ok: once the window has settled, as `USUALBOT_OPEN_PLUGINS` waits.
                try? await Task.sleep(for: .seconds(2))
                switch asked {
                case "menu": open = .menu
                case "needs-you": open = .needsYou
                case "draft": if let first = NeedsYou.items(in: model).first { press(first) }
                default: break
                }
            }
        #endif
    }

    /// A plain icon in the footer's row, with how much is new behind it, as on the web.
    /// The whole circle takes the click.
    struct FooterIconButton: View {
        let title: LocalizedStringKey
        let systemImage: String
        var count = 0
        let action: () -> Void

        static let side = DesktopControls.icon

        var body: some View {
            Button(action: action) {
                Label(title, systemImage: systemImage)
            }
            .buttonStyle(DesktopIconButtonStyle(side: Self.side))
            // Over the button, so the count keeps its colour and place; the click goes through it.
            .overlay(alignment: .topTrailing) {
                if count > 0 {
                    Text(verbatim: UnreadMarks.shown(count))
                        .scaledFont(size: 10, weight: .semibold)
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .zoomedPadding(.horizontal, 4)
                        .zoomedFrame(minWidth: 15, minHeight: 15)
                        .background(Capsule().fill(Theme.newPill))
                        .fixedSize()
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .desktopFocusRing(in: Circle())
        }
    }

    /// A round button above the rail's account: Expand Sidebar. All of the circle shows the
    /// hand and takes the click, not only the glyph.
    struct FooterCircleButton: View {
        let title: LocalizedStringKey
        let systemImage: String
        let action: () -> Void

        var body: some View {
            Button(action: action) {
                Label(title, systemImage: systemImage)
            }
            .buttonStyle(DesktopIconButtonStyle(side: ThreadPane.barItemHeight))
            .desktopFocusRing(in: Circle())
        }
    }

    /// An NSView behind a SwiftUI view, so a click's place in the window can be checked against it.
    struct ViewProbe: NSViewRepresentable {
        final class Box {
            weak var view: NSView?
        }

        let box: Box

        func makeNSView(context: Context) -> NSView {
            let view = NSView()
            box.view = view
            return view
        }

        func updateNSView(_ view: NSView, context: Context) { box.view = view }
    }
#endif
