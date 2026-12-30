#if os(iOS)
    import HermesKit
    import SwiftUI

    /// New Session on iPhone: the tool profile in the navigation bar, one quiet
    /// line in the empty space, and at the bottom the message box, as in any chat, under the model the
    /// session will run on. Nothing is made on the gateway until the first message goes
    /// (`AppModel.startSession`); then `open` is told the new session.
    struct PhoneSessionLanding: View {
        let model: AppModel
        /// The draft session's contact (`SessionRef.newID`), as `AppModel.sessionContact` gives it.
        let contact: Contact
        let thread: ChatThread
        let open: (Contact.ID) -> Void

        @State private var attachmentNotice: AttachmentNotice?
        @State private var editing: TranscriptItem.ID?
        /// A message sent from this page is starting a session: one made while something covered the
        /// page opens when it's back.
        @State private var awaitsSession = false
        @State private var isShown = false
        /// The question has come in.
        @State private var hasArrived = false
        @State private var showsModels = false
        @Environment(\.drafts) private var drafts
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        init(
            model: AppModel, contact: Contact, thread: ChatThread, open: @escaping (Contact.ID) -> Void
        ) {
            self.model = model
            self.contact = contact
            self.thread = thread
            self.open = open
        }

        private var isStarting: Bool { thread.phase != .ready }
        private var settings: StartSettings { model.startSettings(for: model.newSessionProfile) }

        var body: some View {
            page
                .sheet(isPresented: $showsModels) {
                    PhoneStartModelSheet(settings: settings, botName: contact.name)
                }
                // Asked once the session is made, before its first message goes.
                .alert(
                    "Switch to \(ModelControls.short(settings.confirming?.model ?? ""))?",
                    // The buttons answer: the system can put the alert away before it tells them.
                    isPresented: Binding(get: { settings.confirming != nil }, set: { _ in }),
                    presenting: settings.confirming
                ) { [settings] _ in
                    Button("Switch") { settings.answerConfirmation(true) }
                    Button("Don't Switch", role: .cancel) { settings.answerConfirmation(false) }
                } message: { asked in
                    Text(verbatim: asked.message)
                }
                // The Bot's models, read before there's a session, and again when the link is back.
                .task(id: catalogOwner) { await settings.load() }
                #if DEBUG && targetEnvironment(simulator)
                    .task {
                        if ProcessInfo.processInfo.environment["USUALBOT_DEMO"] == "Model" {
                            try? await Task.sleep(for: .milliseconds(500))
                            if !Task.isCancelled { showsModels = true }
                        }
                    }
                #endif
                .onChange(of: isStarting) { _, starting in
                    if starting { showsModels = false }
                }
                .onAppear { model.sessions.asksAboutModels = true }
                .onDisappear {
                    model.sessions.asksAboutModels = false
                    // Nobody is here to say yes: the message waits in the session it was for.
                    settings.answerConfirmation(false)
                }
        }

        private var catalogOwner: [String] {
            [
                model.activeGateway.map { "\($0.id)" } ?? "", model.newSessionProfile,
                "\(model.link.isOnline)",
            ]
        }

        private var page: some View {
            scene
                .chatBars(chat: contact.id) {
                    PhoneSessionBotMenu(model: model, contact: contact, isStarting: isStarting)
                } bottom: {
                    VStack(spacing: 0) {
                        status
                        PhoneStartModelButton(settings: settings, saved: contact.details?.model) {
                            showsModels = true
                        }
                        .disabled(isStarting)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.bottom, 8)
                        composer
                    }
                    .inConversationColumn(margin: ThreadPane.composerMargin)
                    .animation(.smooth(duration: 0.2), value: isStarting)
                }
                .paneChrome()
                // Also when the Bot changes by itself, as when it's removed: its words wait for it.
                .onChange(of: draftOwner, initial: true) { model.settleNewSessionDraft() }
                .onChange(of: files.wrappedValue.isEmpty) { _, isEmpty in
                    if !isEmpty { model.sessions.keepNewSessionOpen() }
                }
                .onChange(of: isStarting) { _, starting in
                    if starting {
                        awaitsSession = true
                    } else if model.sessions.selectedID == SessionRef.newID {
                        // It couldn't be made. The message is back in the box.
                        awaitsSession = false
                    }
                }
                // The model chooses the session it made, if New Session is still the one chosen.
                .onChange(of: model.sessions.selectedID) { openMadeSession() }
                .onChange(of: problem) { _, problem in
                    if let problem { AccessibilityNotification.Announcement(problem).post() }
                }
                .onAppear {
                    isShown = true
                    // Back from something that covered the page while the session was made.
                    if awaitsSession, !isStarting, openMadeSession() { return }
                    awaitsSession = isStarting
                    if model.sessions.selectedID != SessionRef.newID {
                        model.sessions.selectedID = SessionRef.newID
                    } else {
                        // The session open last time mustn't take this page's place.
                        model.sessions.keepNewSessionOpen()
                    }
                }
                .onDisappear { isShown = false }
        }

        /// Opens the session the first message made, and only from this page: nothing else chooses one
        /// while it shows.
        @discardableResult private func openMadeSession() -> Bool {
            let id = model.sessions.selectedID
            guard isShown, SessionRef(id: id) != nil else { return false }
            awaitsSession = false
            open(id)
            return true
        }

        // MARK: - The empty space

        private var scene: some View {
            GeometryReader { space in
                ScrollView {
                    greeting
                        .padding(.horizontal, 32)
                        .padding(.vertical, 24)
                        // The middle of what the bars and the keyboard leave.
                        .frame(maxWidth: .infinity, minHeight: space.size.height)
                }
                .scrollBounceBehavior(.always)
                .scrollDismissesKeyboard(.interactively)
                .softScrollEdges()
            }
        }

        /// Keep sessions neutral. The profile in the bar supplies the tools.
        private var greeting: some View {
            VStack(spacing: 14) {
                Image(systemName: "square.and.pencil")
                    .font(.system(size: 28, weight: .regular))
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                Text("What are you working on?")
                    .scaledFont(size: 22, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            // It steps back while its session is made.
            .opacity(hasArrived ? (isStarting ? 0.45 : 1) : 0)
            .scaleEffect(hasArrived || reduceMotion ? 1 : 0.96)
            .offset(y: hasArrived || reduceMotion ? 0 : 8)
            .animation(.smooth(duration: 0.25), value: isStarting)
            .onAppear {
                withAnimation(.smooth(duration: 0.45)) { hasArrived = true }
            }
        }

        // MARK: - The message box

        /// Not turned off while a session starts, which would drop the keyboard: it can't send
        /// meanwhile, and what you add goes along to the session (`AppModel.startSession`).
        private var composer: some View {
            Composer(
                thread: thread, chatID: contact.id, agentName: contact.name,
                attachments: files, attachmentNotice: $attachmentNotice, quotes: quotes, editing: $editing
            )
            .environment(\.chatContact, contact)
            // Another box with each Bot: its words swap, and mustn't read as a paste.
            .id(model.newSessionProfile)
        }

        /// The chosen Bot's files. One still being read when you change the Bot joins its own.
        private var files: Binding<[Attachment]> {
            let model = model
            let profile = model.newSessionProfile
            let gateway = model.activeGateway?.id
            return Binding(
                get: { model.newSessionFiles(for: profile) },
                set: { files in
                    // Another gateway's Bot can have the same name.
                    guard model.activeGateway?.id == gateway else { return }
                    model.setNewSessionFiles(files, for: profile)
                })
        }

        private var quotes: Binding<[QuotedMessage]> {
            Binding(
                get: { drafts?[quotes: contact.id].map(QuotedMessage.init) ?? [] },
                set: { drafts?[quotes: contact.id] = $0.map(\.saved) })
        }

        /// Whose words are in the box: they're put away when this changes.
        private var draftOwner: [String] {
            [
                model.activeGateway.map { "\($0.id)" } ?? "", model.newSessionProfile,
                "\(isStarting) \(model.contacts.isEmpty)",
            ]
        }

        /// That the session is starting, or why the last try didn't.
        @ViewBuilder private var status: some View {
            if isStarting {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Starting the session…")
                        .scaledFont(size: 14)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .padding(.bottom, 10)
                .accessibilityElement(children: .combine)
                .transition(.opacity)
            } else if let problem {
                Text(verbatim: problem)
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.needsYouInk)
                    .naturalTextDirection()
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.bottom, 10)
                    .transition(.opacity)
            }
        }

        /// Why the last try didn't start a session.
        private var problem: String? {
            guard !isStarting, case .notice(let words)? = thread.state.items.last?.content else { return nil }
            return words
        }
    }

    /// Which Bot a new session is with, where a chat has its name. With one Bot it's only the name.
    private struct PhoneSessionBotMenu: View {
        let model: AppModel
        let contact: Contact
        let isStarting: Bool
        @Environment(\.namePillRoom) private var room

        private var bots: [Contact] {
            model.contacts.filter { $0.kind == .agent }.sorted(by: Contact.rosterOrder)
        }

        var body: some View {
            let bots = bots
            Group {
                if bots.count > 1 {
                    Menu {
                        Picker("Tool profile", selection: choice(among: bots)) {
                            ForEach(bots) { bot in
                                row(bot).tag(Self.profile(bot))
                            }
                        }
                        .pickerStyle(.inline)
                    } label: {
                        pill(choosable: true)
                    }
                    .buttonStyle(.plain)
                    .disabled(isStarting)
                    .accessibilityLabel(Text("Tool profile: \(contact.name)"))
                    .accessibilityHint(Text("Choose the tools and permissions for this session"))
                } else {
                    pill(choosable: false)
                        .accessibilityElement(children: .combine)
                }
            }
            // As the chats' own names, which share the bar with fixed buttons (`NamePill`).
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
        }

        /// Each Bot keeps its own unsent words and files.
        @ViewBuilder private func row(_ bot: Contact) -> some View {
            Text(verbatim: bot.name)
            if Self.profile(bot) != model.newSessionProfile, model.hasNewSessionDraft(with: bot) {
                Text("Draft")
            } else if let name = Self.modelName(bot) {
                Text(verbatim: name)
            }
        }

        private func choice(among bots: [Contact]) -> Binding<String> {
            Binding(
                get: { model.newSessionProfile },
                set: { profile in
                    guard profile != model.newSessionProfile,
                        let bot = bots.first(where: { Self.profile($0) == profile })
                    else { return }
                    model.chooseSessionBot(bot)
                })
        }

        private func pill(choosable: Bool) -> some View {
            UpToWidth(maximum: room ?? .infinity) {
                HStack(spacing: 6) {
                    Text(verbatim: contact.name)
                        .scaledFont(size: 16, weight: .semibold)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                    if choosable {
                        Image(systemName: "chevron.down")
                            .scaledFont(size: 11, weight: .semibold)
                            .foregroundStyle(Theme.secondaryInk)
                            .accessibilityHidden(true)
                    }
                }
                .padding(.horizontal, 16)
                .zoomedFrame(height: 44)
            }
            .contentShape(Capsule())
            // Behind the label, as in `NamePill`: glass recolours what it holds.
            .background {
                Color.clear.glassEffect(choosable ? .regular.interactive() : .regular, in: Capsule())
            }
        }

        private static func profile(_ bot: Contact) -> String { bot.details?.profile ?? bot.id }

        private static func modelName(_ bot: Contact) -> String? {
            guard let name = bot.details?.model, !name.isEmpty else { return nil }
            return ModelControls.short(name)
        }
    }
#endif
