import Foundation
import Observation

/// Something a Bot already uses: an account signed in through the Nous Portal, or an MCP server.
public enum ConnectedApp: Identifiable, Equatable, Sendable {
    case account(ConnectorList.Connector)
    case server(MCPServer)

    public var id: String {
        switch self {
        case .account(let connector): "account:\(connector.id)"
        case .server(let server): "server:\(server.id)"
        }
    }

    public var title: String {
        switch self {
        case .account(let connector): connector.name
        case .server(let server): server.name
        }
    }

    var words: String {
        switch self {
        case .account(let connector):
            ([connector.name, connector.summary ?? ""] + connector.accounts.compactMap(\.title))
                .joined(separator: " ")
        case .server(let server): "\(server.name) \(server.location) \(server.plugin ?? "")"
        }
    }
}

/// Something it could use: an account to sign in to, or an app from Hermes's MCP catalog.
public enum AppOffer: Identifiable, Equatable, Sendable {
    case account(ConnectorList.Connector)
    case catalog(MCPCatalogEntry, title: String)

    public var id: String {
        switch self {
        case .account(let connector): "account:\(connector.id)"
        case .catalog(let entry, _): "catalog:\(entry.id)"
        }
    }

    public var title: String {
        switch self {
        case .account(let connector): connector.name
        case .catalog(_, let title): title
        }
    }

    public var summary: String? {
        switch self {
        case .account(let connector): connector.statusReason ?? connector.summary
        case .catalog(let entry, _): entry.description.nonBlank
        }
    }

    /// The catalog's own word. MCP entries have none.
    var category: String? {
        if case .account(let connector) = self { return connector.category }
        return nil
    }
}

/// Offers of one kind, such as "Developer tools".
public struct AppOfferGroup: Identifiable, Equatable, Sendable {
    public let id: String
    public let title: String
    public let offers: [AppOffer]

    /// By the catalog's kinds in alphabetical order, with the rest last.
    static func groups(_ offers: [AppOffer]) -> [AppOfferGroup] {
        let byKind = Dictionary(grouping: offers) { $0.category?.lowercased() ?? "" }
        let named = byKind.keys.filter { !$0.isEmpty }.map { kind in
            AppOfferGroup(id: kind, title: title(kind), offers: byKind[kind] ?? [])
        }
        .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        guard let rest = byKind[""] else { return named }
        return named + [AppOfferGroup(id: "", title: String(localized: "More"), offers: rest)]
    }

    /// `developer-tools` → "Developer tools".
    private static func title(_ kind: String) -> String {
        let words = kind.split(whereSeparator: { $0 == "-" || $0 == "_" }).joined(separator: " ")
        return words.prefix(1).uppercased() + words.dropFirst()
    }
}

/// Everything one Bot connects to, in one place: its lists are the ones its profile shows.
@MainActor
@Observable
public final class BotConnections: Identifiable {
    public nonisolated let id: Contact.ID
    public let apps: MCPServerList
    public let connectors: ConnectorList
    public let skills: SkillList
    public let plugins: InstalledPluginList
    public let hub: SkillHub
    public let tools: BotToolList

    init(
        id: Contact.ID, apps: MCPServerList, connectors: ConnectorList, skills: SkillList,
        plugins: InstalledPluginList, hub: SkillHub, tools: BotToolList
    ) {
        self.id = id
        self.apps = apps
        self.connectors = connectors
        self.skills = skills
        self.plugins = plugins
        self.hub = hub
        self.tools = tools
    }

    /// Its servers and accounts.
    public func refreshApps() async {
        async let servers: Void = apps.refresh()
        async let accounts: Void = connectors.refresh()
        _ = await (servers, accounts)
    }

    /// Neither list has answered yet.
    public var isLoading: Bool { apps.phase == .loading || connectors.phase == .loading }

    /// Why part of it didn't load.
    public var failure: String? {
        if case .failed(let message) = apps.phase { return message }
        if case .failed(let message) = connectors.phase { return message }
        return nil
    }

    /// What it uses, with what needs you first.
    public var connected: [ConnectedApp] {
        let accounts = connectors.connectors.filter(\.isYours).map(ConnectedApp.account)
        let all = accounts + apps.servers.map(ConnectedApp.server)
        return all.sorted { lhs, rhs in
            let left = needsAttention(lhs)
            let right = needsAttention(rhs)
            if left != right { return left }
            return lhs.title.localizedStandardCompare(rhs.title) == .orderedAscending
        }
    }

    public func needsAttention(_ app: ConnectedApp) -> Bool {
        switch app {
        case .account(let connector):
            if case .failed = connectors.connecting[connector.id] { return true }
            return connector.needsSignIn
        case .server(let server):
            if case .failed = apps.signIns[server.id] { return true }
            guard server.enabled, case .failed = apps.checks[server.id] else { return false }
            return true
        }
    }

    public var attentionCount: Int { connected.count { needsAttention($0) } }
    public var serversOn: Int { apps.servers.count(where: \.enabled) }
    public var accountsConnected: Int { connectors.connectors.count(where: \.isConnected) }

    /// Names for catalog entries that are the same service as an account.
    public var connectorNames: [String: String] {
        Dictionary(connectors.connectors.map { ($0.slug, $0.name) }, uniquingKeysWith: { first, _ in first })
    }

    /// What it could add. A service it has already, or can sign in to as an account, isn't
    /// offered again as a server.
    public var offers: [AppOffer] {
        let accounts = connectors.connectors.filter { !$0.isYours }
        let taken = Set(
            connectors.connectors.flatMap { [Self.plain($0.name), Self.plain($0.slug)] }
                + apps.servers.map { Self.plain($0.name) })
        let names = connectorNames
        let entries = apps.catalogRemoved ? [] : apps.catalog.filter { !$0.installed }
        let catalog = entries.compactMap { entry -> AppOffer? in
            let title = entry.title(connectorNames: names)
            guard !taken.contains(Self.plain(title)), !taken.contains(Self.plain(entry.name)) else { return nil }
            return .catalog(entry, title: title)
        }
        return (accounts.map(AppOffer.account) + catalog)
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    public func connected(matching query: String, keywords: (String) -> String = { _ in "" }) -> [ConnectedApp] {
        let words = Self.words(query)
        return connected.filter { Self.holds("\($0.words) \(keywords($0.title))", words) }
    }

    public func offers(matching query: String, keywords: (String) -> String = { _ in "" }) -> [AppOffer] {
        let words = Self.words(query)
        return offers.filter { Self.holds("\($0.title) \(keywords($0.title)) \($0.summary ?? "") \($0.category ?? "")", words) }
    }

    public nonisolated static func groups(_ offers: [AppOffer]) -> [AppOfferGroup] { AppOfferGroup.groups(offers) }

    nonisolated static func words(_ query: String) -> [String] {
        MessageSearch.fold(query).split(whereSeparator: \.isWhitespace).map(String.init)
    }

    nonisolated static func holds(_ text: String, _ words: [String]) -> Bool {
        guard !words.isEmpty else { return true }
        let folded = MessageSearch.fold(text)
        return words.allSatisfy { folded.contains($0) }
    }

    /// "Google Drive", `google_drive` and `google-drive` are one service.
    private nonisolated static func plain(_ name: String) -> String {
        MessageSearch.fold(name).filter { $0.isLetter || $0.isNumber }
    }
}
