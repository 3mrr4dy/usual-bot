import Foundation

/// Starting a Bot Chat over, Hermes's own way: archiving it frees its "Bot Chat" name, and the next
/// open makes a new one under that name. The old one stays on the gateway and is listed in Earlier Chats.
///
/// The one write that matters is the archive, and its answer can be lost. So a start is saved before
/// it's sent (`BotHistory.starting`), the chat neither sends nor opens until the gateway has said how
/// it went, and that's asked again after each read of the Bot list, over a relaunch too.
extension AppModel {
    /// Whether a new chat with `bot` is on its way, or the gateway hasn't said yet how it went.
    public func isStartingNewChat(with bot: Contact) -> Bool {
        sessionMarks.history.starting(of: bot.details?.profile ?? bot.id) != nil
    }

    /// The chat New Chat would replace. Ask for it with the question, and give it to `startNewChat`:
    /// what you agreed to is that chat's end, not that of one that took its place meanwhile.
    public func chatToReplace(with bot: Contact) -> String? { threads[bot.id]?.storedID }

    /// Why New Chat can't start now, in words; `nil` when it can.
    public func newChatUnavailable(with bot: Contact) -> String? {
        if isDemo { return String(localized: "The demo has only one chat for each Bot.") }
        guard bot.kind == .agent, !SessionRef.isSession(bot.id), let contact = current(bot) else {
            return String(localized: "This Bot is no longer on the gateway.")
        }
        guard isSignedIn, auth != nil, case .online(let dialect) = link else {
            return String(localized: "Connect to your gateway to start a new chat.")
        }
        guard dialect == .canonical else { return Self.newChatUnsupported }
        if isStartingNewChat(with: contact) { return String(localized: "A new chat is starting.") }
        guard let thread = threads[bot.id], thread.canSend, thread.storedID != nil else {
            return String(localized: "This chat isn't open yet. Try again in a moment.")
        }
        if callsRunning > 0 { return String(localized: "End your call first.") }
        if let reason = busyReason(thread, name: contact.name) { return reason }
        // What Hermes holds for this chat would be left behind in it.
        if thread.queue.contains(where: { !$0.isHeld }) {
            return String(localized: "Messages are waiting to go. Send or remove them first.")
        }
        if thread.state.items.isEmpty, thread.hasFullHistory { return String(localized: "This chat is already new.") }
        return nil
    }

    /// Retires `chat`, the Bot's chat now, and opens a new one. Only after you've confirmed it. The
    /// draft, its quotes and what you send meanwhile stay for the new chat; pins were of the old
    /// chat's messages, so they go. Throws why when it didn't start, or when that isn't known yet.
    public func startNewChat(with bot: Contact, replacing chat: String) async throws {
        if let reason = newChatUnavailable(with: bot) { throw Self.said(reason) }
        let profile = bot.details?.profile ?? bot.id
        guard let auth, let thread = threads[bot.id], thread.storedID == chat, current(bot) != nil,
            !["", ".", ".."].contains(chat)
        else { throw Self.said(String(localized: "The chat changed meanwhile. Look at it, then try again.")) }

        let history = sessionMarks.history
        guard history.settling.insert([profile, chat]).inserted else { return }
        defer { history.settling.remove([profile, chat]) }
        // Before anything is sent, so a lost answer or a quit is looked into later.
        history.start(chat, of: profile)
        thread.isStartingOver = true

        var unclear: (any Error)?
        do {
            try await setArchived(true, chat, of: profile, auth: auth) { [weak self] in
                guard let self, self.auth === auth, link.isOnline, current(bot) != nil,
                    threads[bot.id] === thread, thread.storedID == chat
                else { throw GatewayError.disconnected }
                if let reason = busyReason(thread, name: bot.name) { throw Self.said(reason) }
            }
        } catch ArchiveFailure.refused(let error) {
            // On another gateway now: this one's start waits there, and is looked into on coming back.
            guard self.auth === auth else { throw GatewayError.disconnected }
            finishNewChat(chat, on: profile, as: .notStarted)
            throw Self.newChatError(error)
        } catch ArchiveFailure.unclear(let error) {
            unclear = error
        }

        let outcome: NewChatOutcome
        do {
            outcome = try await newChatOutcome(of: chat, on: profile, auth: auth)
        } catch {
            throw Self.said(
                String(
                    localized:
                        "Couldn't confirm that the new chat started. Usual Bot checks again when it reaches Hermes."
                ))
        }
        guard self.auth === auth else { throw GatewayError.disconnected }
        finishNewChat(chat, on: profile, as: outcome)
        switch outcome {
        case .started: return
        case .sameChat: throw Self.said(Self.newChatUnsupported)
        case .notStarted: throw unclear ?? Self.said(Self.newChatUnsupported)
        }
    }

    /// Looks into starts whose answer never came. Called after each read of the Bot list.
    func settleNewChats() async {
        guard !isDemo, link.isOnline, let auth else { return }
        let history = sessionMarks.history
        for (profile, chat) in history.allStarting {
            guard history.settling.insert([profile, chat]).inserted else { continue }
            defer { history.settling.remove([profile, chat]) }
            let outcome: NewChatOutcome
            do {
                outcome = try await newChatOutcome(of: chat, on: profile, auth: auth)
            } catch {
                guard self.auth === auth else { return }
                guard Self.isFinal(error) else { continue }
                // It won't ever say: the chat opens as usual, and shows what's wrong if something is.
                outcome = .notStarted
            }
            guard self.auth === auth else { return }
            finishNewChat(chat, on: profile, as: outcome)
        }
    }

    // MARK: - Opening

    /// Whether `contact`'s chat can open as it is. Not while a start is unsettled, as it may be over
    /// already; and one that is over gives way to the Bot's new chat instead of catching up.
    func opensAsIs(_ contact: Contact) -> Bool {
        guard contact.kind == .agent, !SessionRef.isSession(contact.id) else { return true }
        if isStartingNewChat(with: contact) { return false }
        guard let thread = threads[contact.id], thread.needsOpening, let last = thread.lastSessionID,
            sessionMarks.history.isEarlier(last, of: contact.details?.profile ?? contact.id)
        else { return true }
        startOver(contact)
        return false
    }

    /// The Bot list, or a copy kept from before, can still name a chat that was started over: it's
    /// then the one open now, or none yet, so the Bot's chat is found by its name.
    func withoutRetiredChat(_ contact: Contact) -> Contact {
        guard contact.kind == .agent, let chat = contact.chatID else { return contact }
        let history = sessionMarks.history
        let profile = contact.details?.profile ?? contact.id
        guard history.isEarlier(chat, of: profile) else { return contact }
        var contact = contact
        contact.chatID = threads[contact.id]?.storedID.flatMap { history.isEarlier($0, of: profile) ? nil : $0 }
        return contact
    }

    /// A Bot Chat attached as `chat`. Found by its name, one listed as earlier is the Bot's again:
    /// Hermes can put one back.
    func openedBotChat(_ chat: String, of id: Contact.ID) {
        guard let index = contacts.firstIndex(where: { $0.id == id && $0.kind == .agent }) else { return }
        sessionMarks.history.isCurrentAgain(chat, of: contacts[index].details?.profile ?? id)
        if contacts[index].chatID == nil { contacts[index].chatID = chat }
    }

    // MARK: - Parts

    private enum NewChatOutcome {
        case started(EarlierBotChat)
        /// Hermes archived the chat but kept its name, so it would open again: it's out of the
        /// archive, as it was.
        case sameChat
        case notStarted
    }

    private enum ArchiveFailure: Error {
        /// Nothing changed on the gateway.
        case refused(any Error)
        /// It may have changed.
        case unclear(any Error)
    }

    private static var newChatUnsupported: String {
        String(localized: "This gateway can't start a new chat. Update Hermes, then try again.")
    }

    /// `bot` as listed now, while it's still the same profile.
    private func current(_ bot: Contact) -> Contact? {
        contacts.first {
            $0.id == bot.id && $0.kind == .agent
                && ($0.details?.profile ?? $0.id) == (bot.details?.profile ?? bot.id)
        }
    }

    private func busyReason(_ thread: ChatThread, name: String) -> String? {
        if thread.activity == .needsYou { return String(localized: "\(name) is waiting for you. Answer it first.") }
        guard !thread.isAtWork else {
            return String(localized: "\(name) is still working. Start a new chat once it's done, or stop it.")
        }
        return nil
    }

    private func finishNewChat(_ chat: String, on profile: String, as outcome: NewChatOutcome) {
        let history = sessionMarks.history
        // By now the Bot may have another name.
        guard history.starting(of: profile) == chat else { return }
        let contact = (contacts + hiddenBots).first {
            $0.kind == .agent && ($0.details?.profile ?? $0.id) == profile
        }
        if case .started(let earlier) = outcome {
            history.retire(earlier, of: profile)
            if let contact { startOver(contact) }
            return
        }
        history.stopStarting(chat, of: profile)
        guard let contact else { return }
        if let thread = threads[contact.id] {
            thread.isStartingOver = false
            thread.flushOutbox()
            openThread(for: contact)
        }
    }

    /// Puts a new chat in place of the one that's over, rather than emptying it: whatever is still
    /// under way for the old one ends there and can't show up in the new one.
    private func startOver(_ contact: Contact) {
        let id = contact.id
        if let index = contacts.firstIndex(where: { $0.id == id }) { contacts[index].chatID = nil }
        drafts[pins: id] = []
        guard let old = threads[id] else { return }
        // Takes what waits to send from the drafts, where the old one kept it.
        let new = makeThread(id, cached: nil)
        new.takeOver(from: old)
        old.isReplaced = true
        new.released = old.release()
        threads[id] = new
        var contact = contact
        contact.chatID = nil
        openThread(for: contact)
    }

    // MARK: - The gateway

    private static func path(_ chat: String) -> String { "/api/sessions/\(GatewayRoutines.escape(chat))" }

    /// How a start went, as the chat's own record says.
    private func newChatOutcome(
        of chat: String, on profile: String, auth: AuthSession
    ) async throws -> NewChatOutcome {
        let record = try await auth.json(
            JSONValue.self, path: Self.path(chat) + "?profile=\(GatewayRoutines.escape(profile))")
        guard self.auth === auth, sessionMarks.history.starting(of: profile) == chat else {
            throw GatewayError.disconnected
        }
        if let owner = record["profile"]?.stringValue, owner != profile { throw GatewayError.invalidResponse }
        if let earlier = EarlierBotChat(retired: record, id: chat, seen: .now) { return .started(earlier) }
        guard EarlierBotChat.isArchived(record) else { return .notStarted }
        // Only undo the archive when the gateway kept this Bot Chat's reserved title.
        guard record["title"]?.stringValue == BotChat.title else { throw GatewayError.invalidResponse }
        try await setArchived(false, chat, of: profile, auth: auth) { [weak self] in
            guard let self, self.auth === auth, sessionMarks.history.starting(of: profile) == chat
            else { throw GatewayError.disconnected }
        }
        return .sameChat
    }

    /// Hermes's own Archive: `PATCH /api/sessions/{id}` at the chat's current revision, so a message
    /// that came in meanwhile stops it. That's looked at once more: marking a chat read moves the
    /// revision too. `check` runs right before each write and throws to call it off.
    private func setArchived(
        _ archived: Bool, _ chat: String, of profile: String, auth: AuthSession, check: @MainActor () throws -> Void
    ) async throws {
        let path = Self.path(chat)
        for attempt in 0..<2 {
            let revision: Int
            do {
                try check()
                let snapshot = try await auth.json(
                    JSONValue.self, path: path + "/mutation-snapshot?profile=\(GatewayRoutines.escape(profile))")
                if let owner = snapshot["profile"]?.stringValue, owner != profile {
                    throw GatewayError.invalidResponse
                }
                guard let known = snapshot["runtime_revision"]?.intValue else { throw GatewayError.invalidResponse }
                revision = known
                try check()
            } catch {
                throw ArchiveFailure.refused(error)
            }
            let body: JSONValue = [
                "archived": .bool(archived), "request_id": .string(UUID().uuidString.lowercased()),
                "expected_revision": .number(Double(revision)), "profile": .string(profile),
            ]
            do {
                _ = try await auth.json(JSONValue.self, path: path, method: "PATCH", body: body)
                return
            } catch GatewayError.http(status: let status, let message) where (400..<500).contains(status) {
                if status == 409, message?.contains("revision_conflict") == true, attempt == 0 { continue }
                // A request that timed out on the way may still have been taken.
                let error = GatewayError.http(status: status, message: message)
                throw status == 408 ? ArchiveFailure.unclear(error) : ArchiveFailure.refused(error)
            } catch {
                throw ArchiveFailure.unclear(error)
            }
        }
    }

    /// The gateway answered, and would answer the same again.
    private static func isFinal(_ error: any Error) -> Bool {
        var error = error
        if case .refused(let reason)? = error as? ArchiveFailure { error = reason }
        guard case .http(let status, _)? = error as? GatewayError else { return false }
        return [400, 404, 405, 410, 422].contains(status)
    }

    private static func newChatError(_ error: any Error) -> any Error {
        guard case GatewayError.http(let status, let message) = error else { return error }
        switch status {
        case 404 where message?.lowercased().contains("not_found") == true
            || message?.lowercased().contains("session not found") == true:
            return said(String(localized: "The gateway no longer has this chat. Reconnect, then try again."))
        case 400, 404, 405, 422: return said(newChatUnsupported)
        case 409: return said(String(localized: "The chat changed meanwhile. Look at it, then try again."))
        default: return error
        }
    }
}
