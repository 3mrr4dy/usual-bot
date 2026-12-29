import Foundation
import Observation

/// The apps an agent can connect through the Nous Portal (Hermes's hosted connectors, such as
/// Gmail or Slack), apart from its MCP servers. The accounts belong to the Nous Portal sign-in of the
/// agent's profile, and the agent uses them through Hermes's own tools. Everything goes through
/// the dashboard socket's `connectors.*` methods with an account owner.
@MainActor
@Observable
public final class ConnectorList {
    public enum Phase: Equatable {
        case loading
        case ready
        /// This gateway or profile has no hosted connectors (no Nous Portal account).
        case unavailable
        case failed(String)
    }

    public struct Connector: Identifiable, Equatable, Sendable {
        public var id: String { slug }
        public let slug: String
        public let name: String
        public let summary: String?
        public internal(set) var isConnected: Bool
        /// The vendor's words when the account needs attention.
        public internal(set) var statusReason: String?
        /// The catalog's own word for its kind, such as `developer-tools`.
        public var category: String? = nil
        /// The accounts signed in to it. Retired ones are left out. Empty for a connected app means
        /// Hermes didn't list them, so they can't be changed one by one.
        public internal(set) var accounts: [ConnectorAccount] = []

        public var accountIDs: [String] { accounts.map(\.id) }
        public var lapsedAccounts: [ConnectorAccount] { accounts.filter { !$0.isActive } }
        /// Connected, or signed in once and needing it again.
        public var isYours: Bool { isConnected || !accounts.isEmpty }
        public var needsSignIn: Bool { isYours && (!isConnected || !lapsedAccounts.isEmpty) }
        /// Signing in again adds an account when there are several, so it's offered for one alone.
        public var canReconnect: Bool { needsSignIn && accounts.count <= 1 }
    }

    /// A connect under way, or why the last one didn't finish.
    public enum Connecting: Equatable, Sendable {
        case starting
        /// The vendor's page is open; Hermes reports when you're done.
        case waiting
        case failed(String)
    }

    public let profile: String
    public private(set) var phase: Phase = .loading
    public internal(set) var connectors: [Connector] = []
    public internal(set) var connecting: [Connector.ID: Connecting] = [:]
    /// Apps with an account being renamed or removed.
    public internal(set) var changing: Set<Connector.ID> = []
    /// What each app's tool catalog holds, once asked for.
    public internal(set) var catalogs: [Connector.ID: ToolCatalog] = [:]
    /// What just happened, when it's worth saying.
    public internal(set) var notice: String?
    public internal(set) var problem: String?
    /// The app `notice` and `problem` are about.
    public internal(set) var messageID: Connector.ID?

    let channel: @MainActor () -> JSONRPCChannel?
    let pollInterval: Duration
    /// Connects under way, by app: Hermes's operation for each.
    private var operations: [Connector.ID: String] = [:]
    /// The latest press of Connect for each app, so one stopped while Hermes was still answering
    /// is skipped there too.
    @ObservationIgnored private var attempts: [Connector.ID: UUID] = [:]
    /// The latest read of each app's tools.
    @ObservationIgnored var catalogReads: [Connector.ID: UUID] = [:]
    @ObservationIgnored private var refreshing: Task<Void, Never>?
    /// Goes up with each change made here: a list read before it is out of date.
    @ObservationIgnored private var generation = 0
    /// The demo connects without a gateway.
    var isDemo = false

    init(profile: String, channel: @escaping @MainActor () -> JSONRPCChannel?, pollInterval: Duration = .seconds(2)) {
        self.profile = profile
        self.channel = channel
        self.pollInterval = pollInterval
    }

    var owner: JSONValue { ["type": "account"] }

    /// Reloads the apps and which are connected. Keeps the old list if the reload fails.
    public func refresh() async {
        guard !isDemo else { return }
        if let refreshing { return await refreshing.value }
        // Its own task: a page that closes mustn't leave the list half read for the next one.
        let task = Task {
            var read: Int
            var asked: JSONRPCChannel?
            repeat {
                read = generation
                asked = channel()
                await load()
            } while read != generation || asked !== channel()
            refreshing = nil
        }
        refreshing = task
        await task.value
    }

    /// After a change: a list being read now is from before it, so it's read again.
    func reload() async {
        generation += 1
        await refresh()
    }

    private func load() async {
        guard let channel = channel() else { return }
        let read = generation
        do {
            let listed = try await channel.call(
                "connectors.list", params: ["owner": owner, "profile": .string(profile)], timeout: .seconds(45))
            guard listed["available"]?.boolValue == true else {
                guard isCurrent(channel, read) else { return }
                connectors = []
                phase = .unavailable
                return
            }
            async let catalog = try? channel.call("connectors.catalog", params: ["profile": .string(profile)])
            async let accounts = try? channel.call("connectors.accounts", params: ["profile": .string(profile)])
            let merged = Self.merge(listed: listed, catalog: await catalog, accounts: await accounts)
            guard isCurrent(channel, read) else { return }
            if merged != connectors { connectors = merged }
            phase = .ready
        } catch GatewayError.rpc(code: 4031, _) {
            guard isCurrent(channel, read) else { return }
            connectors = []
            phase = .unavailable
        } catch {
            if phase != .ready { phase = .failed(ConnectorErrors.describe(error)) }
        }
    }

    private func isCurrent(_ channel: JSONRPCChannel, _ read: Int) -> Bool {
        self.channel() === channel && read == generation
    }

    /// The catalog names every app on offer; the list says which are connected. Connected first.
    static func merge(listed: JSONValue, catalog: JSONValue?, accounts: JSONValue?) -> [Connector] {
        var rows: [String: (connected: Bool?, reason: String?)] = [:]
        if case .array(let items) = listed["connectors"] {
            for item in items {
                guard let slug = item["connector"]?.stringValue?.lowercased(), item["enabled"]?.boolValue != false
                else { continue }
                rows[slug] = (item["connected"]?.boolValue, item["status_reason"]?.stringValue?.nonBlank)
            }
        }
        let signedIn = ConnectorAccount.bySlug(accounts)
        var entries: [(slug: String, name: String, summary: String?, category: String?)] = []
        var named: Set<String> = []
        if case .array(let items) = catalog?["connectors"] {
            for item in items {
                guard let slug = item["slug"]?.stringValue?.lowercased(), named.insert(slug).inserted
                else { continue }
                entries.append(
                    (
                        slug, item["name"]?.stringValue?.nonBlank ?? ConnectionRequest.Target.title(for: slug),
                        item["description"]?.stringValue?.nonBlank, item["category"]?.stringValue?.nonBlank
                    ))
            }
        }
        for slug in Set(rows.keys).union(signedIn.keys) where named.insert(slug).inserted {
            entries.append((slug, ConnectionRequest.Target.title(for: slug), nil, nil))
        }
        let connectors = entries.map { entry in
            let accounts = signedIn[entry.slug] ?? []
            return Connector(
                slug: entry.slug, name: entry.name, summary: entry.summary,
                isConnected: rows[entry.slug]?.connected ?? accounts.contains(where: \.isActive),
                statusReason: rows[entry.slug]?.reason, category: entry.category, accounts: accounts)
        }
        return connectors.sorted { ($0.isConnected ? 0 : 1, $0.name) < ($1.isConnected ? 0 : 1, $1.name) }
    }

    /// Starts connecting `connector`, opens the vendor's page with `open`, and waits until Hermes
    /// says it's connected, the attempt fails or five minutes pass.
    public func connect(_ connector: Connector, open: @escaping @MainActor (URL) -> Void) async {
        switch connecting[connector.id] {
        case .starting, .waiting: return
        case .failed, nil: break
        }
        clearMessages()
        connecting[connector.id] = .starting
        if isDemo {
            connecting[connector.id] = .waiting
            try? await Task.sleep(for: .seconds(2))
            guard connecting[connector.id] == .waiting else { return }
            finish(connector, as: .connected)
            return
        }
        guard let channel = channel() else {
            connecting[connector.id] = .failed(String(localized: "Reconnect to Hermes and try again."))
            return
        }
        let attempt = UUID()
        attempts[connector.id] = attempt
        do {
            let started = try await channel.call(
                "connectors.connect",
                params: ["owner": owner, "profile": .string(profile), "connectors": .array([.string(connector.slug)])],
                timeout: .seconds(45))
            guard let id = started["op_id"]?.stringValue else { throw GatewayError.invalidResponse }
            guard attempts[connector.id] == attempt else {
                await skip(connector, operation: id, channel: channel)
                return
            }
            operations[connector.id] = id
            if try await settle(connector, started, open: open) { return }
            await wait(for: connector, operation: id, channel: channel, open: open)
        } catch {
            // Stopped, or pressed again since.
            guard attempts[connector.id] == attempt else { return }
            operations[connector.id] = nil
            connecting[connector.id] = .failed(ConnectorErrors.describe(error))
        }
    }

    /// Reads the app's row in an operation snapshot. Returns whether the connect is over; opens the
    /// page the first time one comes.
    private func settle(_ connector: Connector, _ snapshot: JSONValue, open: (@MainActor (URL) -> Void)? = nil)
        async throws -> Bool
    {
        guard case .array(let rows) = snapshot["targets"],
            let target = rows.compactMap(ConnectionRequest.Target.init).first(where: { $0.name == connector.slug })
        else { throw GatewayError.invalidResponse }
        switch target.state {
        case .connected:
            finish(connector, as: .connected)
            return true
        case .failed, .expired, .skipped, .notConnected:
            finish(connector, as: target.state, detail: target.detail)
            return true
        case .pending, .initiated:
            if snapshot["settled"]?.boolValue == true {
                finish(connector, as: .notConnected)
                return true
            }
            if let url = target.connectURL, connecting[connector.id] == .starting {
                connecting[connector.id] = .waiting
                open?(url)
            }
            return false
        }
    }

    private func wait(
        for connector: Connector, operation: String, channel: JSONRPCChannel, open: @escaping @MainActor (URL) -> Void
    ) async {
        let params: JSONValue = ["owner": owner, "profile": .string(profile), "op_id": .string(operation)]
        let deadline = ContinuousClock.now + .seconds(6 * 60)
        var first = true
        while operations[connector.id] == operation, ContinuousClock.now < deadline {
            if !first { try? await Task.sleep(for: pollInterval) }
            first = false
            guard operations[connector.id] == operation else { return }
            do {
                let snapshot = try await channel.call("connectors.operation.status", params: params)
                guard operations[connector.id] == operation else { return }
                if try await settle(connector, snapshot, open: open) { return }
            } catch GatewayError.rpc(code: 4004, _) {
                // Hermes let go of it; the list says how it ended.
                operations[connector.id] = nil
                connecting[connector.id] = nil
                await reload()
                return
            } catch {
                continue
            }
        }
        if operations[connector.id] == operation { finish(connector, as: .expired) }
    }

    private func finish(_ connector: Connector, as state: ConnectionRequest.Target.State, detail: String? = nil) {
        operations[connector.id] = nil
        switch state {
        case .connected:
            connecting[connector.id] = nil
            if let index = connectors.firstIndex(where: { $0.id == connector.id }) {
                connectors[index].isConnected = true
                connectors[index].statusReason = nil
                #if DEBUG
                    if isDemo { connectors[index].accounts = [.demo(connector.slug)] }
                #endif
            }
            messageID = connector.id
            notice = String(localized: "Connected \(connector.name).")
            // Signing in can change which tools it has.
            catalogs[connector.id] = nil
            catalogReads[connector.id] = nil
            if !isDemo { Task { await reload() } }
        case .skipped:
            connecting[connector.id] = nil
        case .expired, .notConnected:
            connecting[connector.id] = .failed(String(localized: "The sign-in wasn't finished in time. Try again."))
        default:
            connecting[connector.id] = .failed(detail ?? String(localized: "The sign-in didn't finish. Try again."))
        }
    }

    /// Stops waiting for a connect here and on the gateway.
    public func cancelConnecting(_ connector: Connector) async {
        connecting[connector.id] = nil
        attempts[connector.id] = nil
        guard let operation = operations.removeValue(forKey: connector.id), let channel = channel() else { return }
        await skip(connector, operation: operation, channel: channel)
    }

    private func skip(_ connector: Connector, operation: String, channel: JSONRPCChannel) async {
        let answer: JSONValue = ["targets": .array([["name": .string(connector.slug), "status": "skipped"]])]
        _ = try? await channel.call(
            "connection.respond",
            params: ["owner": owner, "profile": .string(profile), "op_id": .string(operation), "result": answer])
    }

    public func clearMessages() {
        notice = nil
        problem = nil
        messageID = nil
    }

    #if DEBUG
        /// The demo's apps.
        func showDemo(_ connectors: [Connector]) {
            isDemo = true
            self.connectors = connectors.map {
                var connector = $0
                if connector.isConnected { connector.accounts = [.demo(connector.slug)] }
                return connector
            }
            phase = .ready
        }
    #endif
}
