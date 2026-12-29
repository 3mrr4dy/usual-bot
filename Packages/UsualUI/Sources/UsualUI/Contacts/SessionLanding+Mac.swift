#if os(macOS)
    import HermesKit
    import SwiftUI
    import UniformTypeIdentifiers

    /// New Session, as on the web: a question, the chat's own message box with which Bot it goes to, and
    /// the last few sessions to go back to. Nothing is on the gateway until the first message goes;
    /// one that couldn't start a session stays in the box, with why under it.
    struct SessionLanding: View {
        let model: AppModel
        let contact: Contact
        let thread: ChatThread
        let select: (Contact.ID) -> Void

        @State private var attachmentNotice: AttachmentNotice?
        @State private var isDropTarget = false
        /// Nothing sent here can be edited: New Session holds no messages.
        @State private var editing: TranscriptItem.ID?
        /// This page is showing, for a drop's read that ends after you've left it.
        @State private var openChat = Unobserved<Contact.ID?>(nil)
        @Environment(\.drafts) private var drafts

        private var isStarting: Bool { thread.phase != .ready }

        /// The files for the Bot chosen now. Tied to that Bot and gateway, so a file still being read
        /// when you change either never lands with another.
        private var files: Binding<[Attachment]> {
            let model = model
            let profile = model.newSessionProfile
            let gateway = model.activeGateway?.id
            return Binding(
                get: { model.newSessionFiles(for: profile) },
                set: { if model.activeGateway?.id == gateway { model.setNewSessionFiles($0, for: profile) } })
        }

        /// Changes whenever the words in the box may be another Bot's.
        private var draftOwner: [String] {
            [model.activeGateway?.id ?? "", model.newSessionProfile, "\(isStarting) \(model.contacts.isEmpty)"]
        }

        var body: some View {
            GeometryReader { pane in
                ScrollView {
                    VStack(spacing: 0) {
                        Text("What are you working on?")
                            .scaledFont(size: 24, weight: .semibold)
                            .foregroundStyle(Theme.ink)
                            .multilineTextAlignment(.center)
                            .accessibilityAddTraits(.isHeader)
                            .padding(.bottom, 24)
                        composer
                        // Its room is always there, so nothing below moves as it comes and goes.
                        status
                            .zoomedFrame(minHeight: 28)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 12)
                            .padding(.top, 8)
                        recents
                    }
                    .zoomedFrame(maxWidth: 600)
                    .zoomedPadding(.horizontal, ThreadPane.composerMargin)
                    // Held from the top, so the box stays put as a draft grows.
                    .padding(.top, min(max(pane.size.height * 0.22, 72), 208))
                    .padding(.bottom, 40)
                    .frame(maxWidth: .infinity)
                }
                .scrollBounceBehavior(.basedOnSize)
            }
            .paneChrome()
            .onDrop(of: DroppedItems.types, isTargeted: $isDropTarget, perform: drop)
            .overlay {
                if isDropTarget, !isStarting {
                    RoundedRectangle(cornerRadius: 18)
                        .strokeBorder(Theme.ink.opacity(0.35), style: StrokeStyle(lineWidth: 2, dash: [6, 5]))
                        .padding(10)
                        .allowsHitTesting(false)
                }
            }
            // Also when the Bot changes by itself, as when it's removed: its words wait for it.
            .onChange(of: draftOwner, initial: true) {
                model.settleNewSessionDraft()
            }
            .onChange(of: files.wrappedValue.isEmpty) { _, empty in
                if !empty { model.sessions.keepNewSessionOpen() }
            }
            .onAppear { openChat.value = contact.id }
            .onDisappear { openChat.value = nil }
        }

        /// Not turned off while a session starts, which would drop the keyboard: it can't send
        /// meanwhile, and what you add goes along to the session (`AppModel.startSession`).
        private var composer: some View {
            Composer(
                thread: thread, chatID: contact.id, agentName: contact.name,
                attachments: files, attachmentNotice: $attachmentNotice, quotes: quotes, editing: $editing,
                sessionBot: SessionBotButton(model: model, isStarting: isStarting)
            )
            .environment(\.chatContact, contact)
            .tooltipClearance()
        }

        private var quotes: Binding<[QuotedMessage]> {
            Binding(
                get: { drafts?[quotes: contact.id].map(QuotedMessage.init) ?? [] },
                set: { drafts?[quotes: contact.id] = $0.map(\.saved) })
        }

        /// That the session is starting, or why the last try didn't.
        @ViewBuilder private var status: some View {
            if isStarting {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Starting the session…")
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                }
            } else if let problem {
                Text(verbatim: problem)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.needsYouInk)
                    .fixedSize(horizontal: false, vertical: true)
                    .onAppear { AccessibilityNotification.Announcement(problem).post() }
            } else {
                Color.clear.frame(height: 0)
            }
        }

        /// Why the last try didn't start a session.
        private var problem: String? {
            guard !isStarting, case .notice(let words)? = thread.state.items.last?.content else { return nil }
            return words
        }

        // MARK: - The last few

        @ViewBuilder private var recents: some View {
            let rows = model.sessionRows.filter { !$0.isArchived }.prefix(3)
            if !rows.isEmpty {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Pick up where you left off")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .padding(.horizontal, 12)
                        .padding(.bottom, 5)
                        .accessibilityAddTraits(.isHeader)
                    ForEach(rows) { recent($0) }
                }
                .padding(.top, 12)
            }
        }

        private func recent(_ row: SessionRow) -> some View {
            Button {
                select(row.id)
            } label: {
                HStack(spacing: 16) {
                    OneLine(row.name).scaledFont(size: 14).foregroundStyle(Theme.ink)
                    HStack(spacing: 6) {
                        if row.isRunning {
                            Circle().fill(Theme.online).zoomedFrame(width: 7, height: 7)
                            Text("Working")
                        } else {
                            Text(verbatim: Self.lastUsed(row.lastActive))
                        }
                    }
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize()
                }
                .padding(.horizontal, 12)
                .zoomedFrame(minHeight: 36)
                .hoverHighlight(in: RoundedRectangle(cornerRadius: 10))
                .contentShape(RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.clickable)
        }

        /// The time for today, otherwise the day.
        private static func lastUsed(_ date: Date?) -> String {
            guard let date else { return "" }
            return Calendar.current.isDateInToday(date)
                ? date.formatted(date: .omitted, time: .shortened)
                : date.formatted(.dateTime.month(.abbreviated).day())
        }

        // MARK: - Files

        /// As `ThreadPane` takes them: at once, since a screenshot's floating thumbnail takes its
        /// file away, and kept as copies when you've left before they're read.
        private func drop(_ providers: [NSItemProvider]) -> Bool {
            guard !isStarting else { return false }
            model.sessions.keepNewSessionOpen()
            let dropped = DroppedItems.capture(providers)
            let chat = contact.id
            let openChat = openChat
            let files = files
            Task {
                var intake = await DroppedItems.deliver(
                    await dropped.load(), droppedOn: chat, open: openChat.value, keepIn: dropped.folder)
                if !intake.attachments.isEmpty, openChat.value != chat {
                    intake = await DroppedItems.deliver(intake, droppedOn: chat, open: nil, keepIn: dropped.folder)
                }
                guard openChat.value == chat else {
                    if let notice = intake.notice { DropNotices.shared.waiting = notice }
                    return
                }
                files.wrappedValue.append(contentsOf: intake.attachments)
                attachmentNotice = intake.notice
                if let notice = intake.notice { AccessibilityNotification.Announcement(notice.text).post() }
            }
            return true
        }
    }

    /// Which Bot a new session is with, as quiet text in its message box, like a chat's model
    /// (`ComposerModelButton`). Nothing with only one to choose.
    struct SessionBotButton: View {
        let model: AppModel
        let isStarting: Bool
        /// Why another Bot can't be chosen for a moment.
        private(set) var hold: String?
        @State private var isHovered = false
        @Environment(\.composerButtonSize) private var height
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize

        var body: some View {
            let bots = model.contacts.filter { $0.kind == .agent }.sorted(by: Contact.rosterOrder)
            let chosen = model.newSessionProfile
            let name = bots.first { Self.profile($0) == chosen }?.name ?? chosen
            if bots.count > 1 {
                DesktopMenuButton(entries: { entries(bots, chosen: chosen) }) { isOpen in
                    let lit = (isHovered || isOpen) && !isStarting
                    HStack(spacing: 4) {
                        UpToWidth(maximum: Theme.zoomed(180, for: dynamicTypeSize)) {
                            Text(verbatim: name).lineLimit(1).truncationMode(.tail)
                        }
                        Image(systemName: "chevron.down").scaledFont(size: 8, weight: .semibold)
                    }
                    .padding(.horizontal, 9)
                    .scaledFont(size: 12, weight: .medium)
                    .foregroundStyle(lit ? Theme.ink : Theme.secondaryInk)
                    .frame(height: height)
                    .background(Theme.ink.opacity(lit ? 0.07 : 0), in: Capsule())
                    .contentShape(Capsule())
                }
                .desktopFocusRing(in: Capsule())
                .disabled(isStarting)
                .onHover { isHovered = $0 }
                .tip("Which Bot this session is with")
                .accessibilityLabel(Text("Bot: \(name)"))
            }
        }

        init(model: AppModel, isStarting: Bool) {
            self.model = model
            self.isStarting = isStarting
        }

        /// Held while the box is busy with something that changing the Bot would cut short.
        func held(isSending: Bool, isPreparing: Bool) -> Self {
            var button = self
            if isSending {
                button.hold = String(localized: "Your message is being sent to this Bot")
            } else if isPreparing {
                button.hold = String(localized: "You can change the Bot once the video is ready")
            }
            return button
        }

        private func entries(_ bots: [Contact], chosen: String) -> [DesktopMenuEntry] {
            (hold.map { [.note($0)] } ?? []) + bots.map { bot in
                let isChosen = Self.profile(bot) == chosen
                // Each Bot keeps its own unsent words and files.
                let waits = !isChosen && model.hasNewSessionDraft(with: bot)
                return .action(
                    bot.name, detail: waits ? String(localized: "Draft") : nil, isChecked: isChosen,
                    isDisabled: hold != nil && !isChosen
                ) {
                    if !isChosen { model.chooseSessionBot(bot) }
                }
            }
        }

        private static func profile(_ bot: Contact) -> String { bot.details?.profile ?? bot.id }
    }
#endif
