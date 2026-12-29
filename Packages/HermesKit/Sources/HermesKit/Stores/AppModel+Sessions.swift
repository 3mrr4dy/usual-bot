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
            details: bot?.details ?? AgentDetails(profile: profile), picture: bot?.picture)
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

    private func botChats(of profile: String) -> Set<String> {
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

    public func chooseSessionBot(_ bot: Contact) {
        let profile = bot.details?.profile ?? bot.id
        sessions.keepNewSessionOpen()
        sessions.chosenProfile = profile
        defaults.set(profile, forKey: Self.sessionProfileKey)
        threads[SessionRef.newID]?.profile = profile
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
        // The box emptied as it sent. Kept here until the session has it, even if the app quits.
        if files.isEmpty, drafts[SessionRef.newID].isEmpty { drafts[SessionRef.newID] = text }
        draft.showNewSession(starting: true)
        let thread: ChatThread
        do {
            thread = try await makeSession(startingWith: text)
        } catch {
            draft.showNewSession(starting: false)
            draft.state.addNotice(String(localized: "Couldn't start the session: \(Self.describe(error))"))
            return false
        }
        // What you added while it started goes on in the session's own box.
        let waiting = drafts[SessionRef.newID]
        if files.isEmpty, waiting.hasPrefix(text) {
            drafts[SessionRef.newID] = ""
            let added = waiting.dropFirst(text.count).trimmingCharacters(in: .whitespacesAndNewlines)
            if !added.isEmpty { drafts[thread.contactID] = added }
        }
        draft.replaceTranscript(with: [])
        draft.showNewSession(starting: false)
        // Unless you've gone to another session meanwhile.
        if sessions.selectedID == SessionRef.newID { sessions.selectedID = thread.contactID }
        guard await thread.send(text, attachments: files) else {
            // The session is there, so what didn't go waits in its own box, not New Session's.
            drafts[thread.contactID] = text
            thread.returnedAttachments = files
            drafts[SessionRef.newID] = ""
            return false
        }
        return true
    }

    private func makeSession(startingWith text: String) async throws -> ChatThread {
        let profile = newSessionProfile
        let title = text.split(whereSeparator: \.isNewline).first.map { String($0.prefix(80)) }
        #if DEBUG
            if isDemo { return try showDemoSession(on: profile, title: title) }
        #endif
        guard let channel, case .online(let dialect) = link else { throw GatewayError.disconnected }
        guard dialect == .canonical else {
            throw GatewayError.rpc(
                code: 0, message: String(localized: "This Hermes is too old for sessions. Update it, then try again."))
        }
        // The same request until one is answered: a retry then gets the session the first made.
        let isRetry = pendingSession?.profile == profile
        let request = pendingSession.flatMap { $0.profile == profile ? $0.request : nil } ?? UUID().uuidString
        pendingSession = (profile, request)
        let opened = try await BotChat.createSession(profile: profile, requestID: request, on: channel)
        // Another link, or another gateway: this one's chats aren't attached to that session.
        guard self.channel === channel else { throw GatewayError.disconnected }
        pendingSession = nil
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
