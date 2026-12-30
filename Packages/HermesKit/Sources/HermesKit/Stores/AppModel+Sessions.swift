import Foundation

/// Independent sessions with a Bot, beside its one Bot Chat (`SessionList`). Their chats are in
/// `threads` with the Bots', so events, reconnecting and what's on screen work the same; they stay
/// out of `contacts`, so rooms, the share sheet, the badge and the offline cache don't list them.
extension AppModel {
    func makeSessionList() -> SessionList {
        let list = SessionList(
            sources: { [weak self] in
                guard let self else { return [] }
                return contacts.filter { $0.kind == .agent }.map { bot in
                    let profile = bot.details?.profile ?? bot.id
                    return SessionList.Source(profile: profile, name: bot.name, botChats: self.botChats(of: profile))
                }
            },
            channel: { [weak self] in self?.channel },
            keeps: { [weak self] id in
                guard let self else { return false }
                return threads[id]?.sidebar.isRunning == true || drafts[id].nonBlank != nil
                    || !drafts[outbox: id].isEmpty
            },
            isMarked: { [weak self] in self?.sessionMarks.isMarked($0) == true })
        list.chosenProfile = defaults.string(forKey: Self.sessionProfileKey)
        list.selected = { [weak self] id in
            self?.sessionMarks.lastOpen = id == SessionRef.newID ? nil : id
        }
        list.canRestore = { [weak self] id in
            guard let self, !sessionMarks.isArchived(id) else { return false }
            return drafts[SessionRef.newID].isEmpty && drafts[quotes: SessionRef.newID].isEmpty
                && sessions.newSessionFiles[newSessionProfile, default: []].isEmpty
                && threads[SessionRef.newID]?.phase != .loading
        }
        return list
    }

    /// Whether the Mac's sidebar is on Sessions.
    public static let showsSessionsKey = "showsSessions"
    static let sessionProfileKey = "sessionProfile"

    // MARK: - What the list shows

    /// The sessions, newest first, with what their open chats say since.
    public var sessionRows: [SessionRow] {
        sessions.rows.map { row in
            var row = row
            row.isPinned = sessionMarks.isPinned(row.id)
            row.isArchived = sessionMarks.isArchived(row.id)
            if let name = sessionMarks.name(row.id) { row.title = name }
            guard let thread = threads[row.id] else { return row }
            if thread.isAttached { row.isRunning = thread.sidebar.isRunning }
            if let line = thread.sidebar.line {
                row.preview = line.text
                if let date = line.date, date > row.lastActive ?? .distantPast { row.lastActive = date }
            }
            return row
        }
        .sorted { ($0.lastActive ?? .distantPast, $0.id) > ($1.lastActive ?? .distantPast, $1.id) }
    }

    /// A session as a contact: its Bot, under the session's own ID. `nil` for any other chat.
    public func sessionContact(for id: Contact.ID) -> Contact? {
        guard SessionRef.isSession(id) else { return nil }
        let ref = SessionRef(id: id)
        guard ref != nil || id == SessionRef.newID else { return nil }
        let profile = ref?.profile ?? newSessionProfile
        let bot = bot(on: profile)
        let thread = threads[id]
        return Contact(
            id: id, name: bot?.name ?? profile, tint: bot?.tint, unreadCount: thread?.unreadCount ?? 0,
            activity: thread?.activity ?? .idle, chatID: ref?.storedID,
            details: bot?.details ?? AgentDetails(profile: profile), picture: bot?.picture, shape: bot?.shape)
    }

    /// A Bot, a room or a session, by its chat's ID.
    func chatContact(_ id: Contact.ID) -> Contact? {
        contacts.first { $0.id == id } ?? sessionContact(for: id)
    }

    /// The Bot a session is with, for its profile; any other contact as it is.
    public func owner(of contact: Contact) -> Contact {
        guard SessionRef.isSession(contact.id) else { return contact }
        return bot(on: contact.botID) ?? contact
    }

    private func bot(on profile: String) -> Contact? {
        (contacts + hiddenBots).first { $0.kind == .agent && ($0.details?.profile ?? $0.id) == profile }
    }

    func botChats(of profile: String) -> Set<String> {
        let bots = (contacts + hiddenBots).filter { $0.kind == .agent && ($0.details?.profile ?? $0.id) == profile }
        return Set(bots.compactMap(\.chatID))
    }

    // MARK: - New Session

    /// The Bot a new session is with: the one you last chose, or else the main Bot.
    public var newSessionProfile: String {
        let profiles = contacts.filter { $0.kind == .agent }.map { $0.details?.profile ?? $0.id }
        if let chosen = sessions.chosenProfile, profiles.contains(chosen) { return chosen }
        return profiles.contains("default") ? "default" : profiles.first ?? "default"
    }

    /// Each Bot keeps its own unsent words, quotes and files: the box takes those left with `bot`.
    public func chooseSessionBot(_ bot: Contact) {
        // The message starting a session now is on its way to the Bot it was written for.
        if let draft = threads[SessionRef.newID], draft.phase == .loading { return }
        let profile = bot.details?.profile ?? bot.id
        settleNewSessionDraft()
        sessions.keepNewSessionOpen()
        sessions.chosenProfile = profile
        defaults.set(profile, forKey: Self.sessionProfileKey)
        settleNewSessionDraft()
        threads[SessionRef.newID]?.profile = profile
    }

    /// Where a Bot's unsent New Session waits while another Bot is chosen. Not a session's ID, so
    /// nothing lists or opens it.
    static func newSessionDraftID(_ profile: String) -> Contact.ID { "newSession:" + profile }

    /// Whether you left words for a new session with `bot`, which isn't the one chosen now.
    public func hasNewSessionDraft(with bot: Contact) -> Bool {
        let shelf = Self.newSessionDraftID(bot.details?.profile ?? bot.id)
        return drafts[shelf].nonBlank != nil || !drafts[quotes: shelf].isEmpty
            || !newSessionFiles(for: bot.details?.profile ?? bot.id).isEmpty
    }

    /// The files waiting in New Session for one Bot. Kept by Bot rather than moved about, so one
    /// still being read when you choose another Bot joins the ones it was added with.
    public func newSessionFiles(for profile: String) -> [Attachment] {
        sessions.newSessionFiles[profile] ?? []
    }

    public func setNewSessionFiles(_ files: [Attachment], for profile: String) {
        sessions.newSessionFiles[profile] = files.isEmpty ? nil : files
    }

    /// Puts New Session's words away with the Bot they were written for when it's now with another:
    /// you chose one, the Bot is gone, or this gateway's drafts came back to a different choice.
    public func settleNewSessionDraft() {
        guard contacts.contains(where: { $0.kind == .agent }), threads[SessionRef.newID]?.phase != .loading
        else { return }
        let now = newSessionProfile
        if let owner = sessionMarks.draftBot { swapNewSessionDraft(from: owner, to: now) }
        sessionMarks.draftBot = now
        threads[SessionRef.newID]?.profile = now
    }

    /// A Bot renamed on the gateway keeps what waits for it in New Session, and stays the one chosen.
    func moveNewSessionDraft(from old: String, to new: String) {
        guard old != new else { return }
        drafts.move(from: Self.newSessionDraftID(old), to: Self.newSessionDraftID(new))
        if let files = sessions.newSessionFiles.removeValue(forKey: old) {
            sessions.newSessionFiles[new, default: []] += files
        }
        if let settings = sessions.startSettings.removeValue(forKey: old) {
            settings.profile = new
            sessions.startSettings[new] = settings
        }
        if sessionMarks.draftBot == old { sessionMarks.draftBot = new }
        if sessions.chosenProfile == old {
            sessions.chosenProfile = new
            defaults.set(new, forKey: Self.sessionProfileKey)
        }
        if threads[SessionRef.newID]?.profile == old { threads[SessionRef.newID]?.profile = new }
    }

    private func swapNewSessionDraft(from old: String, to new: String) {
        guard old != new else { return }
        let box = SessionRef.newID
        let shelf = Self.newSessionDraftID(old)
        let next = Self.newSessionDraftID(new)
        // A Bot that was off the gateway for a while can have words waiting already: both are kept.
        let words = [drafts[shelf], drafts[box]].compactMap(\.nonBlank)
        drafts[shelf] = words.count == 1 ? words[0] : words.joined(separator: "\n\n")
        drafts[quotes: shelf] += drafts[quotes: box]
        drafts[box] = drafts[next]
        drafts[quotes: box] = drafts[quotes: next]
        drafts[next] = ""
        drafts[quotes: next] = []
        drafts.save()
    }

    var sessionStart: SessionStart {
        SessionStart(
            isAvailable: { [weak self] in self?.link.isOnline == true },
            send: { [weak self] text, files in await self?.startSession(text, files: files) ?? false })
    }

    /// Makes a session for New Session's first message, opens it and sends the message there. One
    /// that couldn't be made leaves the message in the box, says why, and makes no row.
    private func startSession(_ text: String, files: [Attachment]) async -> Bool {
        guard let draft = threads[SessionRef.newID], draft.phase == .ready else { return false }
        let box = SessionRef.newID
        // The box emptied as it sent. Kept here until the session has it, even if the app quits.
        if files.isEmpty {
            let newer = drafts[box]
            drafts[box] = newer.nonBlank == nil ? text : text + "\n\n" + newer
        }
        let profile = newSessionProfile
        // A voice note takes a while to become words, and the Bot can change meanwhile.
        let isForAnother = sessions.newSessionFiles.contains { bot, waiting in
            bot != profile && waiting.contains { file in files.contains { $0.id == file.id } }
        }
        if isForAnother || (sessionMarks.draftBot ?? profile) != profile {
            settleNewSessionDraft()
            draft.state.addNotice(
                String(localized: "That message wasn't sent, as the Bot changed. It's kept with the Bot it was for."))
            return false
        }
        let words = drafts[box]
        let quotes = drafts[quotes: box]
        let settings = sessions.startSettings[profile]
        let choice = settings?.choice
        draft.showNewSession(starting: true)
        let thread: ChatThread
        do {
            thread = try await makeSession(startingWith: text, on: profile)
        } catch {
            draft.showNewSession(starting: false)
            draft.state.addNotice(String(localized: "Couldn't start the session: \(Self.describe(error))"))
            return false
        }
        // The model you picked goes on it before the message does. The words stay in New Session's box
        // until then, so quitting or changing gateway meanwhile keeps them.
        var problem: String?
        if let settings, let choice, !choice.isEmpty {
            problem = await apply(choice, from: settings, to: thread)
            // Another gateway's drafts are in the box by now.
            guard threads[box] === draft, threads[thread.contactID] === thread else { return false }
            settings.reset()
            // You opened it from the list and wrote there first.
            if problem == nil, thread.lastSent != nil {
                problem = String(localized: "You've written in this session meanwhile.")
            }
        }
        // What you added while it started goes on in the session's own box.
        let waiting = drafts[box]
        // With files, the message has the box's words among others: a quote's, a voice note's.
        let sent = files.isEmpty ? text : words
        if waiting.hasPrefix(sent), text.contains(sent.trimmingCharacters(in: .whitespacesAndNewlines)) {
            drafts[box] = ""
            let added = waiting.dropFirst(sent.count).trimmingCharacters(in: .whitespacesAndNewlines)
            if !added.isEmpty {
                let own = drafts[thread.contactID]
                drafts[thread.contactID] = own.nonBlank == nil ? added : own + "\n\n" + added
            }
            if !files.isEmpty { drafts[quotes: box].removeAll(where: quotes.contains) }
        }
        // Out of New Session before they go up, which can take a while: it's another draft by then.
        let addedFiles = newSessionFiles(for: profile).filter { file in !files.contains { $0.id == file.id } }
        setNewSessionFiles([], for: profile)
        thread.returnedAttachments += addedFiles
        draft.replaceTranscript(with: [])
        draft.showNewSession(starting: false)
        // Unless you've gone to another session meanwhile.
        if sessions.selectedID == SessionRef.newID { sessions.selectedID = thread.contactID }
        if let problem {
            thread.state.addNotice(
                String(localized: "\(problem) Your message wasn't sent. It's in the message box."))
        }
        let isSent = problem == nil ? await thread.send(text, attachments: files) : false
        guard isSent else {
            // The session is there, so what didn't go waits in its own box, not New Session's.
            let newer = drafts[thread.contactID]
            drafts[thread.contactID] = newer.nonBlank == nil ? text : text + "\n\n" + newer
            thread.returnedAttachments += files
            return false
        }
        return true
    }

    private func makeSession(startingWith text: String, on profile: String) async throws -> ChatThread {
        let title = text.split(whereSeparator: \.isNewline).first.map { String($0.prefix(80)) }
        #if DEBUG
            if isDemo { return try showDemoSession(on: profile, title: title) }
        #endif
        // The same request until one is answered: a retry then gets the session the first made.
        let isRetry = pendingSession?.profile == profile
        let request = pendingSession.flatMap { $0.profile == profile ? $0.request : nil } ?? UUID().uuidString
        pendingSession = (profile, request)
        let opened = try await createSession(on: profile, request: request)
        pendingSession = nil
        return try adopt(opened, on: profile, title: title, isRetry: isRetry)
    }

    private func createSession(on profile: String, request: String) async throws -> BotChat.Opened {
        guard let channel, case .online(let dialect) = link else { throw GatewayError.disconnected }
        guard dialect == .canonical else {
            throw GatewayError.rpc(
                code: 0, message: String(localized: "This Hermes is too old for sessions. Update it, then try again."))
        }
        let opened = try await BotChat.createSession(profile: profile, requestID: request, on: channel)
        // Another link, or another gateway: this one's chats aren't attached to that session.
        guard self.channel === channel else { throw GatewayError.disconnected }
        return opened
    }

    /// An empty session with `profile` for words you'll send yourself (`openBranch`). `request`: the
    /// same for each try, so one whose answer was lost isn't made twice.
    func makeSession(on profile: String, title: String, request: String, isRetry: Bool) async throws -> ChatThread {
        #if DEBUG
            if isDemo { return try showDemoSession(on: profile, title: title) }
        #endif
        let opened = try await createSession(on: profile, request: request)
        return try adopt(opened, on: profile, title: title, isRetry: isRetry)
    }

    private func adopt(
        _ opened: BotChat.Opened, on profile: String, title: String?, isRetry: Bool
    ) throws -> ChatThread {
        guard let ref = SessionRef(profile: profile, storedID: opened.storedID ?? opened.sessionID),
            !botChats(of: profile).contains(ref.storedID),
            isRetry || !sessions.rows.contains(where: { $0.id == ref.id })
        else { throw GatewayError.invalidResponse }
        sessions.add(SessionRow(ref: ref, title: title, lastActive: .now, isNew: true))
        let thread = threads[ref.id] ?? makeThread(ref.id, cached: nil)
        threads[ref.id] = thread
        if !thread.isAttached { thread.begin(with: opened) }
        return thread
    }

    // MARK: - Following the gateway

    /// Attaches the session on screen, and any that was replying or holds a message to send. The
    /// rest wait until you open them. One that failed waits for its Try Again.
    func attachSessions() {
        for (id, thread) in threads where thread.isWorkspaceSession && thread.needsOpening {
            if case .failed = thread.phase { continue }
            guard isOnScreen(id) || thread.sidebar.isRunning || !thread.outbox.isEmpty,
                let contact = sessionContact(for: id)
            else { continue }
            openThread(for: contact)
        }
    }

    /// A session is only ever resumed, never found or made, and a Bot Chat isn't one.
    func canOpen(_ contact: Contact) -> Bool {
        guard SessionRef.isSession(contact.id) else { return true }
        guard let ref = SessionRef(id: contact.id) else { return false }
        return !botChats(of: ref.profile).contains(ref.storedID)
    }

    /// `sessions.changed`: reads again only the Bots with a change outside their Bot Chat.
    func sessionListChanged(_ payload: JSONValue) {
        guard sessions.isShown else { return }
        guard let profiles = SessionsChange(payload).profiles else { return sessions.refreshSoon(nil) }
        let changed = profiles.filter { name, change in
            change.reshaped || change.sessionIDs.isEmpty || !change.sessionIDs.isSubset(of: botChats(of: name))
        }
        if !changed.isEmpty { sessions.refreshSoon(Set(changed.keys)) }
    }
}
