#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// The sidebar in Sessions, as on the web: a search, what you pinned, every Bot's independent
    /// sessions by day, and the archive folded at the end. New Session is in the bar above; it's
    /// listed here only in the rail, which has no bar, and while it holds words you haven't sent.
    struct SessionListView: View {
        let model: AppModel
        let compact: Bool
        @Binding var selection: Contact.ID?
        /// Opens a session in a tab of its own (`SessionTabs`).
        let openTab: (Contact.ID) -> Void
        /// Scrolls the open session to a message a search found (`RootView`); without it, a result
        /// only opens its session.
        var showMessage: ((MessageHit) -> Void)?

        @State private var search = ""
        @State private var messages = SessionMessageSearch()
        /// The result whose session is loading, and why the last one couldn't show.
        @State private var finding: Contact.ID?
        @State private var findProblem: String?
        @State private var findTask: Task<Void, Never>?
        @State private var sheet: SessionSheet?
        @State private var renaming: Contact.ID?
        @State private var draftIsHovered = false
        /// Whether the archive is unfolded; `nil` until you say, when it follows the open session.
        /// Remembered apart for a search, whose matches in it show at once.
        @State private var browsesArchive: Bool?
        @State private var searchesArchive = true
        @State private var now = Date.now
        @State private var scrollPosition = ScrollPosition()
        @FocusState private var listIsFocused: Bool
        @FocusState private var searchIsFocused: Bool
        @Environment(\.gatewayOnline) private var isOnline

        private var list: SessionList { model.sessions }
        /// The rail has no search, so it shows every session.
        private var query: String { compact ? "" : search.trimmingCharacters(in: .whitespacesAndNewlines) }

        var body: some View {
            let shown = model.sessionSections(matching: query, open: selection)
            let archiveIsOpen = showsArchive(shown)
            let order = self.order(shown, archiveIsOpen: archiveIsOpen)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: compact ? 2 : 1) {
                    if compact {
                        railNewSession
                        ForEach(shown.pinned + shown.recent) { railRow($0) }
                    } else {
                        sections(shown, archiveIsOpen: archiveIsOpen)
                    }
                }
                .padding(.horizontal, compact ? 6 : 10)
                .padding(.bottom, 6)
            }
            .scrollPosition($scrollPosition)
            .scrollKnob($scrollPosition, hidden: compact)
            .focusable()
            .focused($listIsFocused)
            .focusEffectDisabled()
            .onKeyPress(.downArrow) { moveSelection(by: 1, in: order) }
            .onKeyPress(.upArrow) { moveSelection(by: -1, in: order) }
            .safeAreaBar(edge: .top, spacing: 0) {
                // Nothing to search until there is a session.
                if !compact, !list.rows.isEmpty { searchField(first: order.first { $0.id != shown.open?.id }) }
            }
            .background(Theme.window)
            .onAppear { list.isShown = true }
            .onDisappear { list.isShown = false }
            .onChange(of: selection) { _, selected in
                renaming = nil
                if selected == SessionRef.newID { search = "" }
                if selected != finding { stopFinding() }
            }
            // Once asked for, the messages follow what you type.
            .onChange(of: query) { _, words in
                stopFinding()
                findProblem = nil
                if words.isEmpty {
                    messages.reset()
                } else if messages.isOn {
                    messages.start(words, in: model, pause: .milliseconds(450))
                }
            }
            .onDisappear {
                stopFinding()
                messages.reset()
            }
            .sessionSheets($sheet, model: model, open: openTab)
            // Again once the gateway is back, or its Bots change. Not the view's own task: going to
            // Bots would cancel the read halfway.
            .onChange(of: readable, initial: true) { _, bots in
                if !bots.isEmpty { Task { await list.refresh() } }
                // An answer is good only for the link it came on.
                if messages.isOn, !query.isEmpty { messages.start(query, in: model, pause: .milliseconds(450)) }
            }
            // The rows say how long ago.
            .task {
                while !Task.isCancelled {
                    now = .now
                    try? await Task.sleep(for: .seconds(60))
                }
            }
        }

        /// The Bots whose sessions can be read now.
        private var readable: Set<Contact.ID> {
            isOnline ? Set(model.contacts.filter { $0.kind == .agent }.map(\.id)) : []
        }

        private func showsArchive(_ shown: SessionSections) -> Bool {
            guard query.isEmpty else { return searchesArchive }
            return browsesArchive ?? shown.archived.contains { $0.id == selection }
        }

        /// The rows on show from the top, for the arrow keys.
        private func order(_ shown: SessionSections, archiveIsOpen: Bool) -> [SessionRow] {
            var rows: [SessionRow] = []
            if let open = shown.open { rows.append(open) }
            rows += shown.pinned
            rows += shown.recent
            if archiveIsOpen, !compact { rows += shown.archived }
            return rows
        }

        // MARK: - The search

        private func searchField(first: SessionRow?) -> some View {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                TextField("Search", text: $search)
                    .textFieldStyle(.plain)
                    .textInputTint()
                    .macPlaceholderInk()
                    .scaledFont(size: 14)
                    .focused($searchIsFocused)
                    .accessibilityLabel(Text("Search Sessions"))
                    .onSubmit { if !query.isEmpty, let first { selection = first.id } }
                    .onExitCommand { search = "" }
                    .onKeyPress(.downArrow) {
                        guard let first else { return .ignored }
                        selection = first.id
                        listIsFocused = true
                        return .handled
                    }
                if !search.isEmpty {
                    Button("Clear Search", systemImage: "xmark.circle.fill") { search = "" }
                        .labelStyle(.iconOnly)
                        .buttonStyle(.clickable)
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                }
            }
            .padding(.horizontal, 12)
            .zoomedFrame(height: 36)
            .background(Theme.ink.opacity(0.05), in: Capsule())
            .overlay {
                if searchIsFocused {
                    Capsule().inset(by: -2).strokeBorder(Theme.newLine.opacity(0.5), lineWidth: 2)
                        .allowsHitTesting(false)
                }
            }
            .padding(.horizontal, 10)
            .padding(.top, 2)
            .padding(.bottom, 6)
        }

        // MARK: - The sections

        @ViewBuilder private func sections(_ shown: SessionSections, archiveIsOpen: Bool) -> some View {
            if query.isEmpty, let draft { draftRow(draft) }
            if let open = shown.open {
                heading("Open Now")
                row(open)
            }
            if !query.isEmpty, shown.count == 0, !messages.isOn { noMatches }
            if !shown.pinned.isEmpty {
                heading("Pinned")
                ForEach(shown.pinned) { row($0) }
            }
            ForEach(SessionAge.groups(shown.recent, now: now)) { group in
                heading(group.age.title)
                ForEach(group.rows) { row($0) }
            }
            if !shown.archived.isEmpty {
                archiveHeading(count: shown.archived.count, isOpen: archiveIsOpen)
                if archiveIsOpen { ForEach(shown.archived) { row($0) } }
            }
            if !query.isEmpty {
                SessionMessageResults(
                    model: model, search: messages, query: query, hasNames: shown.count > 0, open: show,
                    openTab: openTab, finding: finding, problem: findProblem)
            }
            notes(isEmpty: list.rows.isEmpty)
        }

        /// Opens a result's session, then goes to the message once it has loaded.
        private func show(_ hit: MessageHit) {
            stopFinding()
            findProblem = nil
            finding = hit.contactID
            if selection != hit.contactID { selection = hit.contactID }
            findTask = Task {
                let place = await model.locateInSession(hit)
                guard !Task.isCancelled else { return }
                finding = nil
                findTask = nil
                switch place {
                case .success(let found): showMessage?(found)
                case .failure(let problem):
                    let words = AppModel.describe(problem)
                    findProblem = words
                    AccessibilityNotification.Announcement(words).post()
                }
            }
        }

        private func stopFinding() {
            findTask?.cancel()
            findTask = nil
            finding = nil
        }

        private func heading(_ title: LocalizedStringKey) -> some View {
            Text(title)
                .desktopText(.caption)
                .padding(.horizontal, 12)
                .padding(.top, 16)
                .padding(.bottom, 6)
                .accessibilityAddTraits(.isHeader)
        }

        private func archiveHeading(count: Int, isOpen: Bool) -> some View {
            Button {
                if query.isEmpty { browsesArchive = !isOpen } else { searchesArchive = !isOpen }
            } label: {
                HStack(spacing: 5) {
                    Text("Archived")
                    Image(systemName: isOpen ? "chevron.down" : "chevron.right").scaledFont(size: 9, weight: .semibold)
                    Spacer(minLength: 0)
                    Text(count, format: .number).monospacedDigit()
                }
                .desktopText(.caption)
                .padding(.horizontal, 12)
                .zoomedFrame(height: DesktopControls.row)
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
            .padding(.top, 8)
            .accessibilityLabel(Text("Archived, \(count) sessions"))
            .accessibilityValue(isOpen ? Text("Expanded") : Text("Collapsed"))
        }

        @ViewBuilder private func row(_ row: SessionRow) -> some View {
            if renaming == row.id {
                SectionNameField(name: row.name, prompt: "Session name") { name in
                    // Left as it was isn't a name of yours: Hermes may still give it a better one.
                    if name != row.name { model.sessionMarks.rename(row.id, to: name) }
                    if renaming == row.id { renaming = nil }
                } cancel: {
                    renaming = nil
                }
            } else {
                let contact = model.sessionContact(for: row.id)
                let isSelected = selection == row.id
                SessionRowView(
                    row: row, bot: contact?.name, activity: activity(row, contact), isSelected: isSelected,
                    // The open session never counts against itself. Its chat still does while you're
                    // away from the Mac or behind another app, for the NEW line and your other devices.
                    unread: isSelected ? 0 : contact?.unreadCount ?? 0,
                    hasDraft: !isSelected && !model.drafts[row.id].isEmpty, now: now,
                    open: { open(row.id) }, openTab: { openTab(row.id) },
                    rename: { renaming = row.id },
                    duplicate: { SessionSheet.copyEntry(for: row, in: model) { sheet = .duplicate(row) } },
                    marks: model.sessionMarks)
            }
        }

        /// With ⌘ held, in a tab of its own, as a browser opens a link.
        private func open(_ id: Contact.ID) {
            if NSEvent.modifierFlags.contains(.command) { openTab(id) } else { selection = id }
        }

        private func activity(_ row: SessionRow, _ contact: Contact?) -> Contact.Activity {
            contact?.activity == .needsYou ? .needsYou : row.isRunning ? .working : contact?.activity ?? .idle
        }

        /// New Session's unsent words.
        private var draft: String? {
            let words = model.drafts[SessionRef.newID].trimmingCharacters(in: .whitespacesAndNewlines)
            return words.isEmpty ? nil : words
        }

        private func draftRow(_ words: String) -> some View {
            let isSelected = selection == SessionRef.newID
            return Button {
                selection = SessionRef.newID
            } label: {
                HStack(spacing: 8) {
                    OneLine(words).desktopText(.row)
                    Text("Draft").desktopText(.caption)
                }
                .sessionRowBox(isSelected: isSelected, isHovering: draftIsHovered)
            }
            .buttonStyle(OpensOnPress { selection = SessionRef.newID })
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
            .onHover { draftIsHovered = $0 }
            .padding(.top, 8)
            .accessibilityLabel(Text("New Session, draft: \(words)"))
            .accessibilityAddTraits(isSelected ? .isSelected : [])
        }

        // MARK: - The rail

        private var railNewSession: some View {
            railItem(SessionRef.newID, open: { selection = SessionRef.newID }) {
                Image(systemName: "plus")
                    .scaledFont(size: 16, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .zoomedFrame(width: 44, height: 32)
            }
            .tip("New Session", hint: false)
            .accessibilityLabel(Text("New Session"))
        }

        private func railRow(_ row: SessionRow) -> some View {
            let contact = model.sessionContact(for: row.id)
            let activity = self.activity(row, contact)
            let unread = selection == row.id ? 0 : contact?.unreadCount ?? 0
            return railItem(row.id, open: { open(row.id) }) {
                if let contact {
                    AgentAvatar(contact: contact.showing(activity), size: 36)
                        .overlay(alignment: .topTrailing) {
                            ContactIndicator(needsYou: false, unreadCount: unread, metrics: .macTile)
                                .offset(x: 5, y: -3)
                        }
                }
            }
            .tip([contact?.name, row.name].compactMap(\.self).joined(separator: ": "), hint: false)
            .accessibilityLabel(Text(verbatim: [row.name, contact?.name].compactMap(\.self).joined(separator: ", ")))
            .accessibilityValue(SessionRowView.spoken(activity, unread: unread))
        }

        private func railItem(
            _ id: Contact.ID, open: @escaping () -> Void, @ViewBuilder label: () -> some View
        ) -> some View {
            let isSelected = selection == id
            let shape = RoundedRectangle(cornerRadius: DesktopTokens.radius)
            return Button(action: open) {
                label()
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background(isSelected ? Theme.sidebarSelection : .clear, in: shape)
                    .hoverHighlight(in: shape, isSidebar: true)
                    .contentShape(shape)
            }
            .buttonStyle(OpensOnPress(open: open))
            .desktopFocusRing(in: shape, inside: true)
            .accessibilityAddTraits(isSelected ? .isSelected : [])
        }

        // MARK: - Under the list

        private var noMatches: some View {
            VStack(spacing: 8) {
                Text(list.hasMore ? "No matches in the sessions loaded so far" : "No matching sessions")
                    .multilineTextAlignment(.center)
                Button("Show All Sessions") { search = "" }.buttonStyle(.clickable(.bordered))
            }
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 20)
        }

        /// More to load, what couldn't be read, or why it's empty.
        @ViewBuilder private func notes(isEmpty: Bool) -> some View {
            if let problem = list.problem {
                VStack(alignment: .leading, spacing: 8) {
                    note(Text(verbatim: problem))
                    Button("Try Again") { Task { await list.refresh() } }
                        .buttonStyle(.clickable(.bordered))
                        .disabled(list.isLoading)
                        .padding(.horizontal, 10)
                }
            } else if list.isLoading, isEmpty {
                ProgressView().controlSize(.small).frame(maxWidth: .infinity).padding(.vertical, 20)
            } else if isEmpty {
                note(
                    list.hasLoaded
                        ? Text("No sessions yet. The ones you start show here.")
                        : Text("Sessions show here once you're connected."))
            }
            if list.hasMore {
                Button(list.isLoading ? "Loading Older Sessions…" : "Load Older Sessions") {
                    Task { await list.showMore() }
                }
                .buttonStyle(.clickable)
                .disabled(list.isLoading)
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.secondaryInk)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
            }
        }

        private func note(_ text: Text) -> some View {
            text
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10)
                .padding(.vertical, 12)
        }

        private func moveSelection(by offset: Int, in rows: [SessionRow]) -> KeyPress.Result {
            guard renaming == nil else { return .ignored }
            let ids = [SessionRef.newID] + rows.map(\.id)
            let current = ids.firstIndex { $0 == selection } ?? 0
            selection = ids[min(max(current + offset, 0), ids.count - 1)]
            return .handled
        }
    }

    /// A session in the list: its name and how long ago, or what it wants of you. The same actions
    /// are in the ⋯ under the pointer, a right-click and VoiceOver's actions.
    private struct SessionRowView: View {
        let row: SessionRow
        let bot: String?
        let activity: Contact.Activity
        let isSelected: Bool
        let unread: Int
        let hasDraft: Bool
        let now: Date
        let open: () -> Void
        let openTab: () -> Void
        let rename: () -> Void
        /// Duplicate, as it stands now; `nil` when there's nothing to copy.
        let duplicate: () -> DesktopMenuEntry?
        let marks: SessionMarks

        @State private var isHovering = false
        /// Its menu is showing, with the pointer on that: the ⋯ stays.
        @State private var isMenuOpen = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        private var showsMore: Bool { isHovering || isMenuOpen }

        var body: some View {
            Button(action: open) {
                HStack(spacing: 10) {
                    OneLine(row.name)
                        .desktopText(
                            .row, weight: unread > 0 ? .medium : nil,
                            color: row.isArchived && !isSelected ? Theme.secondaryInk : nil)
                    // At the row's end whichever way its name reads; the ⋯ takes its place.
                    note.opacity(showsMore ? 0 : 1).zoomedFrame(minWidth: 24, alignment: .trailing)
                }
                .sessionRowBox(isSelected: isSelected, isHovering: showsMore)
            }
            .buttonStyle(OpensOnPress(open: open))
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
            .tip([row.name, bot].compactMap(\.self).joined(separator: " · "), hint: false)
            .accessibilityLabel(Text(verbatim: [row.name, bot].compactMap(\.self).joined(separator: ", ")))
            .accessibilityValue(Self.spoken(activity, unread: unread))
            .accessibilityAddTraits(isSelected ? .isSelected : [])
            .accessibilityActions { DesktopMenuItems(actions()) }
            .overlay(alignment: .trailing) {
                DesktopMenuButton(alignment: .end, entries: actions) { isOpen in
                    Image(systemName: "ellipsis")
                        .scaledFont(size: 14)
                        .foregroundStyle(Theme.ink)
                        .zoomedFrame(width: 32, height: 32)
                        .background { if isOpen { Circle().fill(Theme.selection) } }
                        .hoverHighlight(in: Circle())
                        .contentShape(Circle())
                }
                .fixedSize()
                .padding(.trailing, 4)
                .opacity(showsMore ? 1 : 0)
                .animation(DesktopControls.fade(reduceMotion), value: showsMore)
                .allowsHitTesting(showsMore)
                .accessibilityHidden(true)
                .onPreferenceChange(DesktopFloatIsOpen.self) { isMenuOpen = $0 }
            }
            .contextMenu { DesktopMenuItems(actions()) }
            .onHover { isHovering = $0 }
        }

        private func actions() -> [DesktopMenuEntry] {
            var entries: [DesktopMenuEntry] = [
                .action(
                    String(localized: "Open in New Tab"), systemImage: "plus.rectangle.on.rectangle",
                    action: { openTab() }),
                .action(String(localized: "Rename"), systemImage: "pencil", action: { rename() }),
            ]
            if let copy = duplicate() { entries.append(copy) }
            if !row.isArchived {
                entries.append(
                    .action(
                        row.isPinned ? String(localized: "Unpin") : String(localized: "Pin"),
                        systemImage: row.isPinned ? "pin.slash" : "pin"
                    ) { marks.setPinned(!row.isPinned, row.id) })
            }
            entries.append(
                .action(
                    row.isArchived ? String(localized: "Restore") : String(localized: "Archive"),
                    systemImage: row.isArchived ? "arrow.uturn.backward" : "archivebox"
                ) { marks.setArchived(!row.isArchived, row.id) })
            return entries
        }

        /// One thing at most: that it needs you, what's unread, that it's working, or when it was.
        @ViewBuilder private var note: some View {
            if activity == .needsYou {
                DesktopDot(color: Theme.needsYouInk)
            } else if unread > 0 {
                ContactIndicator(needsYou: false, unreadCount: unread)
            } else if activity == .working {
                DesktopDot(color: Theme.online)
            } else {
                Text(verbatim: hasDraft ? String(localized: "Draft") : Self.age(row.lastActive, now: now))
                    .desktopText(.caption)
                    .monospacedDigit()
                    .lineLimit(1)
                    .fixedSize()
            }
        }

        static func spoken(_ activity: Contact.Activity, unread: Int) -> Text {
            switch activity {
            case .needsYou: Text("Needs you")
            case .working: Text("Working…")
            case .idle: unread > 0 ? Text("\(unread) unread") : Text(verbatim: "")
            }
        }

        /// How long ago, in the few letters a row has room for; older than a week, its day.
        static func age(_ date: Date?, now: Date, calendar: Calendar = .current) -> String {
            guard let date else { return "" }
            let minutes = Int(now.timeIntervalSince(date) / 60)
            if minutes < 1 { return String(localized: "now") }
            if minutes < 60 { return String(localized: "\(minutes)m") }
            if minutes < 24 * 60 { return String(localized: "\(minutes / 60)h") }
            if minutes < 7 * 24 * 60 { return String(localized: "\(minutes / (24 * 60))d") }
            let isThisYear = calendar.isDate(date, equalTo: now, toGranularity: .year)
            return isThisYear
                ? date.formatted(.dateTime.month(.abbreviated).day())
                : date.formatted(.dateTime.month(.abbreviated).year())
        }
    }

    extension View {
        /// A session row's box: a quiet fill under the pointer, a plain one for the open session.
        fileprivate func sessionRowBox(isSelected: Bool, isHovering: Bool = false) -> some View {
            frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .zoomedFrame(minHeight: DesktopControls.row)
                .desktopRow(isOn: isSelected, isHovered: isHovering, fill: Theme.sidebarSelection)
        }
    }

    extension Contact {
        fileprivate func showing(_ activity: Activity) -> Contact {
            var contact = self
            contact.activity = activity
            return contact
        }
    }
#endif
