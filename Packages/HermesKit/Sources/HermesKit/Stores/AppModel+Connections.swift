import Foundation
import Observation

extension AppModel {
    /// The Bots whose connections can be looked after, by name.
    public var connectionBots: [Contact] {
        contacts.filter { $0.kind == .agent }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    /// Asks the main Bot to add a hub skill, as a message you read before sending: it reads the
    /// skill first, which the hub's own install doesn't.
    public func askToAdd(_ skill: HubSkill, to contact: Contact) {
        askHermes(prepared: Self.addRequest(skill, bot: contact.name, profile: contact.details?.profile ?? contact.id))
    }

    nonisolated static func addRequest(_ skill: HubSkill, bot: String, profile: String) -> String {
        let identifier = skill.identifier.map { " (\($0))" } ?? ""
        return String(
            localized:
                """
                Add the skill “\(skill.name)”\(identifier) from the Hermes skills hub to \(bot) \
                (profile “\(profile)”). Read it first, and tell me where it’s from, what it does and anything risky in it.
                """)
    }

    fileprivate func makeConnections(for contact: Contact) -> BotConnections {
        let profile = contact.details?.profile ?? contact.id
        let id = contact.id
        return BotConnections(
            id: id, apps: apps(for: contact), connectors: connectors(for: contact), skills: skills(for: contact),
            plugins: InstalledPluginList(profile: profile, channel: { [weak self] in self?.channel }),
            hub: SkillHub(
                profile: profile, auth: { [weak self] in self?.auth }, channel: { [weak self] in self?.channel }),
            tools: BotToolList(
                profile: profile, channel: { [weak self] in self?.channel },
                sessionID: { [weak self] in self?.threads[id]?.sessionID }))
    }
}

/// The Connections hub's lists, one set for each Bot of the gateway it was made for. Another
/// gateway gets a new store.
@MainActor
@Observable
public final class ConnectionsStore {
    private let model: AppModel
    public private(set) var isLoadingAll = false
    @ObservationIgnored private var loading: Task<Void, Never>?
    @ObservationIgnored private var kept: [Contact.ID: BotConnections] = [:]
    @ObservationIgnored private var queue: [BotConnections] = []

    public init(model: AppModel) {
        self.model = model
    }

    public var bots: [Contact] { model.connectionBots }

    public func connections(for contact: Contact) -> BotConnections {
        // A Bot removed and made again under the same name has new lists.
        if let known = kept[contact.id], known.apps === model.apps(for: contact) { return known }
        let made = model.makeConnections(for: contact)
        kept[contact.id] = made
        return made
    }

    /// Every Bot's apps and accounts, three Bots at a time: each asks the gateway four things.
    public func refreshAll() async {
        if let loading {
            await loading.value
            // One begun before the gateway came back can end with nothing read.
            let isShort = bots.contains { bot in
                let connections = connections(for: bot)
                return connections.isLoading || connections.failure != nil
            }
            guard isShort, !Task.isCancelled, self.loading == nil else { return }
        }
        isLoadingAll = true
        queue = bots.map { connections(for: $0) }
        let task = Task {
            async let first: Void = work()
            async let second: Void = work()
            async let third: Void = work()
            _ = await (first, second, third)
            isLoadingAll = false
            loading = nil
        }
        loading = task
        await task.value
    }

    private func work() async {
        while !queue.isEmpty {
            await queue.removeFirst().refreshApps()
        }
    }

    /// Connections across every Bot that need you, or that match.
    public struct Match: Identifiable {
        public let bot: Contact
        public let app: ConnectedApp
        public var id: String { "\(bot.id)|\(app.id)" }
    }

    public var attention: [Match] {
        bots.flatMap { bot in
            let connections = connections(for: bot)
            return connections.connected.filter { connections.needsAttention($0) }.map { Match(bot: bot, app: $0) }
        }
    }

    public func matches(_ query: String, keywords: (String) -> String = { _ in "" }) -> [Match] {
        let words = BotConnections.words(query)
        guard !words.isEmpty else { return [] }
        return bots.flatMap { bot in
            connections(for: bot).connected
                .filter { BotConnections.holds("\($0.words) \(bot.name) \(keywords($0.title))", words) }
                .map { Match(bot: bot, app: $0) }
        }
    }

    public func bots(matching query: String) -> [Contact] {
        let words = BotConnections.words(query)
        return words.isEmpty ? [] : bots.filter { BotConnections.holds($0.name, words) }
    }
}
