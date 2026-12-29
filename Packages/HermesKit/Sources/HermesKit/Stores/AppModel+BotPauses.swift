import Foundation

extension AppModel {
    /// The paused Bots of the gateway in use; `nil` while you're signed out. Kept by the gateway's
    /// address, so a pause the gateway has no copy of is still known after you sign in again.
    public var botPauses: BotPauses? {
        guard isSignedIn, let gateway = activeGateway else { return nil }
        return pauses(of: gateway)
    }

    /// Why Pause and Resume can't be used now.
    public var pausingUnavailable: String? {
        if isDemo || (link.isOnline && channel != nil) { return nil }
        return String(localized: "Connect to your gateway to pause or resume.")
    }

    /// The profile a Bot's pause is kept under; `nil` for a chat that isn't a Bot's own.
    public func pauseProfile(of contact: Contact) -> String? {
        contact.kind == .agent ? contact.details?.profile ?? contact.id : nil
    }

    /// Turns off the Bot's routines that are on, and stops what its open chat is doing. It goes on
    /// if the view that asked closes.
    public func pauseBot(_ contact: Contact) async {
        await change(contact) { pauses, work in
            await pauses.pause(work) { [weak self] in self?.stopWork(of: contact) }
        }
    }

    /// Turns back on the routines the pause turned off, and no others.
    public func resumeBot(_ contact: Contact) async {
        await change(contact) { pauses, work in await pauses.resume(work) }
    }

    /// Tries again to turn off a paused Bot's routines that stayed on.
    public func retryPause(_ contact: Contact) async {
        await change(contact) { pauses, work in await pauses.settle(work) }
    }

    /// Reads what other devices paused or resumed, at most once a minute on one connection, and
    /// every few minutes finishes what was left undone.
    public func syncBotPauses() async {
        guard !isDemo, link.isOnline, let channel, let pauses = botPauses else { return }
        let sentAt = Date.now
        if pauses.syncedChannel != ObjectIdentifier(channel) {
            pauses.syncedChannel = ObjectIdentifier(channel)
            pauses.lastSync = nil
            pauses.lastSettle = nil
        }
        if let last = pauses.lastSync, sentAt.timeIntervalSince(last) < 60 { return }
        pauses.lastSync = sentAt
        // Its own task, so closing the chat that asked doesn't cut a change short.
        await Task {
            guard let read = try? await GatewayPauseCopies(channel: channel).all(), self.channel === channel else {
                pauses.lastSync = nil
                return
            }
            pauses.adopt(read.copies, profiles: read.profiles, sentAt: sentAt)
            if let last = pauses.lastSettle, sentAt.timeIntervalSince(last) < 5 * 60 { return }
            pauses.lastSettle = sentAt
            for contact in contacts + hiddenBots {
                guard let profile = pauseProfile(of: contact), pauses.paused[profile] != nil,
                    self.channel === channel
                else { continue }
                await pauses.settle(pauseWork(for: contact, profile: profile))
            }
        }.value
    }

    /// Forgets a gateway's pauses as you sign out of it, but for those only this device knows of:
    /// without them, nothing could turn those routines back on.
    public func forgetCopiedPauses(of gateway: SavedGateway) {
        pauses(of: gateway).forgetCopied()
    }

    private func pauses(of gateway: SavedGateway) -> BotPauses {
        BotPauseShelf.pauses(for: gateway.address.baseURL.absoluteString, defaults: defaults, isKept: !isDemo)
    }

    private func change(
        _ contact: Contact, _ body: @escaping @MainActor (BotPauses, BotPauses.Work) async -> Void
    ) async {
        guard let pauses = botPauses, let profile = pauseProfile(of: contact) else { return }
        if let reason = pausingUnavailable { return pauses.note(reason, on: profile) }
        let work = pauseWork(for: contact, profile: profile)
        await Task {
            await body(pauses, work)
            if work.isCurrent() { await routines(for: contact).refresh() }
        }.value
    }

    private func pauseWork(for contact: Contact, profile: String) -> BotPauses.Work {
        let channel = self.channel
        let gateway = activeGateway?.id
        var copies: (any BotPauseCopies)?
        if !isDemo, let channel { copies = GatewayPauseCopies(channel: channel) }
        return BotPauses.Work(
            profile: profile, name: contact.name, backend: routines(for: contact).backend, copies: copies,
            isCurrent: { [weak self] in
                guard let self, isSignedIn, activeGateway?.id == gateway else { return false }
                return isDemo || (link.isOnline && self.channel === channel)
            })
    }

    /// Stops the goal, reply, helpers and commands of the Bot's open chat.
    private func stopWork(of contact: Contact) {
        guard let thread = threads[contact.id] else { return }
        if thread.goal?.status == .active {
            thread.stopGoal()
        } else if thread.state.isRunning {
            thread.stop()
        }
        for helper in thread.state.live.helpers where helper.isRunning { thread.stopHelper(helper.id) }
        for process in thread.runningProcesses { thread.stopProcess(process.id) }
    }
}
