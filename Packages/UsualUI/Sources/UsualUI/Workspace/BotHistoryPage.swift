#if os(macOS)
    import HermesKit
    import SwiftUI
    import UniformTypeIdentifiers

    /// The chats each Bot was started over from, to read, search, save or carry on from, and New Chat.
    /// Nothing here changes an earlier one.
    struct BotHistoryPage: View {
        let model: AppModel
        let showMain: () -> Void
        @State private var botID: Contact.ID?
        @State private var chatID: EarlierBotChat.ID?
        @State private var width: CGFloat = 0
        @State private var ask: NewChatAsk?
        @State private var isAsking = false
        @State private var problem: String?
        @Environment(\.windowZoom) private var zoom

        /// What the question was about, so agreeing to it never ends another chat.
        private struct NewChatAsk {
            let bot: Contact
            let chat: String
        }

        private struct Source: Equatable {
            let isOnline: Bool
            let chats: [String?]
        }

        var body: some View {
            let bots = model.contacts.filter { $0.kind == .agent }
            let bot = bots.first { $0.id == botID } ?? bots.first { $0.isMainBot } ?? bots.first
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 12) {
                    Text("Earlier Chats").desktopType(.title).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 12)
                    if let bot {
                        SettingsPicker("Bot", selection: Binding(get: { bot.id }, set: { choose($0) })) {
                            ForEach(bots) { item in Text(verbatim: item.name).tag(item.id) }
                        }
                        .labelsHidden().accessibilityLabel(Text("Bot"))
                        newChatButton(bot)
                    }
                }
                if let problem {
                    DesktopNotice(text: Text(verbatim: problem)) { self.problem = nil }
                }
                if let bot {
                    content(bot, model.earlierChats(of: bot))
                } else {
                    centered(DesktopState(symbol: "clock.arrow.circlepath", title: Text("No Bots yet")))
                }
            }
            .padding(22)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .confirmationDialog(
                "Start a new chat with \(ask?.bot.name ?? "")?", isPresented: $isAsking, titleVisibility: .visible,
                presenting: ask
            ) { ask in
                Button("New Chat") { start(ask) }
                Button("Cancel", role: .cancel) {}
            } message: { ask in
                Text(
                    """
                    \(ask.bot.name) won’t see what was said before. This chat moves to Earlier Chats, and your \
                    draft stays.
                    """)
            }
            .task(id: Source(isOnline: model.isOnline, chats: bots.map(\.chatID))) { await model.recordBotChats() }
        }

        private func choose(_ id: Contact.ID) {
            botID = id
            chatID = nil
            problem = nil
        }

        // MARK: - New Chat

        private func newChatButton(_ bot: Contact) -> some View {
            let isStarting = model.isStartingNewChat(with: bot)
            let reason = model.newChatUnavailable(with: bot)
            return Button {
                guard let chat = model.chatToReplace(with: bot) else { return }
                ask = NewChatAsk(bot: bot, chat: chat)
                isAsking = true
            } label: {
                if isStarting { Text("Starting…") } else { Text("New Chat") }
            }
            .buttonStyle(DesktopPillStyle(tone: .soft))
            .disabled(reason != nil)
            .tip(reason ?? String(localized: "Starts \(bot.name)’s chat over and keeps this one here"))
        }

        private func start(_ ask: NewChatAsk) {
            problem = nil
            Task {
                do {
                    try await model.startNewChat(with: ask.bot, replacing: ask.chat)
                    model.requestedContactID = ask.bot.id
                    showMain()
                } catch {
                    problem = AppModel.describe(error)
                }
            }
        }

        @ViewBuilder private func content(_ bot: Contact, _ chats: [EarlierBotChat]) -> some View {
            if chats.isEmpty {
                centered(
                    DesktopState(
                        symbol: "clock.arrow.circlepath", title: Text("No earlier chats"),
                        detail: Text(
                            "When \(bot.name)’s chat is started over in Hermes or on the web, it’s listed here."
                        )))
            } else if width == 0 {
                // Not measured yet: neither layout, rather than one and then the other.
                Color.clear
            } else if width / Zoom.factor(zoom) >= 760 {
                let chosen = chats.first { $0.id == chatID } ?? chats[0]
                HStack(alignment: .top, spacing: 18) {
                    list(chats, chosen: chosen.id).zoomedFrame(width: 230)
                    DesktopRule(vertical: true)
                    reader(bot, chosen, back: nil)
                }
            } else if let chosen = chats.first(where: { $0.id == chatID }) {
                reader(bot, chosen) { chatID = nil }
            } else {
                list(chats, chosen: nil)
            }
        }

        private func centered(_ state: DesktopState) -> some View {
            state.frame(maxWidth: .infinity, maxHeight: .infinity)
        }

        private func reader(_ bot: Contact, _ chat: EarlierBotChat, back: (() -> Void)?) -> some View {
            BotHistoryView(model: model, bot: bot, chat: chat, back: back, showMain: showMain)
                .id([model.activeGateway?.id ?? "", bot.id, chat.id])
        }

        private func list(_ chats: [EarlierBotChat], chosen: EarlierBotChat.ID?) -> some View {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    ForEach(chats) { chat in
                        let isChosen = chat.id == chosen
                        Button {
                            chatID = chat.id
                        } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(chat.endedAt, format: .dateTime.day().month(.abbreviated).year())
                                    .desktopType(.label)
                                Text(chat.detail).desktopType(.caption)
                            }
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 12).padding(.vertical, 9)
                            .background {
                                if isChosen {
                                    RoundedRectangle(cornerRadius: DesktopTokens.radius).fill(Theme.ink.opacity(0.08))
                                }
                            }
                            .contentShape(RoundedRectangle(cornerRadius: DesktopTokens.radius))
                        }
                        .buttonStyle(.clickable)
                        .hoverHighlight(in: RoundedRectangle(cornerRadius: DesktopTokens.radius))
                        .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopTokens.radius), inside: true)
                        .accessibilityLabel(Text(verbatim: chat.title))
                        .accessibilityAddTraits(isChosen ? .isSelected : [])
                    }
                }
            }
            .thinScroller()
        }
    }

    extension EarlierBotChat {
        fileprivate var title: String {
            String(localized: "Chat until \(endedAt.formatted(date: .abbreviated, time: .shortened))")
        }

        /// Under its date: the day it began, or the time it ended.
        fileprivate var detail: String {
            guard let startedAt else { return endedAt.formatted(date: .omitted, time: .shortened) }
            return String(localized: "Started \(startedAt.formatted(date: .abbreviated, time: .omitted))")
        }
    }

    // MARK: - One chat

    private struct BotHistoryView: View {
        let model: AppModel
        let bot: Contact
        let chat: EarlierBotChat
        let back: (() -> Void)?
        let showMain: () -> Void

        @State private var transcript: BotHistoryTranscript?
        @State private var problem: String?
        @State private var isReading = false
        @State private var query = ""
        @State private var matches: [Int] = []
        @State private var current: Int?
        @State private var file: Data?
        @State private var isSaving = false

        private struct Find: Equatable {
            let query: String
            let count: Int
        }

        var body: some View {
            ScrollViewReader { scroll in
                VStack(alignment: .leading, spacing: 12) {
                    header
                    if transcript?.messages.isEmpty == false { findBar(scroll) }
                    if let problem {
                        DesktopNotice(text: Text(verbatim: problem)) { self.problem = nil }
                    }
                    messages(scroll)
                }
                .task(id: Find(query: query, count: transcript?.messages.count ?? 0)) { await find(scroll) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .task(id: model.isOnline) { if transcript == nil { await read() } }
            .fileExporter(
                isPresented: $isSaving, item: file, contentTypes: [UTType(filenameExtension: "md") ?? .plainText],
                defaultFilename: ChatExport(format: .markdown, content: "")
                    .fileName(botName: bot.name, on: chat.endedAt)
            ) { result in
                file = nil
                if case .failure(let error) = result { problem = AppModel.describe(error) }
            }
        }

        private var header: some View {
            HStack(spacing: 8) {
                if let back {
                    Button("Back", systemImage: "chevron.backward", action: back)
                        .buttonStyle(DesktopIconButtonStyle(side: 30))
                        .tip("Back", hint: false)
                }
                Text(verbatim: chat.title).desktopType(.heading).lineLimit(1)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                Button("Save as Markdown", systemImage: "square.and.arrow.down") { save() }
                    .buttonStyle(DesktopIconButtonStyle(side: 30))
                    .tip("Save as Markdown, without the keys and passwords it finds")
                    .disabled(isReading || transcript?.messages.isEmpty != false)
                Button("Continue in Chat", action: carryOn)
                    .buttonStyle(DesktopPillStyle(tone: .soft))
                    .tip("Adds the end of this chat to \(bot.name)’s message box. Nothing is sent.")
                    .disabled(transcript?.messages.isEmpty != false)
            }
        }

        // MARK: - Find

        private func findBar(_ scroll: ScrollViewProxy) -> some View {
            HStack(spacing: 6) {
                TextField("Find in this chat", text: $query)
                    .textInputTint().formField()
                    .onSubmit { step(1, scroll) }
                if query.trimmingCharacters(in: .whitespaces).count >= 2 {
                    Text(verbatim: matches.isEmpty ? String(localized: "No matches") : place)
                        .desktopType(.caption).monospacedDigit().lineLimit(1).fixedSize()
                        .padding(.horizontal, 4)
                    Button("Previous Match", systemImage: "chevron.up") { step(-1, scroll) }
                        .tip("Previous Match", hint: false)
                        .buttonStyle(DesktopIconButtonStyle(side: 30)).disabled(matches.isEmpty)
                    Button("Next Match", systemImage: "chevron.down") { step(1, scroll) }
                        .tip("Next Match", hint: false)
                        .buttonStyle(DesktopIconButtonStyle(side: 30)).disabled(matches.isEmpty)
                }
            }
        }

        private var place: String {
            let index = current.flatMap { matches.firstIndex(of: $0) } ?? 0
            return String(localized: "\(index + 1) of \(matches.count)")
        }

        private func find(_ scroll: ScrollViewProxy) async {
            guard (try? await Task.sleep(for: .milliseconds(150))) != nil else { return }
            let found = await transcript?.matches(query) ?? []
            guard !Task.isCancelled else { return }
            matches = found
            // Older messages coming in keep the match you're at.
            if let current, found.contains(current) { return }
            current = found.last
            if let current { scroll.scrollTo(current, anchor: .center) }
        }

        private func step(_ delta: Int, _ scroll: ScrollViewProxy) {
            guard !matches.isEmpty else { return }
            let index = current.flatMap { matches.firstIndex(of: $0) } ?? 0
            let next = matches[(index + delta + matches.count) % matches.count]
            current = next
            scroll.scrollTo(next, anchor: .center)
        }

        // MARK: - The messages

        @ViewBuilder private func messages(_ scroll: ScrollViewProxy) -> some View {
            if let transcript {
                if transcript.messages.isEmpty, !transcript.canReadOlder {
                    DesktopState(symbol: "text.bubble", title: Text("No messages in this chat"))
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 18) {
                            if transcript.canReadOlder {
                                Button {
                                    readOlder(scroll)
                                } label: {
                                    if isReading { Text("Loading…") } else { Text("Load Older Messages") }
                                }
                                    .buttonStyle(DesktopPillStyle(tone: .soft))
                                    .disabled(isReading)
                                    .frame(maxWidth: .infinity)
                            } else if transcript.isCut {
                                Text("Older messages can’t be read from this gateway.").desktopType(.caption)
                                    .frame(maxWidth: .infinity)
                            }
                            ForEach(transcript.messages) { message in
                                BotHistoryRow(message: message, bot: bot, isCurrent: message.id == current)
                                    .id(message.id)
                            }
                        }
                        .zoomedFrame(maxWidth: 720)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                    }
                    .defaultScrollAnchor(.bottom, for: .initialOffset)
                    .thinScroller()
                }
            } else if isReading {
                DesktopSkeleton(rows: 4).padding(8)
            } else {
                DesktopState(
                    symbol: model.isOnline ? "exclamationmark.bubble" : "icloud.slash",
                    title: Text("This chat can’t be shown"),
                    detail: model.isOnline ? nil : Text("Connect to your gateway to read it."),
                    retry: model.isOnline ? { Task { await read() } } : nil
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }

        // MARK: - Doing things

        /// One read at a time. `false` when it failed, with why shown.
        @discardableResult
        private func reading(
            _ work: @MainActor (BotHistoryReader) async throws -> BotHistoryTranscript
        ) async -> Bool {
            guard !isReading, let reader = model.historyReader(for: bot) else { return false }
            isReading = true
            defer { isReading = false }
            do {
                let read = try await work(reader)
                guard !Task.isCancelled else { return false }
                transcript = read
                problem = nil
                return true
            } catch {
                if !Task.isCancelled { problem = AppModel.describe(error) }
                return false
            }
        }

        private func read() async {
            await reading { try await $0.read(chat) }
        }

        private func readOlder(_ scroll: ScrollViewProxy) {
            guard let transcript else { return }
            let first = transcript.messages.first?.id
            Task {
                // The message you were at stays where it was.
                if await reading({ try await $0.read(chat, before: transcript) }), let first {
                    scroll.scrollTo(first, anchor: .top)
                }
            }
        }

        /// Reads the rest of the chat first, so the file has it all.
        private func save() {
            guard let transcript else { return }
            Task {
                if transcript.canReadOlder {
                    guard await reading({ try await $0.readAll(of: chat, from: transcript) }) else { return }
                }
                file = self.transcript.map { Data($0.markdown(botName: bot.name, title: chat.title).utf8) }
                isSaving = file != nil
            }
        }

        private func carryOn() {
            guard let transcript, model.continueEarlierChat(transcript, with: bot) else {
                problem = String(localized: "There are no words in this chat to continue from.")
                return
            }
            showMain()
        }
    }

    private struct BotHistoryRow: View {
        let message: BotHistoryMessage
        let bot: Contact
        /// The match Find is at.
        let isCurrent: Bool
        @State private var isHovered = false
        @State private var isCopied = false

        var body: some View {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Text(verbatim: name).desktopType(.label).lineLimit(1)
                    if let date = message.date {
                        Text(date, format: .dateTime.day().month().hour().minute()).desktopType(.caption).lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    Button("Copy", systemImage: isCopied ? "checkmark" : "square.on.square", action: copy)
                    .buttonStyle(DesktopIconButtonStyle(side: 26))
                    .tip("Copy", hint: false)
                    .opacity(isHovered || isCopied ? 1 : 0)
                    .disabled(message.text.isEmpty)
                }
                if !message.text.isEmpty { BotHistoryWords(text: message.text) }
                ForEach(Array(message.files.enumerated()), id: \.offset) { _, file in
                    Label { Text(verbatim: file).lineLimit(1).truncationMode(.middle) } icon: {
                        Image(systemName: "doc")
                    }
                    .desktopType(.detail)
                }
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                let shape = RoundedRectangle(cornerRadius: DesktopTokens.radius)
                if message.author == .you { shape.fill(Theme.ink.opacity(0.05)) }
                if isCurrent { shape.strokeBorder(Theme.ink.opacity(0.45), lineWidth: 1.5) }
            }
            .onHover {
                isHovered = $0
                if !$0 { isCopied = false }
            }
            .accessibilityElement(children: .contain)
            // The button is there only under the pointer.
            .accessibilityAction(named: Text("Copy"), copy)
        }

        private func copy() {
            guard !message.text.isEmpty else { return }
            Clipboard.copy(message.text)
            isCopied = true
        }

        private var name: String {
            switch message.author {
            case .you: String(localized: "You")
            case .bot: bot.name
            case .other(let name): name
            }
        }
    }

    /// Apart from the row, so pointing at one doesn't read its Markdown again.
    private struct BotHistoryWords: View {
        let text: String

        var body: some View {
            MarkdownView(text).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
#endif
