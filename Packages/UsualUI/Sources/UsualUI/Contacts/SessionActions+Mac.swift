#if os(macOS)
    import HermesKit
    import SwiftUI

    /// What can be done with a session from its title or one of its messages. Set over the
    /// conversation by `SessionTabbedPane`, which shows the sheets.
    struct SessionActions: Equatable {
        /// The sheet on show.
        @MainActor @Observable final class Host {
            var sheet: SessionSheet?
        }

        let model: AppModel
        let host: Host

        static func == (a: Self, b: Self) -> Bool { a.model === b.model && a.host === b.host }

        /// Duplicate, then Tools and Profile: the items for a session's title.
        @MainActor func entries(for id: Contact.ID) -> [DesktopMenuEntry] {
            guard SessionRef(id: id) != nil else { return [] }
            var entries: [DesktopMenuEntry] = []
            if let row = model.sessionRows.first(where: { $0.id == id }),
                let copy = SessionSheet.copyEntry(for: row, in: model, show: { host.sheet = .duplicate(row) })
            {
                entries.append(copy)
            }
            entries.append(
                .action(String(localized: "Tools and Profile"), systemImage: "wrench.and.screwdriver") {
                    host.sheet = .tools(id)
                })
            return entries
        }

        /// A message with words you or the Bot said, in a session.
        static func canBranch(_ item: TranscriptItem, in chat: Contact.ID?) -> Bool {
            guard let chat, SessionRef(id: chat) != nil else { return false }
            return switch item.content {
            case .user(let text), .assistant(let text): !text.allSatisfy(\.isWhitespace)
            default: false
            }
        }

        /// The words are taken now: what arrives while the sheet is open was said after the branch.
        @MainActor func branch(from item: TranscriptItem, in chat: Contact.ID) {
            guard let row = model.sessionRows.first(where: { $0.id == chat }) else { return }
            host.sheet = .branch(row, model.branchContext(in: chat, upTo: item.id))
        }
    }

    extension EnvironmentValues {
        @Entry var sessionActions: SessionActions?
    }

    enum SessionSheet: Identifiable {
        case duplicate(SessionRow)
        case branch(SessionRow, BranchContext?)
        case tools(Contact.ID)

        var id: String {
            switch self {
            case .duplicate(let row): "duplicate \(row.id)"
            case .branch(let row, _): "branch \(row.id)"
            case .tools(let id): "tools \(id)"
            }
        }

        /// Duplicate in a session's menus, greyed out with why when it can't be now; `nil` when
        /// there's nothing to copy.
        @MainActor static func copyEntry(
            for row: SessionRow, in model: AppModel, show: @escaping @MainActor () -> Void
        ) -> DesktopMenuEntry? {
            let title = String(localized: "Duplicate Session")
            let symbol = "plus.square.on.square"
            return switch model.copyState(of: row) {
            case .unavailable: nil
            case .blocked(let reason): .action(title, systemImage: symbol, detail: reason, isDisabled: true) {}
            case .ready: .action(title, systemImage: symbol, action: show)
            }
        }
    }

    /// Branch from Here in a message's menus. A view of its own, so the link's state is watched by an
    /// open menu and not by every message.
    struct BranchButton: View {
        let actions: SessionActions
        let item: TranscriptItem
        let chat: Contact.ID

        var body: some View {
            let isOnline = actions.model.link.isOnline
            Button("Branch from Here", systemImage: "arrow.triangle.branch") {
                actions.branch(from: item, in: chat)
            }
            .disabled(!isOnline)
            if !isOnline { Text("Reconnect to branch from here") }
        }
    }

    extension View {
        /// `open`: shows a session made by one of them, in a tab of its own.
        func sessionSheets(
            _ sheet: Binding<SessionSheet?>, model: AppModel?, open: @escaping (Contact.ID) -> Void
        ) -> some View {
            self.sheet(item: sheet) { shown in
                if let model {
                    let close = { sheet.wrappedValue = nil }
                    switch shown {
                    case .duplicate(let row):
                        DuplicateSessionSheet(model: model, row: row, close: close, open: open)
                    case .branch(let row, let context):
                        BranchSheet(model: model, from: row, context: context, close: close, open: open)
                    case .tools(let id):
                        SessionToolsSheet(model: model, id: id, close: close)
                    }
                }
            }
        }
    }

    // MARK: - Duplicate

    /// Says what a copy has before Hermes makes it, and why when it can't.
    private struct DuplicateSessionSheet: View {
        let model: AppModel
        let row: SessionRow
        let close: () -> Void
        let open: (Contact.ID) -> Void
        @State private var isWorking = false
        @State private var problem: String?

        var body: some View {
            SheetForm(
                title: Text("Duplicate Session"), cancel: close,
                action: SheetAction(
                    title: problem == nil ? "Duplicate" : "Try Again", isEnabled: !isWorking, perform: duplicate),
                busy: isWorking ? "Duplicating…" : nil
            ) {
                VStack(alignment: .leading, spacing: 10) {
                    Text(verbatim: row.name)
                        .desktopType(.heading)
                        .naturalTextDirection()
                        .lineLimit(2)
                    let bot = model.sessionContact(for: row.id)?.name ?? row.ref.profile
                    Text(
                        "The copy has all the saved history, including code and tool results. It's a separate session with \(bot)."
                    )
                    .desktopType(.body)
                    Text("Nothing is sent or run. The original and its unsent draft stay as they are.")
                        .desktopType(.detail)
                        .foregroundStyle(Theme.secondaryInk)
                    if let problem { DesktopNotice(text: Text(verbatim: problem)) }
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20)
            }
            .zoomedFrame(width: 440)
        }

        private func duplicate() {
            guard !isWorking else { return }
            isWorking = true
            problem = nil
            Task {
                do {
                    let copy = try await model.duplicateSession(row.id)
                    close()
                    open(copy)
                    AccessibilityNotification.Announcement(String(localized: "Session duplicated")).post()
                } catch {
                    isWorking = false
                    let words = AppModel.describe(error)
                    problem = words
                    AccessibilityNotification.Announcement(words).post()
                }
            }
        }
    }

    // MARK: - Branch from Here

    /// The words a new session would start with, for you to edit; it opens with them in its message
    /// box, not sent.
    private struct BranchSheet: View {
        let model: AppModel
        let from: SessionRow
        let context: BranchContext?
        let close: () -> Void
        let open: (Contact.ID) -> Void
        @State private var text: String
        @State private var isWorking = false
        @State private var problem: String?
        /// One session however often you try.
        @State private var request = UUID().uuidString
        @State private var hasTried = false

        init(
            model: AppModel, from: SessionRow, context: BranchContext?, close: @escaping () -> Void,
            open: @escaping (Contact.ID) -> Void
        ) {
            self.model = model
            self.from = from
            self.context = context
            self.close = close
            self.open = open
            _text = State(initialValue: context?.text ?? "")
        }

        private var isReady: Bool { context?.text.isEmpty == false }

        var body: some View {
            SheetForm(
                title: Text("Branch from Here"), cancel: close,
                action: isReady
                    ? SheetAction(
                        title: "Open New Session",
                        isEnabled: !isWorking && !text.allSatisfy(\.isWhitespace), perform: start) : nil,
                busy: isWorking ? "Opening…" : nil
            ) {
                VStack(alignment: .leading, spacing: 10) {
                    if isReady {
                        let bot = model.sessionContact(for: from.id)?.name ?? from.ref.profile
                        Text(
                            "A new session with \(bot) opens with this in its message box. Edit it, then send it when you're ready."
                        )
                        .desktopType(.body)
                        TextEditor(text: $text)
                            .textInputTint()
                            .scaledFont(size: 14)
                            .scrollContentBackground(.hidden)
                            .zoomedFrame(height: 240)
                            .padding(8)
                            .background(Theme.ink.opacity(0.05), in: RoundedRectangle(cornerRadius: 10))
                            .disabled(isWorking)
                            .accessibilityLabel(Text("What the new session starts with"))
                        note
                        if let problem { DesktopNotice(text: Text(verbatim: problem)) }
                    } else if context != nil {
                        Text("There are no words to carry over up to this message: only code, files or tool results.")
                            .desktopType(.body)
                    } else {
                        Text("This message is no longer in the session. Close this and choose another.")
                            .desktopType(.body)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20)
            }
            .zoomedFrame(width: 540)
        }

        private var note: some View {
            VStack(alignment: .leading, spacing: 4) {
                if context?.endsBefore == true {
                    Text("The message you chose has no words to copy, so this ends just before it.")
                }
                if context?.isCut == true {
                    Text("Only the newest messages up to this point are here, and long ones are shortened.")
                }
                Text(
                    "This is a copy of the words, not the full history: code, files and tool results are left out. Check for anything private. The original stays as it is."
                )
            }
            .desktopType(.detail)
            .foregroundStyle(Theme.secondaryInk)
        }

        private func start() {
            guard !isWorking else { return }
            isWorking = true
            problem = nil
            let words = text.trimmingCharacters(in: .whitespacesAndNewlines) + "\n"
            let isRetry = hasTried
            hasTried = true
            Task {
                do {
                    let made = try await model.openBranch(
                        from: from.id, text: words, request: request, isRetry: isRetry)
                    close()
                    open(made)
                    AccessibilityNotification.Announcement(
                        String(localized: "New session opened. Your message isn't sent yet.")
                    ).post()
                } catch {
                    isWorking = false
                    let words = AppModel.describe(error)
                    problem = words
                    AccessibilityNotification.Announcement(words).post()
                }
            }
        }
    }

    // MARK: - Tools and Profile

    /// What the open session runs with, as the gateway says now.
    private struct SessionToolsSheet: View {
        let model: AppModel
        let id: Contact.ID
        let close: () -> Void

        private enum Loaded {
            case reading
            case read(SessionToolSummary?)
            case failed(String)
        }

        @State private var loaded = Loaded.reading
        @State private var attempt = 0
        @State private var showsLoaded = false

        var body: some View {
            SheetForm(title: Text("Tools and Profile"), action: SheetAction(title: "Done", perform: close)) {
                Form {
                    Section {
                        LabeledContent("Bot", value: model.sessionContact(for: id)?.name ?? "")
                        if let profile = SessionRef(id: id)?.profile { LabeledContent("Profile", value: profile) }
                        if case .read(let info?) = loaded {
                            if let name = info.model { LabeledContent("Model", value: name) }
                            if let approval = info.approval {
                                LabeledContent("Approvals", value: Self.label(approval))
                            }
                        }
                    }
                    switch loaded {
                    case .reading:
                        Section {
                            HStack(spacing: 8) {
                                ProgressView().controlSize(.small)
                                Text("Checking this session's tools…").foregroundStyle(Theme.secondaryInk)
                            }
                        }
                    case .failed(let reason):
                        Section {
                            Text(verbatim: reason)
                            Button("Try Again") { attempt += 1 }
                        }
                    case .read(nil):
                        Section { Text("The demo has no gateway, so there are no tools to list.") }
                    case .read(let info?):
                        tools(info)
                    }
                }
            }
            .sheetFrame(width: 440, height: 480)
            .task(id: attempt) {
                loaded = .reading
                do {
                    let info = try await model.sessionTools(of: id)
                    if !Task.isCancelled { loaded = .read(info) }
                } catch {
                    let reason = String(
                        localized: "Couldn't read this session's tools. \(AppModel.describe(error))")
                    if !Task.isCancelled { loaded = .failed(reason) }
                }
            }
        }

        @ViewBuilder private func tools(_ info: SessionToolSummary) -> some View {
            if !info.toolsets.isEmpty {
                Section {
                    ForEach(info.toolsets, id: \.self) { Text(verbatim: Self.label($0)).help($0) }
                } header: {
                    Text("Toolsets")
                } footer: {
                    Text("Some tools load when needed. A connection may still need a sign-in or your approval.")
                }
            }
            Section {
                DisclosureGroup(isExpanded: $showsLoaded) {
                    if info.loaded.isEmpty {
                        Text("The gateway didn't list them by name.").foregroundStyle(Theme.secondaryInk)
                    }
                    ForEach(info.loaded, id: \.self) { Text(verbatim: $0).monospaced().textSelection(.enabled) }
                } label: {
                    LabeledContent("Tools loaded") { Text(info.count, format: .number) }
                }
            }
            if !info.unavailable.isEmpty {
                Section("Unavailable") {
                    Text(verbatim: info.unavailable.map(Self.label).joined(separator: " · "))
                }
            }
        }

        private static func label(_ name: String) -> String {
            name.replacingOccurrences(of: "_", with: " ").localizedCapitalized
        }
    }
#endif
