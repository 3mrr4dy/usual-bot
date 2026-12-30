import Foundation
import Observation

/// A model as a session is switched to it.
public struct StartModel: Hashable, Sendable {
    public let name: String
    public let provider: String

    public init(name: String, provider: String) {
        self.name = name
        self.provider = provider
    }
}

/// What can be said, or picked, about how hard a model thinks. Never a level the gateway didn't name.
public enum StartThinking: Equatable, Sendable {
    /// The model doesn't think, or its provider isn't in the catalog: nothing to say.
    case none
    /// It may think, but the gateway names no level to pick.
    case managed
    /// It takes the one level.
    case fixed(ReasoningLevel)
    case choice([ReasoningLevel])
}

/// A provider in the catalog (`model.options`), as New Session and iPhone's chats offer it: only what
/// the gateway declares, as on the web (`parseChatModelProvider` in `chatModel.ts`). `ModelProvider`
/// takes a silent catalog to mean every level, as Hermes's own menu does.
public struct StartProvider: Identifiable, Equatable, Sendable {
    public let slug: String
    public let name: String
    /// The provider's shortlist first, when it has one, then the rest.
    public let models: [String]
    private var declared: [String: [ReasoningLevel]] = [:]
    private var withoutReasoning: Set<String> = []
    private var defaults: [String: ReasoningLevel] = [:]
    private var labels: [String: [ReasoningLevel: String]] = [:]

    public var id: String { slug }

    public func thinking(of model: String) -> StartThinking {
        let key = key(for: model)
        if withoutReasoning.contains(key) { return .none }
        let levels = declared[key] ?? []
        return levels.isEmpty ? .managed : levels.count == 1 ? .fixed(levels[0]) : .choice(levels)
    }

    func levels(for model: String) -> [ReasoningLevel] {
        switch thinking(of: model) {
        case .none, .managed: []
        case .fixed(let level): [level]
        case .choice(let levels): levels
        }
    }

    /// The level the model runs at when none is set, when the catalog says.
    func defaultLevel(of model: String) -> ReasoningLevel? { defaults[key(for: model)] }

    /// The provider's own word for a level.
    func label(of level: ReasoningLevel, for model: String) -> String? { labels[key(for: model)]?[level] }

    /// A model can be asked for with its provider in front, which the catalog leaves out.
    private func key(for model: String) -> String {
        guard !models.contains(model), declared[model] == nil, model.hasPrefix(slug + "/") else { return model }
        return String(model.dropFirst(slug.count + 1))
    }

    init?(row: JSONValue) {
        guard let slug = row["slug"]?.stringValue?.nonBlank else { return nil }
        self.slug = slug
        name = row["name"]?.stringValue?.nonBlank ?? slug
        var capabilities: [String: JSONValue] = [:]
        if case .object(let entries)? = row["capabilities"] { capabilities = entries }
        var seen: Set<String> = []
        models = (Self.names(row["featured_models"]) + Self.names(row["models"])).filter { model in
            capabilities[model]?["chat_model"]?.boolValue != false && !Self.embeds(model)
                && seen.insert(model).inserted
        }
        if models.isEmpty { return nil }
        for (model, entry) in capabilities { read(entry, of: model) }
    }

    private mutating func read(_ entry: JSONValue, of model: String) {
        let reasoning = entry["reasoning"]
        if reasoning?.boolValue == false || reasoning?["supported"]?.boolValue == false {
            withoutReasoning.insert(model)
            return
        }
        let listed =
            entry["reasoning_efforts"] ?? entry["supported_efforts"] ?? reasoning?["effort"]
            ?? reasoning?["supported_efforts"]
        var options: [JSONValue] = []
        if case .array(let entries)? = listed { options = entries }
        var levels: Set<ReasoningLevel> = []
        for option in options {
            guard let level = Self.level(option.stringValue ?? (option["id"] ?? option["value"])?.stringValue)
            else { continue }
            // "On" is a model's only when it names no level.
            if level == .enabled { continue }
            levels.insert(level)
            let label = (option["label"] ?? option["name"] ?? entry["reasoning_labels"]?[level.rawValue])?.stringValue
            if let label = label?.nonBlank, label.count <= 48 { labels[model, default: [:]][level] = label }
        }
        // Off isn't a level of the model's: it's offered beside them, unless the model always thinks.
        levels.remove(.off)
        if entry["persistent_reasoning"]?.boolValue == true { levels.insert(.persistent) }
        let toggle = (entry["can_disable_reasoning"] ?? reasoning?["toggle"])?.boolValue
        if levels.isEmpty, toggle == true { levels.insert(.enabled) }
        guard !levels.isEmpty else { return }
        let alwaysThinks = toggle == false || reasoning?["mandatory"]?.boolValue == true
        if !alwaysThinks { levels.insert(.off) }
        declared[model] = ReasoningLevel.ladder.filter(levels.contains)
        let standard = Self.level((entry["reasoning_default"] ?? reasoning?["default"]?["value"])?.stringValue)
        if let standard, levels.contains(standard) { defaults[model] = standard }
    }

    private static func level(_ word: String?) -> ReasoningLevel? {
        word.flatMap { ReasoningLevel(rawValue: $0.trimmingCharacters(in: .whitespaces).lowercased()) }
    }

    /// Model IDs are plain strings on current gateways and `{id, name}` objects on older ones.
    private static func names(_ value: JSONValue?) -> [String] {
        guard case .array(let entries)? = value else { return [] }
        return entries.compactMap { ($0.stringValue ?? $0["id"]?.stringValue)?.nonBlank }
    }

    /// `text-embedding-3-small`: no chat runs on it.
    private static func embeds(_ model: String) -> Bool {
        model.lowercased().split { $0 == "-" || $0 == "/" }.contains { $0 == "embedding" || $0 == "embeddings" }
    }

    /// From a provider made here rather than read from a gateway, as the demo's are.
    init(_ provider: ModelProvider) {
        slug = provider.slug
        name = provider.name
        models = provider.models
        withoutReasoning = provider.withoutReasoning
        for model in provider.declaredLevels.keys { declared[model] = provider.levels(for: model) }
    }
}

/// The model and thinking level picked for a session that hasn't started, one for each Bot's
/// profile (`startSettings.ts` on the web). They're read from the gateway's catalog for that
/// profile, and put on the session once it's made, before its first message. Nothing here changes
/// a Bot's defaults.
@MainActor
@Observable
public final class StartSettings {
    /// What was picked. Either half is `nil` when it's left to the Bot.
    struct Choice: Equatable {
        var model: StartModel?
        var reasoning: ReasoningLevel?

        var isEmpty: Bool { model == nil && reasoning == nil }
    }

    /// The gateway wants a yes before it puts the session on a pricier model.
    public struct Confirmation: Equatable {
        public let model: String
        public let message: String
    }

    @ObservationIgnored var profile: String
    public private(set) var providers: [StartProvider] = []
    /// What the Bot starts sessions on, as the gateway says.
    public private(set) var standard: StartModel?
    private(set) var choice = Choice()
    public private(set) var isLoading = false
    /// Why the catalog couldn't be read. What was read before stays.
    public private(set) var problem: String?
    public private(set) var confirming: Confirmation?

    @ObservationIgnored private var answer: CheckedContinuation<Bool, Never>?
    @ObservationIgnored private var reads = 0
    @ObservationIgnored private let channel: @MainActor () -> JSONRPCChannel?

    init(profile: String, channel: @escaping @MainActor () -> JSONRPCChannel?) {
        self.profile = profile
        self.channel = channel
    }

    // MARK: - What the session will run on

    /// `nil` until the gateway has said.
    public var model: StartModel? { choice.model ?? standard }
    public var isPicked: Bool { !choice.isEmpty }
    /// The level picked; `nil` leaves it to the Bot.
    public var reasoning: ReasoningLevel? { choice.reasoning }

    private var provider: StartProvider? {
        model.flatMap { model in providers.first { $0.slug == model.provider } }
    }

    public var thinking: StartThinking {
        guard let model, let provider else { return .none }
        return provider.thinking(of: model.name)
    }

    /// The model's own level when none is set, when the catalog says. The Bot can have another saved,
    /// which `model.options` doesn't tell.
    public var recommended: ReasoningLevel? {
        model.flatMap { provider?.defaultLevel(of: $0.name) }
    }

    /// The provider's own word for a level.
    public func label(of level: ReasoningLevel) -> String? {
        model.flatMap { provider?.label(of: level, for: $0.name) }
    }

    // MARK: - Picking

    public func setModel(_ model: StartModel) {
        let levels = providers.first { $0.slug == model.provider }?.levels(for: model.name) ?? []
        choice = Choice(
            model: model == standard ? nil : model,
            // A level the new model doesn't take goes to the nearest one it does, as in an open session.
            reasoning: levels.isEmpty ? nil : choice.reasoning?.nearest(in: levels))
    }

    public func setReasoning(_ level: ReasoningLevel) {
        guard case .choice(let levels) = thinking, levels.contains(level) else { return }
        choice.reasoning = level
    }

    /// Back to the Bot's own model and level.
    public func reset() {
        if isPicked { choice = Choice() }
    }

    // MARK: - Reading

    /// Reads the profile's catalog. What was read, and picked, stays when the gateway can't answer.
    public func load() async {
        guard let channel = channel() else {
            if providers.isEmpty {
                problem = String(localized: "Not connected to the gateway. Try again once it's back.")
            }
            return
        }
        reads += 1
        let read = reads
        isLoading = true
        do {
            let result = try await channel.call(
                "model.options", params: ["profile": .string(profile)], timeout: .seconds(20))
            guard read == reads else { return }
            isLoading = false
            guard self.channel() === channel else { return }
            guard case .array(let rows)? = result["providers"] else { throw GatewayError.invalidResponse }
            providers = rows.compactMap(StartProvider.init(row:))
            standard = result["model"]?.stringValue?.nonBlank.map {
                StartModel(name: $0, provider: result["provider"]?.stringValue ?? "")
            }
            // Picked before, and the Bot's own by now.
            if choice.model != nil, choice.model == standard { choice.model = nil }
            problem = standard == nil ? String(localized: "Hermes didn't say which model this Bot uses.") : nil
        } catch {
            guard read == reads else { return }
            isLoading = false
            problem = AppModel.describe(error)
        }
    }

    #if DEBUG
        func showDemo(_ providers: [ModelProvider], standard: StartModel) {
            self.providers = providers.map(\.offered)
            self.standard = standard
        }
    #endif

    // MARK: - A pricier model

    /// Waits for `answerConfirmation`.
    func confirm(_ model: String, message: String) async -> Bool {
        answerConfirmation(false)
        return await withCheckedContinuation { continuation in
            answer = continuation
            confirming = Confirmation(model: model, message: message)
        }
    }

    public func answerConfirmation(_ yes: Bool) {
        confirming = nil
        let waiting = answer
        answer = nil
        waiting?.resume(returning: yes)
    }
}

extension AppModel {
    /// What's picked for the next session with the Bot on `profile`.
    public func startSettings(for profile: String) -> StartSettings {
        if let settings = sessions.startSettings[profile] { return settings }
        let settings = StartSettings(profile: profile) { [weak self] in
            self?.link.isOnline == true ? self?.channel : nil
        }
        #if DEBUG
            if isDemo { showDemoCatalog(in: settings) }
        #endif
        sessions.startSettings[profile] = settings
        return settings
    }

    /// Puts what was picked on a session just made. Says why it couldn't, or `nil` when it's on it.
    func apply(_ choice: StartSettings.Choice, from settings: StartSettings, to thread: ChatThread) async -> String? {
        #if DEBUG
            if isDemo {
                if let model = choice.model ?? settings.standard {
                    thread.model = ChatModel(name: model.name, provider: model.provider, reasoning: choice.reasoning)
                }
                return nil
            }
        #endif
        if let model = choice.model, thread.model?.name != model.name || thread.model?.provider != model.provider {
            var result = await thread.setModel(model.name, provider: model.provider)
            if case .needsConfirmation(let message) = result {
                // With nobody there to ask, the answer is no.
                guard sessions.asksAboutModels, await settings.confirm(model.name, message: message) else {
                    return String(localized: "This session is still on the Bot's own model.")
                }
                result = await thread.setModel(model.name, provider: model.provider, confirmed: true)
            }
            switch result {
            case .switched, .next: break
            case .needsConfirmation(let message), .failed(let message):
                return String(localized: "Couldn't switch to \(ModelName.display(model.name)): \(message)")
            }
        }
        if let level = choice.reasoning, let problem = await thread.startThinking(at: level) {
            return String(localized: "Couldn't change thinking: \(problem)")
        }
        return nil
    }

    #if DEBUG
        /// The demo's Bots hold its made-up catalog.
        private func showDemoCatalog(in settings: StartSettings) {
            let bots = contacts.filter { $0.kind == .agent }
            let own = bots.filter { ($0.details?.profile ?? $0.id) == settings.profile }
            let threads = (own + bots).compactMap { self.threads[$0.id] }
            guard let thread = threads.first(where: { $0.model != nil && !$0.modelProviders.isEmpty }),
                let model = thread.model
            else { return }
            settings.showDemo(
                thread.modelProviders, standard: StartModel(name: model.name, provider: model.provider))
        }
    #endif
}

extension ChatThread {
    /// `setReasoning`, for a first message that waits for it: only the gateway's yes counts.
    fileprivate func startThinking(at level: ReasoningLevel) async -> String? {
        guard let sessionID, let channel = channel() else { return String(localized: "This Bot isn't connected.") }
        do {
            _ = try await channel.call(
                "config.set",
                params: ["session_id": .string(sessionID), "key": "reasoning", "value": .string(level.setting)])
            model?.reasoning = level
            return nil
        } catch {
            return AppModel.describe(error)
        }
    }
}
