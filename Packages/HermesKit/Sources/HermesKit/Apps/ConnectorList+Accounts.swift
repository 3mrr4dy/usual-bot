import Foundation

/// One account signed in to an app through the Nous Portal, such as one of two Gmail addresses.
public struct ConnectorAccount: Identifiable, Equatable, Sendable {
    /// The Portal's own ID, for its calls alone: never shown.
    public let id: String
    /// What the service calls it, such as an address.
    public let label: String?
    /// The name you gave it.
    public internal(set) var alias: String?
    public let status: String
    public let isActive: Bool

    public var title: String? { alias ?? label }

    /// Each app's accounts, by its slug. Retired ones are left out.
    static func bySlug(_ answer: JSONValue?) -> [String: [ConnectorAccount]] {
        guard case .array(let rows) = answer?["accounts"] else { return [:] }
        var accounts: [String: [ConnectorAccount]] = [:]
        var seen: Set<String> = []
        for row in rows where row["disabled"]?.boolValue != true {
            guard let slug = row["connector"]?.stringValue?.nonBlank?.lowercased(),
                let id = row["connection_id"]?.stringValue?.nonBlank, seen.insert(id).inserted
            else { continue }
            let active = row["active"]?.boolValue
            let status =
                row["status"]?.stringValue?.nonBlank?.lowercased() ?? (active == true ? "active" : "unknown")
            // Hermes repeats the ID where there's no name.
            func words(_ key: String) -> String? {
                let text = row[key]?.stringValue?.nonBlank
                return text == id ? nil : text
            }
            accounts[slug, default: []].append(
                ConnectorAccount(
                    id: id, label: words("label"), alias: words("alias"), status: status,
                    isActive: status == "active" && active != false))
        }
        return accounts
    }

    #if DEBUG
        static func demo(_ slug: String) -> ConnectorAccount {
            ConnectorAccount(
                id: "demo-\(slug)", label: "you@example.com", alias: nil, status: "active", isActive: true)
        }
    #endif
}

/// A tool an app's provider offers. Which of them an account may use is the provider's to say.
public struct ConnectorTool: Identifiable, Equatable, Sendable {
    /// Hermes's word for what a tool does.
    public enum Effect: String, CaseIterable, Sendable {
        case read, write, destructive, unclassified
    }

    public let id: String
    public let name: String
    public let summary: String?
    public let effect: Effect
    public let isDeprecated: Bool
}

extension ConnectorList {
    public enum ToolCatalog: Equatable, Sendable {
        case loading
        /// `isStale`: Hermes answered with a list it saved earlier.
        case ready([ConnectorTool], isStale: Bool)
        case failed(String)
    }

    /// Reads what tools the app's provider offers. `fresh` asks the provider, not Hermes's saved list.
    public func loadTools(of connector: Connector, fresh: Bool = false) async {
        let read = UUID()
        catalogReads[connector.id] = read
        catalogs[connector.id] = .loading
        let failure = String(
            localized: "Hermes couldn’t load this tool catalog. Check the connection and try again.")
        guard !isDemo, let channel = channel() else {
            catalogs[connector.id] = .failed(failure)
            return
        }
        let params: JSONValue = [
            "profile": .string(profile), "slug": .string(connector.slug), "refresh": .bool(fresh),
        ]
        let answer = try? await channel.call("connectors.tools", params: params, timeout: .seconds(45))
        guard catalogReads[connector.id] == read else { return }
        guard self.channel() === channel, let answer,
            answer["connector"]?.stringValue?.lowercased() == connector.slug, let tools = Self.tools(in: answer)
        else {
            catalogs[connector.id] = .failed(failure)
            return
        }
        catalogs[connector.id] = .ready(tools, isStale: answer["stale"]?.boolValue == true)
    }

    static func tools(in answer: JSONValue) -> [ConnectorTool]? {
        guard case .array(let rows) = answer["tools"] else { return nil }
        var seen: Set<String> = []
        return rows.compactMap { row in
            guard let slug = row["slug"]?.stringValue?.nonBlank, seen.insert(slug).inserted else { return nil }
            return ConnectorTool(
                id: slug, name: row["name"]?.stringValue?.nonBlank ?? slug,
                summary: row["description"]?.stringValue?.nonBlank,
                effect: row["facet"]?.stringValue.flatMap(ConnectorTool.Effect.init) ?? .unclassified,
                isDeprecated: row["deprecated"]?.boolValue == true)
        }
    }

    // MARK: - Changing one account

    /// Gives one account a name of your own. Returns whether Hermes confirmed it.
    @discardableResult
    public func rename(_ account: ConnectorAccount, of connector: Connector, to name: String) async -> Bool {
        guard let alias = name.nonBlank else { return false }
        return await change(
            account, of: connector, method: "connectors.accounts.rename", adding: ["alias": .string(alias)],
            isConfirmed: { $0["connection_id"]?.stringValue == account.id && $0["alias"]?.stringValue == alias },
            notice: String(localized: "Account renamed.")
        ) { accounts in
            if let index = accounts.firstIndex(where: { $0.id == account.id }) { accounts[index].alias = alias }
        }
    }

    /// Takes one account from the Nous Portal: every Bot that uses it loses it, and the app's
    /// other accounts stay.
    @discardableResult
    public func remove(_ account: ConnectorAccount, of connector: Connector) async -> Bool {
        await remove(account, of: connector, notice: String(localized: "Account disconnected."))
    }

    /// Disconnects an app that has one account. With several, you choose which: they're never
    /// removed together.
    public func disconnect(_ connector: Connector) async {
        guard let current = connectors.first(where: { $0.id == connector.id }) else { return }
        guard current.accounts.count == 1 else {
            clearMessages()
            messageID = connector.id
            problem =
                current.accounts.isEmpty
                ? String(localized: "Refresh to find the account to disconnect.")
                : String(localized: "Choose one account to disconnect.")
            return
        }
        _ = await remove(
            current.accounts[0], of: connector, notice: String(localized: "Disconnected \(connector.name)."))
    }

    private func remove(_ account: ConnectorAccount, of connector: Connector, notice: String) async -> Bool {
        await change(
            account, of: connector, method: "connectors.accounts.remove", adding: [:],
            isConfirmed: { $0["status"]?.stringValue == "removed" || $0["ok"]?.boolValue == true }, notice: notice
        ) { accounts in
            accounts.removeAll { $0.id == account.id }
        }
    }

    /// One change at a time for each app. The account has to be in the row you saw and in the list
    /// as it is now, and Hermes's answer has to be about that account.
    private func change(
        _ account: ConnectorAccount, of connector: Connector, method: String, adding extra: [String: JSONValue],
        isConfirmed: (JSONValue) -> Bool, notice: String, apply: (inout [ConnectorAccount]) -> Void
    ) async -> Bool {
        guard !changing.contains(connector.id), connector.accountIDs.contains(account.id),
            connectors.first(where: { $0.id == connector.id })?.accountIDs.contains(account.id) == true
        else { return false }
        clearMessages()
        messageID = connector.id
        changing.insert(connector.id)
        defer { changing.remove(connector.id) }
        if !isDemo {
            guard let channel = channel() else {
                problem = String(localized: "Reconnect to Hermes and try again.")
                return false
            }
            do {
                let params = extra.merging(
                    ["profile": .string(profile), "connection_id": .string(account.id)]) { _, own in own }
                let answer = try await channel.call(method, params: .object(params), timeout: .seconds(45))
                let slug = answer["connector"]?.stringValue?.lowercased()
                let id = answer["connection_id"]?.stringValue
                guard self.channel() === channel, answer["ok"]?.boolValue != false,
                    slug == nil || slug == connector.slug, id == nil || id == account.id, isConfirmed(answer)
                else { throw GatewayError.invalidResponse }
            } catch {
                messageID = connector.id
                problem = Self.describeChange(error)
                return false
            }
        }
        if let index = connectors.firstIndex(where: { $0.id == connector.id }) {
            apply(&connectors[index].accounts)
            let accounts = connectors[index].accounts
            if accounts.isEmpty { connectors[index].statusReason = nil }
            connectors[index].isConnected = accounts.contains(where: \.isActive)
        }
        messageID = connector.id
        self.notice = notice
        if !isDemo { Task { await reload() } }
        return true
    }

    /// Only a refusal is certain: after anything else the change may have gone through.
    private static func describeChange(_ error: any Error) -> String {
        if case GatewayError.rpc(let code, _) = error, [4002, 4030, 4031, 4032].contains(code) {
            return ConnectorErrors.describe(error)
        }
        return String(localized: "Couldn’t confirm the change. Refresh the accounts and try again.")
    }
}
