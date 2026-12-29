import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// The chat column for one contact: the conversation runs the pane's full height, under the
/// name at the top and the message box at the bottom.
struct ThreadPane: View {
    let contact: Contact
    let members: [Contact]
    /// A session's title, over its Bot's name in the header; `nil` for a Bot Chat.
    var sessionTitle: String? = nil
    /// `nil` for contacts without a chat yet (rooms arrive in a later milestone).
    let thread: ChatThread?
    var open: () -> Void = {}
    /// Shows or hides the agent's profile; `nil` when the contact has none.
    var toggleProfile: (() -> Void)? = nil
    /// A message search chose in this chat, to scroll to.
    var jump: MessageJump? = nil
    var jumped: () -> Void = {}
    /// Another chat you were in, to keep built out of sight; `nil` once it's gone.
    var kept: (Contact.ID) -> KeptChat? = { _ in nil }

    /// The message box's and the conversation's distances from the window's sides, in chats and
    /// rooms. On iPhone the box reaches a little wider than the messages, so the text has room.
    #if os(iOS)
        static let composerMargin: CGFloat = 12
        static let contentMargin: CGFloat = 16
    #else
        static let composerMargin: CGFloat = 20
        static let contentMargin: CGFloat = 20
        /// The side panels' round buttons and the sidebar's footer items are all this tall, so the
        /// window's controls read as one set. The message box is roomier
        /// (`MessageBox`).
        static let barItemHeight: CGFloat = 36
        /// How far those controls keep from the window's top and bottom edges: the name's below
        /// the top, on the line of the window buttons; the sidebar footer above the bottom.
        static let barEdgeMargin: CGFloat = 9
        /// The Mac chat header, as tall as the web's.
        static let headerHeight = DesktopTokens.headerHeight
        /// The name's room from the left in a chat's own window, past the window's buttons.
        static let ownWindowLeading: CGFloat = 84
        /// The message box's distance from the window's bottom edge: more than the footer's, as in
        /// Grok's app, so the box doesn't sit on the edge (December 2026, the developer's call).
        static let composerBottomMargin: CGFloat = 16
        /// Above the message box with no bar over it. With the conversation's own room under its
        /// last message (`ComposerFloor.clearance` and the messages' 16 pt), the last message ends
        /// 52 pt above the box. Bars keep 8 pt, so the last message stays about 30 pt above them.
        static let composerTopRoom: CGFloat = 28
        static let composerTopRoomUnderBars: CGFloat = 8
    #endif

    /// Files waiting to go with the next message.
    @State private var attachments: [Attachment] = []
    /// What a drop left out, under the message box.
    @State private var attachmentNotice: AttachmentNotice?
    /// The message of yours you're rewriting.
    @State private var editing: TranscriptItem.ID?
    /// An edit or Try Again that removes enough to ask first.
    @State private var rewindRequest: RewindRequest?
    /// A reply asked for: the box takes the keyboard and shows which chip it went to.
    @State private var quoteAsk = QuoteAsk()
    /// The running call. The tray only draws it: locking can hide the tray, and the call goes on.
    /// The chat or the Bot going away ends it here, so the microphone does not depend on the view.
    @State private var callSession: CallSession?
    #if DEBUG
        /// A call held in one state (`CallShow`), in place of the next real one.
        @State private var shownCall: CallShow?
    #endif
    @State private var isDropTarget = false
    #if os(macOS)
        private static let dropTypes = DroppedItems.types
    #else
        private static let dropTypes: [UTType] = [.fileURL, .image]
    #endif
    @State private var showsComputer = false
    @State private var showsBrowser = false
    /// Unobserved: the body keeps what `showing` says, which already counts the chat shown.
    @State private var recent = Unobserved(RecentChats())
    /// The chat on screen now, for a drop's read that ends after you've moved on.
    @State private var openChat = Unobserved<Contact.ID?>(nil)
    /// Which of the kept chats is on screen.
    @State private var sights = KeptSights()
    #if os(macOS)
        /// The kept chats' zooms (`KeptZooms`).
        @State private var keptZooms = KeptZooms()
    #endif
    /// Mac: the room each kept chat leaves for its message box.
    @State private var composerRooms = ComposerRooms()
    /// The call, Find and the sheets, where no side panel shares its own (`ChatControls`).
    @State private var ownControls = ChatControls()
    @Environment(\.chatControls) private var sharedControls
    #if os(macOS)
        /// The terminal drawer (⌘J): open for every Bot's chat until you hide it.
        @AppStorage("showsTerminal") private var showsTerminal = false
        /// The terminal is the Advanced view's.
        @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    #endif
    @Environment(\.screens) private var screens
    @Environment(\.drafts) private var drafts
    @Environment(\.readMarking) private var readMarking
    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.linkStatus) private var linkStatus
    @Environment(\.allowRules) private var allowRules
    /// Siri's voice chat waits behind the lock's cover until you unlock.
    @Environment(\.appIsLocked) private var appIsLocked
    @Environment(\.chatLinking) private var linking
    #if os(macOS)
        @Environment(\.openWindow) private var openWindow
    #endif

    private var controls: ChatControls { sharedControls ?? ownControls }
    #if os(macOS)
        private let chatMenu = ChatMenuEntries()
    #endif
    private var finder: ChatFinder { controls.finder }
    private var calling: Bool {
        get { controls.calling }
        nonmutating set { controls.calling = newValue }
    }

    var body: some View {
        // Nothing in the environment here that changes from chat to chat: it would reach every
        // kept conversation and each of its messages on every switch. A conversation gets what
        // is its own chat's from `KeptTranscript`, and the message box below gets its contact.
        content
            .environment(\.chatControls, controls)
            #if os(iOS)
                // Flicked left, the conversation opens the profile (`ConversationScroll`).
                .environment(\.showConversationDetails, toggleProfile)
            #endif
            .rewindConfirmation($rewindRequest, agentName: contact.name) { request in
                guard let thread else { return }
                switch request.kind {
                case .edit(let item, let text):
                    editing = nil
                    Task { await thread.edit(item, to: text) }
                case .tryAgain: Task { await thread.tryAgain() }
                }
            }
            .chatFinding(
                finder, chat: contact.id, isRoom: false, items: { [thread] in thread?.state.items ?? [] },
                hasAll: { [thread] in thread?.hasFullHistory ?? false }
            )
            .chatBars(
                chat: contact.id, measured: tookComposer, trailingButtons: trailingButtons,
                centersTop: sessionTitle == nil
            ) {
                namePill
            } leading: {
                #if os(macOS)
                    if let thread, let allowRules, offersAllowed {
                        CommandApprovalIndicator(thread: thread, list: allowRules.list(contact)) {
                            controls.showsAllowed = true
                        }
                        // New Session keeps its ID as you change its Bot.
                        .id([contact.id, contact.botID])
                    }
                    if sessionTitle == nil, thread?.phase == .ready { outlineButton }
                #endif
            } actions: {
                #if os(macOS)
                    if sessionTitle == nil {
                        botActions
                    } else if let thread, !thread.isNewSession {
                        moreMenu.showsWithHeader()
                        if let model = thread.model {
                            // Open in one session, it stays closed in the next.
                            SessionModelButton(thread: thread, model: model, agentName: contact.name).id(contact.id)
                        }
                    }
                #else
                    browserButton
                    computerButton
                    moreMenu
                #endif
            } bottom: {
                // The Bot's reply asks you to its computer: the card waits over the message box. On
                // iPhone it leads the message box's strip of bars instead.
                VStack(spacing: 0) {
                    if let card = computerAskCard, !ComposerBar.onPhone || thread?.phase != .ready {
                        card
                            .inConversationColumn(margin: Self.composerMargin)
                            .padding(.bottom, 8)
                            .showsOverComposer()
                            .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                    if let thread, thread.phase == .ready {
                        // Mac chat: the reply line sits in the box (`MessageBox`), so this stack's
                        // measured height grows with it and the last message isn't hidden.
                        Composer(
                            thread: thread, chatID: contact.id, agentName: contact.name,
                            attachments: $attachments, attachmentNotice: $attachmentNotice, quotes: quotesBinding,
                            editing: $editing, confirm: { rewindRequest = $0 },
                            inCall: calling,
                            // A call talks in a chat that's there: New Session has none yet.
                            startCall: thread.isNewSession ? nil : { calling = true }, callTray: callTray,
                            showAllowed: offersAllowed ? { controls.showsAllowed = true } : nil,
                            computerAsk: ComposerBar.onPhone ? computerAskCard : nil
                        )
                        .environment(\.chatContact, contact)
                        .environment(\.quoteAsk, quoteAsk)
                        // Its chips leave Escape to the find bar while it's open.
                        .environment(\.chatFinder, finder)
                        // On the Mac, the context meter's row and gaps below the box add up to this margin too.
                        .inConversationColumn(margin: Self.composerMargin)
                    }
                }
                .animation(.smooth(duration: 0.25), value: thread?.computerAsk?.id)
                // The box's tooltips and the bars' go over the top bar: one sitting on the box's top
                // edge covered the bar there, such as its Stop right over the mic. Only within
                // reach: a tooltip from far down the bars stays by its control.
                .tooltipClearance()
            }
            // Drop files anywhere on the chat to attach them.
            .onDrop(of: Self.dropTypes, isTargeted: $isDropTarget) { providers in
                guard thread?.phase == .ready else { return false }
                // Taken in now: a screenshot's floating thumbnail takes its file away once dropped.
                let dropped = DroppedItems.capture(providers)
                let chat = contact.id
                let openChat = openChat
                Task {
                    var intake = await DroppedItems.deliver(
                        await dropped.load(), droppedOn: chat, open: openChat.value, keepIn: dropped.folder)
                    // Left while that was going on: these weren't for what's open now.
                    if !intake.attachments.isEmpty, openChat.value != chat {
                        intake = await DroppedItems.deliver(intake, droppedOn: chat, open: nil, keepIn: dropped.folder)
                    }
                    guard openChat.value == chat else {
                        // This pane may be gone: the next chat or room to show takes the notice.
                        if let notice = intake.notice { DropNotices.shared.waiting = notice }
                        return
                    }
                    attachments.append(contentsOf: intake.attachments)
                    attachmentNotice = intake.notice
                    if let notice = intake.notice { AccessibilityNotification.Announcement(notice.text).post() }
                }
                return true
            }
            .overlay {
                if isDropTarget, thread?.phase == .ready {
                    RoundedRectangle(cornerRadius: 18)
                        .strokeBorder(Theme.ink.opacity(0.35), style: StrokeStyle(lineWidth: 2, dash: [6, 5]))
                        .padding(10)
                        .allowsHitTesting(false)
                }
            }
            #if os(iOS)
                .fullScreenCover(isPresented: $showsComputer) {
                    if let screen {
                        ScreenView(contact: contact, screen: screen, thread: thread) { showsComputer = false }
                        .environment(\.gatewayOnline, isOnline)
                    }
                }
                .fullScreenCover(isPresented: $showsBrowser) {
                    if let browser {
                        BrowserView(contact: contact, browser: browser, thread: thread) { showsBrowser = false }
                        .environment(\.gatewayOnline, isOnline)
                    }
                }
            #endif
            .task(id: contact.id) { open() }
            // Gone (a room picked, the window closed) or covered (iPhone's pushed profile): a drop
            // still being read keeps its files as copies and says so wherever you are next.
            .onAppear { openChat.value = contact.id }
            .onDisappear { openChat.value = nil }
            .onChange(of: DropNotices.shared.waiting, initial: true) { _, waiting in
                guard let waiting else { return }
                DropNotices.shared.waiting = nil
                attachmentNotice = waiting
                AccessibilityNotification.Announcement(waiting.text).post()
            }
            .onChange(of: contact.id, initial: true) {
                openChat.value = contact.id
                recent.value.use(contact.id)
                PerfCounts.keptChats = recent.value.ids.count
                sights.show(contact.id, of: recent.value.ids)
                #if os(macOS)
                    keptZooms.keep(recent.value.ids)
                #endif
            }
            // Whether the agent has a computer or browser to show, asked again once the gateway is back.
            .task(id: "\(contact.id) \(isOnline)") {
                await screen?.refresh()
                await browser?.refresh()
                #if os(macOS)
                    await terminal?.refresh()
                #endif
            }
            .chatExport(isPresented: Bindable(controls).showsExport, contact: contact, thread: thread)
            .sheet(isPresented: Bindable(controls).showsAllowed) {
                if let thread, let allowRules {
                    AllowedSheet(list: allowRules.list(contact), thread: thread, agentName: contact.name)
                }
            }
            #if os(macOS)
                .focusedSceneValue(
                    \.showAllowed, offersAllowed ? ShowAllowedCommand { controls.showsAllowed = true } : nil)
            #endif
            #if os(macOS)
                // USUALBOT_SHOW_DROP_NOTICE=1: a dropped screen recording too big to attach, for
                // screenshots of the notice.
                .onAppear {
                    guard ProcessInfo.processInfo.environment["USUALBOT_SHOW_DROP_NOTICE"] == "1" else { return }
                    attachmentNotice = DroppedItems.Problem.notice([
                        DroppedItems.Problem(
                            name: "Screen Recording 2026-12-23 at 14.02.11.mov",
                            reason: .tooLarge(Attachment.fileSizeLimit), kept: DroppedFiles.folder)
                    ])
                }
            #endif
            .onChange(of: contact.id) {
                attachments = []
                attachmentNotice = nil
                callSession?.finish()
                callSession = nil
                calling = false
                #if DEBUG
                    shownCall = nil
                #endif
                controls.showsExport = false
                controls.showsAllowed = false
                editing = nil
                rewindRequest = nil
            }
            // Siri or Shortcuts asked for a voice chat: it starts when the call button would show,
            // after a switch to this chat has put the last one's call away.
            .onChange(of: callAsked, initial: true) { _, asked in
                guard asked else { return }
                thread?.callRequestedAt = nil
                calling = true
            }
            // The message box goes while a chat reloads, and the edit in it.
            .onChange(of: thread?.phase == .ready) { _, ready in
                if !ready { editing = nil }
                calling = CallTray.goesOn(calling, chatReady: ready)
                if !calling {
                    callSession?.finish()
                    callSession = nil
                }
            }
            .onChange(of: calling) { _, on in
                if on, callSession == nil, let thread {
                    #if DEBUG
                        if shownCall != nil { return }
                    #endif
                    callSession = CallSession(thread: thread, profile: contact.details?.profile ?? contact.id)
                }
                if !on {
                    callSession?.finish()
                    callSession = nil
                }
            }
            // The session can end the call itself (5 minutes of silence). The tray goes as End does.
            .onChange(of: callSession?.isOver == true) { _, over in
                if over { calling = false }
            }
            #if DEBUG
                // A call that hears a sound file (`CallFeed`) starts in the first chat that's ready.
                .onChange(of: thread?.phase == .ready, initial: true) { _, ready in
                    if ready, CallFeed.startsCall() { calling = true }
                    if ready, let thread, let show = CallShow.engine(thread: thread) {
                        shownCall = show
                        calling = true
                    }
                }
            #endif
            #if os(macOS)
                .terminalDrawer(
                    isPresented: showsTerminal && terminal != nil, contact: contact, terminal: terminal, thread: thread
                ) { showsTerminal = false }
                .focusedSceneValue(
                    \.terminal,
                    terminal.map { _ in TerminalCommand(isShown: showsTerminal) { showsTerminal.toggle() } })
            #endif
            .environment(\.callTrayShown, calling && thread?.phase == .ready)
            .paneChrome()
    }

    /// The call, for the message box to draw above its row (`CallTray`).
    private var callTray: CallTray? {
        guard calling, thread != nil else { return nil }
        #if DEBUG
            if let shownCall {
                return CallTray(contact: contact, engine: shownCall) {
                    calling = false
                    self.shownCall = nil
                }
            }
        #endif
        guard let callSession else { return nil }
        return CallTray(contact: contact, session: callSession) { calling = false }
    }

    private var callAsked: Bool {
        guard let thread, thread.wantsCall, !appIsLocked else { return false }
        return thread.phase == .ready && thread.isAttached && !thread.state.isRunning
    }

    /// What your next message quotes: messages you're replying to and words you added from them.
    /// They're part of the chat's draft, so they wait for you as its text does.
    private var quotes: [QuotedMessage] {
        get { drafts?[quotes: contact.id].map(QuotedMessage.init) ?? [] }
        nonmutating set { drafts?[quotes: contact.id] = newValue.map(\.saved) }
    }

    private var quotesBinding: Binding<[QuotedMessage]> {
        Binding(get: { quotes }, set: { quotes = $0 })
    }

    /// Adds to what the next message in `chatID` quotes, and has the box take the keyboard.
    private func addQuote(_ quote: QuotedMessage, to chatID: Contact.ID) {
        var quotes = drafts?[quotes: chatID].map(QuotedMessage.init) ?? []
        let index = quotes.add(quote)
        drafts?[quotes: chatID] = quotes.map(\.saved)
        quoteAsk.asked(index)
    }

    /// React, reply, edit, try again and undo, for a chat's messages. Kept chats get their own,
    /// which they can't use while out of sight.
    private func actions(contact: Contact, thread: ChatThread) -> MessageActions {
        MessageActions(
            owner: .init(chatID: contact.id, name: contact.name, thread: ObjectIdentifier(thread)),
            canReact: thread.canReact(to:), react: { thread.react($0, to: $1) },
            reply: { item in
                editing = nil
                if let quote = QuotedMessage.reply(to: item, agentName: contact.name) {
                    addQuote(quote, to: contact.id)
                }
            },
            quote: { item, selection, reply in
                editing = nil
                let author =
                    switch item.content {
                    case .user: String(localized: "You")
                    case .routine(let name, _): TranscriptItem.Content.routineLabel(name)
                    default: contact.name
                    }
                addQuote(QuotedMessage(author: author, selection: selection, note: reply), to: contact.id)
            },
            canEdit: \.isYours,
            canRetry: { item in item.id == thread.retryReply?.id },
            canRewind: { item in item.id == thread.lastSent?.id },
            rewindUnavailable: { item in
                item.id == thread.retryReply?.id ? thread.tryAgainUnavailable : thread.rewindUnavailable
            },
            edit: { item in
                // Words quoted in your draft wait with it (`InlineQuotes`).
                drafts?[quotes: contact.id].removeAll { $0.at == nil }
                editing = item.id
                thread.prefill = ChatThread.editableText(of: item)
            },
            retry: { _ in
                editing = nil
                guard let last = thread.lastSent, let cost = thread.rewindCost(of: last) else { return }
                if cost.needsConfirmation {
                    rewindRequest = RewindRequest(kind: .tryAgain, cost: cost)
                } else {
                    Task { await thread.tryAgain() }
                }
            },
            undo: { _ in
                editing = nil
                Task { await thread.undo() }
            },
            markUnread: thread.isWorkspaceSession ? nil : readMarking.map { marking in { marking.markUnread(contact, $0) } },
            pins: MessagePins.kept(in: drafts, chat: contact.id) {
                $0.isYours ? String(localized: "You") : contact.name
            },
            copyLink: thread.isWorkspaceSession ? nil : linking.map { linking in { linking.copy(contact.id, message: $0) } })
    }

    /// What a running reply is doing, for the line under the name in iPhone's pill. On the Mac the
    /// conversation says it (`BotLiveRow`, `SessionProgressLine`), so the name doesn't as well.
    private var replyWords: WorkingRow.Words? {
        #if os(macOS)
            nil
        #else
            guard let thread, thread.state.isRunning else { return nil }
            if thread.isStopping { return .init(text: String(localized: "Stopping…")) }
            var words = WorkingRow.words(for: thread.state)
            if !thread.isWorkspaceSession { words.since = nil }
            return words
        #endif
    }

    /// The session's title on one line; a blank one still leaves something to click.
    private var shownTitle: String? {
        sessionTitle.map { title in
            let words = title.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            return words.isEmpty ? String(localized: "Untitled Session") : words
        }
    }

    /// What a click on the name does; `nil` on the Mac for a session, whose title opens its menu.
    private var opensProfile: (() -> Void)? {
        #if os(macOS)
            sessionTitle == nil || thread?.isNewSession == true ? toggleProfile : nil
        #else
            toggleProfile
        #endif
    }

    /// The name opens the profile, as a contact's name does in Messages. On the Mac a session's
    /// title opens its menu, as on the web.
    @ViewBuilder private var namePill: some View {
        let note = linkStatus.note(catchingUp: thread?.isCatchingUp ?? false)
        let workingSince = thread?.runningProcesses.map(\.startedAt).min()
        let reply = replyWords
        if let opensProfile {
            NamePill(
                contact: contact, members: members, title: shownTitle, note: note, workingSince: workingSince,
                reply: reply, action: opensProfile
            )
            .accessibilityHint(Text("Shows routines and details"))
            #if os(macOS)
                .tip("Profile", shortcut: TipShortcut("i"), hint: false)
                .contextMenu { moreItems }
            #endif
        } else {
            let pill = NamePill(
                contact: contact, members: members, title: shownTitle, note: note, workingSince: workingSince,
                reply: reply)
            #if os(macOS)
                // A chat's own window has no profile beside it, so the name opens what's there.
                DesktopMenuButton(alignment: sessionTitle == nil ? .center : .start, entries: menuEntries) { _ in
                    pill
                }
                .desktopFocusRing(in: Capsule())
                .keepsWindowStill()
                .contextMenu { moreItems }
            #else
                pill
            #endif
        }
    }

    private var moreItems: some View {
        #if os(macOS)
            let toggleProfile = sessionTitle == nil ? nil : toggleProfile
        #endif
        return ChatMoreItems(contact: contact, thread: thread, toggleProfile: toggleProfile, controls: controls)
    }

    /// iPhone: the buttons beside the name pill, Browser and Computer when there and More, as
    /// `chatBars`'s actions show them.
    private var trailingButtons: Int {
        #if os(iOS)
            (browser?.isAvailable == true ? 1 : 0) + (screen?.hasScreen == true ? 1 : 0) + 1
        #else
            0
        #endif
    }

    #if os(macOS)
        /// A session's title opens its menu, so its Bot's profile is an item there.
        private func menuEntries() -> [DesktopMenuEntry] {
            chatMenu.all(
                contact, thread: thread, controls: controls, toggleProfile: sessionTitle == nil ? nil : toggleProfile)
        }

        private var moreMenu: some View {
            HeaderMenu(alignment: .end, entries: menuEntries) { isOpen in
                HeaderIcon(systemName: "ellipsis", isOn: isOpen)
            }
            .tip("More", hint: false)
            .accessibilityLabel(Text("More"))
        }

        private var outlineButton: some View {
            Button {
                finder.showsOutline = true
            } label: {
                HeaderIcon(systemName: "list.bullet.indent")
            }
            .buttonStyle(.clickable)
            .keepsWindowStill()
            .tip("Go To", hint: false)
            .accessibilityLabel(Text("Go To"))
            .showsWithHeader()
        }

        /// What the Bot has and Share; in a narrow chat, one ••• in the tools' place.
        private var botActions: some View {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 2) {
                    ChatActions(contact: contact, thread: thread, controls: controls, look: .header).showsWithHeader()
                    shareMenu
                }
                HStack(spacing: 2) {
                    moreMenu.showsWithHeader()
                    shareMenu
                }
            }
        }

        /// The chat's link, its window and its export. Nothing here publishes the chat.
        @ViewBuilder private var shareMenu: some View {
            if linking != nil || thread?.offersExport == true {
                HeaderMenu(alignment: .end) {
                    chatMenu.share(contact, thread: thread, controls: controls)
                } look: { isOpen in
                    Text("Share")
                        .scaledFont(size: 14, weight: .medium)
                        .zoomedFrame(width: 72, height: 36)
                        .headerDisc(isOn: isOpen)
                }
                .padding(.leading, 4)
                .testFrame("share")
            }
        }
    #endif

    #if os(iOS)
        /// The chat's other ways in, Grok's "…" at the top right: the message box has the call too,
        /// so the bar doesn't show it as a button of its own. On the Mac they're in the Bot's
        /// profile, and in the name's menu.
        private var moreMenu: some View {
            Menu("More", systemImage: "ellipsis") { moreItems }
        }
    #endif

    /// What You've Allowed: a Bot's chat, where the app can find its rules.
    private var offersAllowed: Bool {
        thread != nil && allowRules != nil && contact.kind == .agent
    }

    /// The agent's computer, for agents only.
    private var screen: BotScreen? {
        contact.kind == .agent ? screens?.screen(for: contact) : nil
    }

    #if os(macOS)
        /// The agent's shell and the commands it ran, for agents only, in the Advanced view: its
        /// button, drawer and ⌘J go with it.
        private var terminal: BotTerminal? {
            contact.kind == .agent && advanced ? screens?.terminal(for: contact) : nil
        }
    #endif

    /// The agent's browser, for agents only.
    private var browser: BotBrowser? {
        contact.kind == .agent ? screens?.browser(for: contact) : nil
    }

    #if os(iOS)
        /// Opens the agent's computer, full screen. A dot shows while the agent is using it. The
        /// Mac's is in the profile (`ChatActions`).
        @ViewBuilder private var computerButton: some View {
            if let screen, screen.hasScreen {
                let working = thread?.state.isUsingComputer == true
                LiveButton("Computer", systemImage: "display", working: working, action: openComputer)
                    .tip("Computer", hint: false)
                    .accessibilityHint(
                        working ? Text("\(contact.name) is using its computer") : Text("\(contact.name)'s Computer")
                    )
                    .accessibilityLabel(Text("\(contact.name)'s Computer"))

            }
        }

        /// Opens the agent's browser, full screen, for an agent that browses with your real browser
        /// profile. A dot shows while the agent is browsing.
        @ViewBuilder private var browserButton: some View {
            if let browser, browser.isAvailable {
                let working = thread?.state.isUsingBrowser == true
                LiveButton("Browser", systemImage: "globe", working: working) { showsBrowser = true }
                    .tip("Browser", hint: false)
                    .accessibilityHint(
                        working ? Text("\(contact.name) is browsing") : Text("\(contact.name)'s Browser")
                    )
                    .accessibilityLabel(Text("\(contact.name)'s Browser"))

            }
        }
    #endif

    /// The card for the Bot's ask to come to its computer, while its newest reply asks.
    private var computerAskCard: ComputerAskCard? {
        guard let thread, let screen, let ask = thread.computerAsk else { return nil }
        return ComputerAskCard(contact: contact, thread: thread, ask: ask, screen: screen, openScreen: openComputer)
    }

    private func openComputer() {
        #if os(macOS)
            openWindow(id: "bot-screen", value: contact.botID)
        #else
            showsComputer = true
        #endif
    }

    @ViewBuilder private var content: some View {
        // The chats kept out of sight stay under whatever this one shows, so a chat loading or
        // failing doesn't let go of them.
        ZStack {
            keptTranscripts
            switch thread?.phase {
            case nil:
                centred { Text("No messages yet") }
            case .loading:
                centred {
                    VStack(spacing: 0) {
                        ProgressView().controlSize(.small)
                        SlowLoadingNote(name: contact.name, since: thread?.loadingSince)
                    }
                    .padding(.horizontal, 32)
                }
            case .failed(let message):
                centred {
                    VStack(spacing: 10) {
                        Text(message).multilineTextAlignment(.center)
                        Button("Try Again", action: open)
                            .buttonStyle(.clickable(.bordered))
                    }
                    .padding(.horizontal, 32)
                }
            case .ready:
                EmptyView()
            }
        }
        // Showing a kept chat is a switch, not a change to animate.
        .transaction(value: contact.id) { $0.animation = nil }
    }

    /// This chat's transcript and the ones you were in before it (`RecentChats`). Each has its own
    /// identity: every chat numbers its items from 0, so one view would animate one chat's
    /// messages into the next and carry over where you'd scrolled to. They sit in a stack of their
    /// own: bare, a new identity reached the header and message box modified onto `content`, and
    /// every switch built them again too.
    private var keptTranscripts: some View {
        let chats = keptChats
        let hidden = chats.map(\.contact.id).filter { $0 != contact.id }
        return ForEach(chats, id: \.contact.id) { chat in
            let shown = chat.contact.id == contact.id
            HeldWidth(chat: chat.contact.id, order: hidden.firstIndex(of: chat.contact.id)) {
                keptTranscript(chat, shown: shown)
            }
        }
        #if os(macOS)
            .environment(\.keptZooms, keptZooms)
        #endif
    }

    private func keptTranscript(_ chat: KeptChat, shown: Bool) -> some View {
        KeptTranscript(
            chat: chat, sight: sights.sight(of: chat.contact.id, shown: shown),
            composerRoom: composerRooms.room(for: chat.contact.id),
            jump: shown ? jump ?? finder.jump : nil,
            actions: actions(contact: chat.contact, thread: chat.thread),
            editing: shown ? editing : nil,
            jumped: { [finder] in
                jumped()
                finder.jumpTaken()
            }
        )
        // Only what it shows: the pane hands down new closures on every update, and each would
        // have built every kept chat's transcript again.
        .equatable()
    }

    private func tookComposer(_ measure: ComposerMeasure) {
        var rooms = composerRooms
        if rooms.take(measure) { composerRooms = rooms }
    }

    /// The chats to keep built, this one among them once it's ready.
    private var keptChats: [KeptChat] {
        recent.value.showing(contact.id).compactMap { id in
            let chat = id == contact.id ? thread.map { KeptChat(contact: contact, thread: $0) } : kept(id)
            return chat?.thread.phase == .ready ? chat : nil
        }
    }

    private func centred(@ViewBuilder _ content: () -> some View) -> some View {
        content()
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

extension View {
    /// The chat column's look: the pane colour, filling its column.
    func paneChrome() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.pane)
            #if os(macOS)
                .titleBarBackground()
                // The window has no title bar, so the name sits on the line of the window buttons
                // (`ThreadPane.barEdgeMargin`).
                .ignoresSafeArea(.container, edges: .top)
            #endif
    }

    /// Pins `top` (the name), `actions` and `bottom` (the message box) over a conversation that
    /// scrolls beneath them. On iPhone the name and actions ride in the navigation bar, which the
    /// system draws in Liquid Glass; on the Mac they float over the conversation (`MacHeaderRow`), the
    /// name in the middle, or at the left where it doesn't center (`centersTop`), after `leading`.
    /// `chat`: whose message box `bottom` is. `measured`: Mac, the box and its bars measured with
    /// that chat, for conversations that leave room for it (`ComposerRooms`).
    func chatBars(
        chat: Contact.ID, measured: ((ComposerMeasure) -> Void)? = nil, trailingButtons: Int = 0,
        centersTop: Bool = true, @ViewBuilder top: () -> some View,
        @ViewBuilder leading: () -> some View = { EmptyView() },
        @ViewBuilder actions: () -> some View = { EmptyView() },
        @ViewBuilder bottom: () -> some View
    ) -> some View {
        modifier(
            ChatBars(
                chat: chat, measured: measured, centersTop: centersTop, top: top(), leading: leading(),
                actions: actions(), trailingButtons: trailingButtons, bottom: bottom()))
    }

    #if os(iOS)
        /// Content fades and blurs softly under the bars at the top and bottom, as in Grok's phone
        /// app.
        func softScrollEdges() -> some View {
            scrollEdgeEffectStyle(.soft, for: .all)
        }
    #endif
}

/// The name at the top of a chat or room: avatar and name, which opens the profile or the room's
/// details when there's an `action`, in a capsule. On iPhone it's the navigation bar's title item.
struct NamePill: View {
    let contact: Contact
    let members: [Contact]
    /// A session's title, in place of its Bot's name, which goes under it.
    var title: String? = nil
    /// The link's state, under the name once it has held a moment (`delayedLinkNote`).
    var note: LinkNote? = nil
    /// When the oldest of the commands the Bot left running started, while any run.
    var workingSince: Date? = nil
    /// What the running reply is doing (`NameLine.reply`).
    var reply: WorkingRow.Words? = nil
    var action: (() -> Void)?
    /// Tests: iPhone's sizes and words in a Mac window.
    var metrics = Metrics.here
    @State private var shownNote: LinkNote?
    #if os(macOS)
        @State private var isHovered = false
    #endif
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    /// iPhone: the room between the bar's buttons, which the pill never goes past.
    @Environment(\.namePillRoom) private var room

    /// On iPhone as tall as the bar's glass buttons beside it. On the Mac it's the web's
    /// capsule: a 23 pt avatar and the name, with a line under it only while there's something to
    /// say. A session there is its title alone, at the bar's left.
    struct Metrics {
        var onPhone: Bool
        var height: CGFloat = 44
        var avatar: CGFloat = 32
        var nameSize: CGFloat
        var noteSize: CGFloat = 12
        var leading: CGFloat
        var trailing: CGFloat

        static let phone = Metrics(onPhone: true, nameSize: 17, leading: 6, trailing: 18)
        static let mac = Metrics(
            onPhone: false, height: 41, avatar: 23, nameSize: 15, noteSize: 11, leading: 9, trailing: 16)
        static var here: Metrics { ComposerBar.onPhone ? phone : mac }
    }

    var body: some View {
        Group {
            if let action {
                Button(action: macAction(action)) { label }
                    #if os(iOS)
                        // The Mac's is in the View menu.
                        .keyboardShortcut("i", modifiers: .command)
                    #else
                        .buttonStyle(.clickable)
                        // It sits in the window's top strip, where a press that moved a little
                        // dragged the window as well as opening the panel.
                        .keepsWindowStill()
                    #endif
            } else {
                label
            }
        }
        // Sits in the navigation bar between two fixed buttons, so it grows only a little, as the
        // system's own titles do; touch and hold shows the name larger. The Mac's zoom (carried as
        // the Dynamic Type size) grows it with the rest of the window.
        #if os(iOS)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
        #endif
        .accessibilityAddTraits(.isHeader)
        .accessibilityShowsLargeContentViewer()
        .delayedLinkNote(note, into: $shownNote)
        .animation(.smooth(duration: 0.2), value: line)
    }

    private var line: NameLine? {
        NameLine.choose(link: shownNote, reply: reply, workingSince: workingSince, advanced: advanced)
    }

    /// On the Mac a click opens or closes the side panel a moment after the button lets go. In the
    /// same update as the release, the button's pressed look turns animation off for its label, so
    /// the name jumped to its new place while the rest of the chat slid. A press from VoiceOver or
    /// accessibility never sets that state and slid either way.
    private func macAction(_ action: @escaping () -> Void) -> () -> Void {
        #if os(macOS)
            { DispatchQueue.main.async(execute: action) }
        #else
            action
        #endif
    }

    private var label: some View {
        // iPhone: never wider than the bar's room, whatever the name or the line (`NamePillRoom`).
        UpToWidth(maximum: room ?? .infinity) { content }
            #if os(macOS)
                // Solid, so the words passing under it don't show through.
                .background { if !isTitle { MacNameCapsule(isHovered: isHovered) } }
                .contentShape(Capsule())
                .onHover { isHovered = $0 }
            #else
                .contentShape(Capsule())
                // Liquid Glass of its own: iOS draws a bar's title item without any, and a plain name
                // was hard to read over a dark bubble scrolling under it. It answers a press as a
                // button. Behind the label, not around it: glass recolours what it holds, which turned
                // the status dot a paler green with a lighter crescent where it caught the glass's
                // light.
                .background {
                    Color.clear.glassEffect(action != nil ? .regular.interactive() : .regular, in: Capsule())
                }
            #endif
            .accessibilityElement(children: .combine)
            .testFrame("name")
    }

    private var content: some View {
        PillTrailing(room: room, roomy: isTitle ? 0 : metrics.trailing) { inner }
            .zoomedFrame(height: metrics.height)
    }

    private var inner: some View {
        HStack(spacing: 8) {
            switch contact.kind {
            // The header's avatar, on iPhone's pill as on the Mac's bar, shows its badge unless it
            // only repeats the line beside it (`unlessTheLineSaysIt`). A room's line never says a
            // Bot is replying, so on the Mac its avatar keeps every mark.
            case .agent where isTitle:
                EmptyView()
            case .agent:
                AgentAvatar(contact: contact.with(activity: contact.activity.unlessTheLineSaysIt), size: metrics.avatar)
                    .testFrame("pillAvatar")
            case .room:
                RoomAvatar(
                    members: members, size: metrics.avatar,
                    activity: metrics.onPhone ? contact.activity.unlessTheLineSaysIt : contact.activity)
            }
            // The name and its line share a leading edge, the line's mark under the name's first
            // letter, on iPhone's pill (beside the back button since #421) as on the Mac's bar.
            VStack(alignment: .leading, spacing: 0) {
                Text(title ?? contact.name)
                    .scaledFont(size: metrics.nameSize, weight: metrics.onPhone ? .semibold : .medium)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                    .testFrame("nameWords")
                // A room too narrow for the line keeps the name (`NamePillRoom.lineNeeds`).
                if (room ?? .infinity) >= NamePillRoom.lineNeeds {
                    switch line {
                    case .link(let note):
                        LinkNoteLine(note: note, size: metrics.noteSize)
                            .transition(.opacity)
                    case .working(let since):
                        WorkingNameLine(since: since, size: metrics.noteSize, short: metrics.onPhone)
                            .transition(.opacity)
                    case .reply(let words, let since):
                        ReplyNameLine(words: words, since: since, size: metrics.noteSize)
                            .transition(.opacity)
                    case nil:
                        // On iPhone the line is always there for a Bot, so its name doesn't move as a
                        // reply starts or ends. The Mac's name stands alone at rest.
                        if metrics.onPhone, let idle = title == nil ? Self.idleWords(contact.kind) : contact.name
                        {
                            IdleNameLine(
                                words: idle, mark: contact.kind == .agent ? .dot : .none, size: metrics.noteSize)
                        }
                    }
                }
            }
            if isTitle, action == nil {
                Image(systemName: "chevron.down")
                    .scaledFont(size: 10, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
            }
        }
        .padding(.leading, isTitle ? 0 : metrics.leading)
    }

    /// The Mac: a session's title, plain on the bar. With no `action` it's a menu's label.
    private var isTitle: Bool { title != nil && !metrics.onPhone }

    /// iPhone's line at rest: a Bot is Online; a room's pill keeps its room for the name.
    static func idleWords(_ kind: Contact.Kind) -> String? {
        kind == .agent ? String(localized: "Online") : nil
    }
}

#if os(macOS)
    /// The name's capsule: a hairline of light round its edge, over a deep soft shadow.
    private struct MacNameCapsule: View {
        private static let fill = Color(light: 0xFFFFFF, dark: 0x202020)
        let isHovered: Bool

        var body: some View {
            Capsule().fill(Self.fill)
                .shadow(color: .black.opacity(0.22), radius: 10, y: 6)
                .overlay { Capsule().fill(Theme.ink.opacity(isHovered ? 0.05 : 0)) }
                .overlay { Capsule().strokeBorder(Theme.ink.opacity(0.09), lineWidth: 1) }
        }
    }
#endif

private struct ChatBars<Top: View, Leading: View, Actions: View, Bottom: View>: ViewModifier {
    let chat: Contact.ID
    let measured: ((ComposerMeasure) -> Void)?
    /// Mac: a Bot's or a room's name is in the middle, over the conversation; a session's title is
    /// at the left of a solid bar.
    let centersTop: Bool
    let top: Top
    /// Mac: left of a centred name.
    let leading: Leading
    let actions: Actions
    /// iPhone: how many buttons `actions` shows, for the name pill's room (`NamePillRoom`).
    let trailingButtons: Int
    let bottom: Bottom
    /// Counts clicks and taps on the conversation, so the message box can close its menu.
    @State private var taps = ConversationTaps()
    /// Mac: how tall the message box on screen is.
    @State private var composer = ComposerRoom()
    /// Mac: whether a bar shows over the message box, and whose box it is (`showsOverComposer`).
    @State private var barsOverComposer: ShowsOverComposer.Value?
    #if os(macOS)
        /// Mac: how far down the header reaches (`HeaderFade`).
        @State private var fade = HeaderFade()
        @Environment(\.isOwnChatWindow) private var isOwnWindow
        /// Mac: the message box and the bars over it, for the call tray's `PointerHold`.
        @State private var composerStack = ViewProbe.Box()
    #endif
    #if os(iOS)
        @State private var boxLanding = BoxLanding()
        /// The chat's width, read on its content outside the toolbar: the name pill's room
        /// (`NamePillRoom`). A toolbar item is told only its own slot.
        @State private var barWidth: CGFloat = 0
    #endif
    /// iPhone: the safe area under the bottom bar, the home indicator's or the keyboard's.
    @State private var bottomInset: CGFloat = 0
    /// iPhone: the window's own bottom safe area, the home indicator's alone (0 without one).
    @State private var homeIndicator: CGFloat = 0

    func body(content: Content) -> some View {
        let conversation = content.simultaneousGesture(TapGesture().onEnded { taps.count += 1 })
            // The Mac's messages take their clicks in AppKit's scroll view, where the gesture
            // above doesn't see them.
            .environment(\.conversationClicks, taps)
        let bottom = bottom.environment(\.conversationTaps, taps.count)
        #if os(macOS)
            // The message box keeps more room above it while no bar is over it; a bar keeps its
            // own spacing to the box and the conversation's to it.
            macBars(conversation) {
                bottom
                    .environment(\.composerStack, composerStack)
                    .background(ViewProbe(box: composerStack))
                    // Built with the bar it's for, so a switch's bars come with the next chat's ID.
                    .transformPreference(ShowsOverComposer.self) { [chat] in $0.chat = chat }
                    .onPreferenceChange(ShowsOverComposer.self) { bars in
                        let animates = ShowsOverComposer.animates(from: barsOverComposer, to: bars)
                        withAnimation(animates ? .smooth(duration: 0.2) : nil) { barsOverComposer = bars }
                    }
                    .zoomedPadding(
                        .top,
                        barsOverComposer?.shows == true
                            ? ThreadPane.composerTopRoomUnderBars : ThreadPane.composerTopRoom
                    )
                    .zoomedPadding(.bottom, ThreadPane.composerBottomMargin)
            }
        #else
            iPhoneBottomBar(conversation, bottom.padding(.top, 8).padding(.bottom, iPhoneBottomPadding))
                // A view that reaches past the safe area measures it.
                .background {
                    Color.clear
                        .ignoresSafeArea(.container, edges: .bottom)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.safeAreaInsets.bottom
                        } action: {
                            bottomInset = $0
                            homeIndicator = Self.windowBottomInset
                        }
                }
                .navigationBarTitleDisplayMode(.inline)
                // The system groups the actions in one glass capsule; the name brings its own.
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.width
                } action: {
                    barWidth = $0
                }
                .toolbar {
                    ToolbarItem(placement: .principal) {
                        let room = NamePillRoom.width(barWidth: barWidth, trailingButtons: trailingButtons)
                        // The item is the whole room, the pill on its leading edge: iOS then puts it in
                        // one place in every state, beside the back button, where a pill as wide as
                        // its text was centred when it cleared both neighbours and moved as its line
                        // grew (`NamePillRoom`).
                        top.environment(\.namePillRoom, room)
                            .frame(width: room, alignment: .leading)
                    }
                    .sharedBackgroundVisibility(.hidden)
                    ToolbarItemGroup(placement: .topBarTrailing) { actions }
                }
                .environment(\.boxLanding, boxLanding)
        #endif
    }

    #if os(macOS)
        /// A Bot's or a room's name floats in the middle of the bar, in a solid capsule, and the
        /// conversation dims as it passes under it, as on the web (the owner's call, December 2026).
        /// The bar's empty part is left free of hit targets. The message box and the bars above it
        /// sit on `ComposerFloor`. Not window toolbar items: those centre on the window, not the
        /// chat beside the sidebar (see known issues).
        ///
        /// The message box is drawn over the conversation, and only its height reaches it: as a bar
        /// it was measured again on every switch, and its height changes from chat to chat, which
        /// laid out every kept chat beneath it again too. Each conversation leaves room for its own
        /// chat's box (`ComposerRooms`). The header keeps its bar: it's as tall in every chat.
        private func macBars(_ conversation: some View, @ViewBuilder bottom: () -> some View) -> some View {
            conversation
                .environment(\.composerRoom, composer)
                .environment(\.headerFade, fade)
                // Not clipped: the name stays at the pane's edge while the chat slides beside a panel.
                .paneBar(edge: .top, clips: false) {
                    MacHeaderRow(
                        centersTop: centersTop, isOwnWindow: isOwnWindow, top: top, leading: leading, actions: actions
                    )
                    .frame(maxWidth: .infinity)
                    .zoomedFrame(height: ThreadPane.headerHeight)
                    .onGeometryChange(for: CGFloat.self) {
                        $0.frame(in: .named(HeaderGlass.space)).maxY
                    } action: { [fade] in
                        fade.end = $0
                    }
                    // Its empty part is the title bar's: a double-click there zooms or minimises.
                    // Over the fill, which the hosting view otherwise answered for, and under
                    // the name, which keeps its clicks (as 0.13.4's solid bar didn't).
                    .titleBarBackground()
                    .background {
                        // Past the bar by as much as on the web, so it's still there behind the
                        // name's lower half.
                        if centersTop {
                            headerShade.zoomedPadding(.bottom, -Self.shadeBelowBar)
                        } else {
                            Theme.pane
                        }
                    }
                    .testFrame("header")
                }
                .overlay(alignment: .bottom) {
                    // Measured with the chat it was built for, as one value (`ComposerMeasure`).
                    let settled = barsOverComposer?.chat == chat
                    bottom().onGeometryChange(for: ComposerMeasure.self) { [chat] in
                        ComposerMeasure(chat: chat, height: $0.size.height, settled: settled)
                    } action: { measure in
                        composer.height = measure.height
                        measured?(measure)
                    }
                    // The floor spans the pane, not just the box's column.
                    .frame(maxWidth: .infinity)
                    .composerFloor()
                }
                .scrollEdgeEffectStyle(centersTop ? .soft : .hard, for: .top)
                .scrollEdgeEffectStyle(.soft, for: .bottom)
                .coordinateSpace(.named(HeaderGlass.space))
        }

        private static var shadeBelowBar: CGFloat { 16 }

        /// The conversation dims under the bar with no edge to the shade, so a tall bubble passes
        /// behind the name instead of being cut (`.edge-scrim-top` on the web).
        private var headerShade: some View {
            LinearGradient(
                stops: [
                    .init(color: Theme.pane.opacity(0.86), location: 0),
                    .init(color: Theme.pane.opacity(0.73), location: 0.2),
                    .init(color: Theme.pane.opacity(0.52), location: 0.4),
                    .init(color: Theme.pane.opacity(0.29), location: 0.6),
                    .init(color: Theme.pane.opacity(0.09), location: 0.82),
                    .init(color: Theme.pane.opacity(0), location: 1),
                ],
                startPoint: .top, endPoint: .bottom
            )
            .allowsHitTesting(false)
        }
    #endif

    #if os(iOS)
        /// The box is a bar the conversation scrolls under, softly blurred as in Grok's phone app,
        /// on the pane's colour (`ComposerFloor`); the top edge fades into it under the name and
        /// buttons. The bar's top `clearance` is the conversation's room above the fade.
        private func iPhoneBottomBar(_ conversation: some View, _ bar: some View) -> some View {
            conversation
                .topEdgeScrim()
                .paneBar(edge: .bottom) {
                    bar.environment(\.keyboardUp, bottomInset > homeIndicator)
                        .composerFloor()
                        .padding(.top, ComposerFloor.clearance)
                }
                .softScrollEdges()
        }

        /// iPhone: with the keyboard down the box reaches a little into the home indicator's area, so
        /// it sits low like other messengers'; with the keyboard up it keeps clear of the keys. The
        /// bar's safe area counts both (see known issues), so the window's, which leaves out the
        /// keyboard, tells them apart. The margin eases between the two over the keyboard's last
        /// 20 pt: a swipe that pulls the keyboard down doesn't end in a jump.
        private var iPhoneBottomPadding: CGFloat {
            let resting: CGFloat = homeIndicator > 0 ? -8 : 12
            let keyboard = max(0, bottomInset - homeIndicator)
            return resting + (10 - resting) * min(1, keyboard / 20)
        }

        private static var windowBottomInset: CGFloat {
            UIApplication.shared.connectedScenes
                .compactMap { ($0 as? UIWindowScene)?.windows.first }
                .first?.safeAreaInsets.bottom ?? 0
        }
    #endif
}

/// The items of iPhone's ••• menu, and on the Mac of the name's own menu: a right-click, or a click
/// in a chat's own window, which has no profile beside it.
struct ChatMoreItems: View {
    let contact: Contact
    let thread: ChatThread?
    /// View Profile, on iPhone and for a session on the Mac; a click on a Bot's name there does that.
    var toggleProfile: (() -> Void)?
    let controls: ChatControls
    #if os(macOS)
        private let menu = ChatMenuEntries()
    #else
        @Environment(\.allowRules) private var allowRules

        private var offersAllowed: Bool {
            thread != nil && allowRules != nil && contact.kind == .agent
        }
    #endif

    init(contact: Contact, thread: ChatThread?, toggleProfile: (() -> Void)? = nil, controls: ChatControls) {
        self.contact = contact
        self.thread = thread
        self.toggleProfile = toggleProfile
        self.controls = controls
    }

    var body: some View {
        #if os(macOS)
            DesktopMenuItems(menu.all(contact, thread: thread, controls: controls, toggleProfile: toggleProfile))
        #else
            if let toggleProfile {
                Button("View Profile", systemImage: "person.crop.circle", action: toggleProfile)
            }
            if thread?.phase == .ready, !controls.calling {
                Button("Voice Call", systemImage: "waveform") { controls.calling = true }
            }
            ChatAlertsMenu(contact: contact)
            ChatCopyItems(contact: contact, thread: thread, controls: controls)
            if offersAllowed {
                Button("What You've Allowed", systemImage: "checkmark.shield") { controls.showsAllowed = true }
            }
            if thread?.phase == .ready {
                Section {
                    Button("Find in Chat", systemImage: "magnifyingglass", action: controls.finder.open)
                    Button("Go To", systemImage: "list.bullet.indent") { controls.finder.showsOutline = true }
                }
            }
        #endif
    }
}

/// Open in New Window (Mac), Copy Link and Export Chat: in the chat's menu, and in the ••• of the
/// Mac's profile panel.
struct ChatCopyItems: View {
    let contact: Contact
    let thread: ChatThread?
    let controls: ChatControls

    var body: some View {
        ChatLinkItems(chat: contact.id, divided: false)
        if thread?.offersExport == true {
            Button("Export Chat", systemImage: "square.and.arrow.up") { controls.showsExport = true }
        }
    }
}

/// Counts the clicks and taps on a conversation. An object, so counting one redraws only what
/// reads the count: handed down as a closure it would change on every update of the pane, and
/// every kept conversation would be drawn again.
@MainActor @Observable final class ConversationTaps {
    var count = 0
}

extension EnvironmentValues {
    /// Goes up with each click or tap on the conversation above the message box.
    @Entry var conversationTaps = 0
    /// Where a conversation counts the clicks its own views take.
    @Entry var conversationClicks: ConversationTaps? = nil
    /// The round buttons in the message box: 28 pt on the Mac, larger on iPhone.
    @Entry var composerButtonSize: CGFloat = 28
    /// iPhone: the keyboard is up under the message box. It changes as the keyboard starts to move,
    /// in that move's animation.
    @Entry var keyboardUp = false
}
