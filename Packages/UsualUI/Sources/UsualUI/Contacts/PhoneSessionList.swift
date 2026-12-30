#if os(iOS)
    import HermesKit
    import SwiftUI

    /// Sessions on iPhone: what you pinned, then the rest newest first, and the archive folded at the
    /// end. A quiet line or two a row, with one mark at most. The actions are in a row's swipes and
    /// its menu; Settings, Search and New Session are under your thumb.
    struct PhoneSessionList<Settings: View>: View {
        let model: AppModel
        /// Its tab is the one on show, so the sessions are read.
        let isShown: Bool
        @Binding var selection: Contact.ID?
        @ViewBuilder let settings: Settings

        @State private var search = ""
        @State private var showsArchive = false
        @State private var renaming: SessionRow?
        @State private var newName = ""
        @Environment(\.gatewayOnline) private var isOnline
        @Environment(\.horizontalSizeClass) private var sizeClass

        private var list: SessionList { model.sessions }
        private var query: String { search.trimmingCharacters(in: .whitespacesAndNewlines) }

        var body: some View {
            let shown = model.sessionSections(matching: query)
            List {
                if query.isEmpty, let draft { draftRow(draft) }
                if !shown.pinned.isEmpty {
                    Section("Pinned") { ForEach(shown.pinned) { row($0) } }
                }
                if !shown.recent.isEmpty {
                    Section("Recent") { ForEach(shown.recent) { row($0) } }
                }
                if !shown.archived.isEmpty { archive(shown.archived) }
                if !list.rows.isEmpty, let problem = list.problem { problemRow(problem) }
                if list.hasMore { loadMore }
            }
            .listStyle(.plain)
            .overlay { if shown.count == 0, draft == nil || !query.isEmpty { empty } }
            // In a task of its own: leaving the list would cancel the read halfway.
            .refreshable { await Task { @MainActor in await list.refresh() }.value }
            .phoneInboxBar(search: $search, prompt: "Search Sessions") { settings } new: { newSession }
            .alert("Rename Session", isPresented: isRenaming, presenting: renaming) { row in
                TextField("Session name", text: $newName)
                Button("Cancel", role: .cancel) {}
                Button("Rename") {
                    // Left as it was isn't a name of yours: Hermes may still give it a better one.
                    if newName != row.name { model.sessionMarks.rename(row.id, to: newName) }
                }
            } message: { _ in
                Text("The name shows only on this device. Leave it empty to use the session's own.")
            }
            // Again when you come back to the tab, the gateway is back, or its Bots change.
            .onChange(of: isShown ? readable : [], initial: true) { _, bots in
                if !bots.isEmpty { Task { await list.refresh() } }
            }
        }

        /// The Bots whose sessions can be read now.
        private var readable: Set<Contact.ID> {
            isOnline ? Set(model.contacts.filter { $0.kind == .agent }.map(\.id)) : []
        }

        /// Then every session is with it, and its name says nothing.
        private var hasOneBot: Bool { model.contacts.count(where: { $0.kind == .agent }) == 1 }

        private var isRenaming: Binding<Bool> {
            Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })
        }

        // MARK: - Rows

        private func row(_ row: SessionRow) -> some View {
            let contact = model.sessionContact(for: row.id)
            let isSelected = selection == row.id
            return Button {
                selection = row.id
            } label: {
                PhoneSessionRow(
                    row: row, bot: hasOneBot ? nil : contact?.name ?? row.ref.profile,
                    activity: contact?.activity == .needsYou
                        ? .needsYou : row.isRunning ? .working : contact?.activity ?? .idle,
                    unread: isSelected ? 0 : contact?.unreadCount ?? 0,
                    hasDraft: !model.drafts[row.id].isEmpty)
            }
            .listRowSeparator(.hidden)
            // Beside its chat on iPad; on iPhone the open session covers the list.
            .listRowBackground(isSelected && sizeClass == .regular ? Theme.selection : nil)
            .accessibilityAddTraits(isSelected ? .isSelected : [])
            .contextMenu {
                renameButton(row)
                if !row.isArchived { pinButton(row) }
                archiveButton(row)
            }
            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                if !row.isArchived { pinButton(row).tint(.orange) }
            }
            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                archiveButton(row).tint(.indigo)
                renameButton(row).tint(.gray)
            }
        }

        private func renameButton(_ row: SessionRow) -> some View {
            Button("Rename", systemImage: "pencil") {
                newName = row.name
                renaming = row
            }
        }

        private func pinButton(_ row: SessionRow) -> some View {
            Button(row.isPinned ? "Unpin" : "Pin", systemImage: row.isPinned ? "pin.slash" : "pin") {
                withAnimation(.smooth(duration: 0.25)) { model.sessionMarks.setPinned(!row.isPinned, row.id) }
            }
        }

        private func archiveButton(_ row: SessionRow) -> some View {
            Button(
                row.isArchived ? "Restore" : "Archive",
                systemImage: row.isArchived ? "arrow.uturn.backward" : "archivebox"
            ) {
                withAnimation(.smooth(duration: 0.25)) { model.sessionMarks.setArchived(!row.isArchived, row.id) }
            }
        }

        /// New Session's unsent words.
        private var draft: String? {
            let words = model.drafts[SessionRef.newID].trimmingCharacters(in: .whitespacesAndNewlines)
            return words.isEmpty ? nil : words
        }

        private func draftRow(_ words: String) -> some View {
            Button {
                selection = SessionRef.newID
            } label: {
                PhoneSessionLines(title: words, detail: String(localized: "Draft"))
            }
            .listRowSeparator(.hidden)
            .accessibilityLabel(Text("New Session, draft: \(words)"))
        }

        /// Folded until you open it; a search shows its matches at once.
        private func archive(_ rows: [SessionRow]) -> some View {
            let isOpen = showsArchive || !query.isEmpty
            return Section {
                if isOpen { ForEach(rows) { row($0) } }
            } header: {
                Button {
                    withAnimation(.smooth(duration: 0.25)) { showsArchive.toggle() }
                } label: {
                    HStack(spacing: 6) {
                        Text("Archived")
                        Spacer(minLength: 0)
                        Text(rows.count, format: .number).monospacedDigit()
                        Image(systemName: isOpen ? "chevron.down" : "chevron.forward").imageScale(.small)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(!query.isEmpty)
                .accessibilityLabel(Text("Archived, \(rows.count) sessions"))
                .accessibilityValue(isOpen ? Text("Expanded") : Text("Collapsed"))
            }
        }

        // MARK: - Around the list

        private var newSession: some View {
            Button("New Session", systemImage: "square.and.pencil") { selection = SessionRef.newID }
        }

        private var loadMore: some View {
            Button(list.isLoading ? "Loading Older Sessions…" : "Load Older Sessions") {
                Task { await list.showMore() }
            }
            .disabled(list.isLoading)
            .scaledFont(size: 15)
            .foregroundStyle(Theme.secondaryInk)
            .frame(maxWidth: .infinity, minHeight: 44)
            .listRowSeparator(.hidden)
        }

        private func problemRow(_ problem: String) -> some View {
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: problem).foregroundStyle(Theme.secondaryInk)
                tryAgain
            }
            .scaledFont(size: 15)
            .listRowSeparator(.hidden)
        }

        private var tryAgain: some View {
            Button("Try Again") { Task { await list.refresh() } }
                .buttonStyle(.bordered)
                .disabled(list.isLoading)
        }

        @ViewBuilder private var empty: some View {
            if !query.isEmpty {
                ContentUnavailableView(
                    "No Matching Sessions", systemImage: "magnifyingglass",
                    description: list.hasMore ? Text("Only the sessions loaded so far were searched.") : nil)
                    // Load Older Sessions stays in reach under it.
                    .allowsHitTesting(false)
            } else if let problem = list.problem {
                ContentUnavailableView {
                    Text("Couldn't Load Sessions")
                } description: {
                    Text(verbatim: problem)
                } actions: {
                    tryAgain
                }
            } else if list.isLoading {
                ProgressView().accessibilityLabel(Text("Loading sessions"))
            } else {
                ContentUnavailableView {
                    Text("No Sessions Yet")
                } description: {
                    list.hasLoaded
                        ? Text("The ones you start show here.")
                        : Text("Sessions show here once you're connected.")
                }
                .allowsHitTesting(false)
            }
        }
    }

    /// Its name, then what it's doing and which Bot it's with, where there's any of that to say.
    private struct PhoneSessionRow: View {
        let row: SessionRow
        let bot: String?
        let activity: Contact.Activity
        let unread: Int
        let hasDraft: Bool

        var body: some View {
            HStack(spacing: 12) {
                PhoneSessionLines(
                    title: row.name, detail: [state, bot].compactMap(\.self).joined(separator: " · "),
                    isUnread: unread > 0)
                mark.accessibilityHidden(true)
            }
            .accessibilityElement(children: .combine)
            .accessibilityValue(unread > 0 ? Text("\(unread) unread") : Text(verbatim: ""))
        }

        private var state: String? {
            switch activity {
            case .needsYou: String(localized: "Waiting for you")
            case .working: String(localized: "Working")
            case .idle: hasDraft ? String(localized: "Draft") : nil
            }
        }

        @ViewBuilder private var mark: some View {
            if activity == .needsYou {
                NeedsYouDot()
            } else if unread > 0 {
                ContactIndicator(needsYou: false, unreadCount: unread)
            } else if activity == .working {
                ProgressView().controlSize(.small)
            }
        }
    }

    private struct PhoneSessionLines: View {
        let title: String
        let detail: String
        var isUnread = false

        var body: some View {
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: TextDirection.keepingNumberSigns(title))
                    .scaledFont(size: 17, weight: isUnread ? .semibold : .regular)
                    .foregroundStyle(Theme.ink)
                    .naturalTextDirection()
                    .lineLimit(1, accessibility: 3)
                if !detail.isEmpty {
                    Text(verbatim: detail)
                        .scaledFont(size: 14)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1, accessibility: 2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
    }

    // MARK: - The bar

    extension View {
        /// Settings, Search and New at the bottom of a tab's list, over the tab bar or the keyboard.
        func phoneInboxBar(
            search: Binding<String>, prompt: LocalizedStringKey, @ViewBuilder settings: () -> some View,
            @ViewBuilder new: () -> some View
        ) -> some View {
            let bar = PhoneInboxBar(search: search, prompt: prompt, settings: settings(), new: new())
            return scrollDismissesKeyboard(.immediately)
                .safeAreaBar(edge: .bottom, spacing: 0) { bar }
        }
    }

    /// While you search, the field has the bar to itself, with a way out in New's place.
    private struct PhoneInboxBar<Settings: View, New: View>: View {
        @Binding var search: String
        let prompt: LocalizedStringKey
        let settings: Settings
        let new: New
        @FocusState private var isFocused: Bool

        var body: some View {
            GlassEffectContainer(spacing: 8) {
                HStack(spacing: 8) {
                    if !isFocused { settings.buttonStyle(PhoneBarButton()) }
                    field
                    if isFocused || !search.isEmpty {
                        Button("Close Search", systemImage: "xmark") {
                            search = ""
                            isFocused = false
                        }
                        .buttonStyle(PhoneBarButton())
                    } else {
                        new
                            .menuStyle(.button)
                            .buttonStyle(PhoneBarButton(isProminent: true))
                    }
                }
                .labelStyle(.iconOnly)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        }

        private var field: some View {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                TextField(prompt, text: $search)
                    .focused($isFocused)
                    .submitLabel(.search)
                    .autocorrectionDisabled()
                    .foregroundStyle(Theme.ink)
            }
            .scaledFont(size: 16)
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: PhoneBarButton.size)
            .contentShape(Capsule())
            .onTapGesture { isFocused = true }
            .glassEffect(.regular.interactive(), in: Capsule())
        }
    }

    private struct PhoneBarButton: ButtonStyle {
        static let size: CGFloat = 48
        var isProminent = false

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .font(.system(size: 18, weight: .medium))
                .foregroundStyle(isProminent ? Theme.primaryInk : Theme.ink)
                .frame(width: Self.size, height: Self.size)
                .contentShape(Circle())
                .glassEffect(
                    isProminent ? .regular.tint(Theme.primary).interactive() : .regular.interactive(), in: Circle())
        }
    }
#endif
