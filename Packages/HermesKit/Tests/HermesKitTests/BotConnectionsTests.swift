import Foundation
import Testing

@testable import HermesKit

@MainActor
struct BotConnectionsTests {
    private func channel() async -> (JSONRPCChannel, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        return (channel, gateway)
    }

    private func connections(
        connectors: [ConnectorList.Connector], servers: [MCPServer] = [], catalog: [MCPCatalogEntry] = []
    ) -> BotConnections {
        let apps = MCPServerList(profile: "scout", auth: { nil })
        apps.servers = servers
        apps.catalog = catalog
        let accounts = ConnectorList(profile: "scout", channel: { nil })
        accounts.connectors = connectors
        return BotConnections(
            id: "scout", apps: apps, connectors: accounts, skills: SkillList(profile: "scout", auth: { nil }),
            plugins: InstalledPluginList(profile: "scout", channel: { nil }),
            hub: SkillHub(profile: "scout", auth: { nil }, channel: { nil }),
            tools: BotToolList(profile: "scout", channel: { nil }, sessionID: { nil }))
    }

    private func connector(
        _ slug: String, name: String, connected: Bool = false, category: String? = nil,
        accounts: [ConnectorAccount] = []
    ) -> ConnectorList.Connector {
        ConnectorList.Connector(
            slug: slug, name: name, summary: nil, isConnected: connected, category: category, accounts: accounts)
    }

    @Test func whatNeedsYouComesFirst() {
        let lapsed = ConnectorAccount(id: "a", label: "me@example.com", alias: nil, status: "expired", isActive: false)
        let all = connections(
            connectors: [
                connector("gmail", name: "Gmail", connected: true),
                connector("slack", name: "Slack", accounts: [lapsed]),
                connector("notion", name: "Notion"),
            ], servers: [MCPServer(name: "docs", url: "https://docs.example.com/mcp")])
        #expect(all.connected.map(\.title) == ["Slack", "docs", "Gmail"])
        #expect(all.attentionCount == 1)
        // Found by the account's name, whatever the case.
        #expect(all.connected(matching: "ME@example").map(\.title) == ["Slack"])
    }

    @Test func aServiceItHasIsNotOfferedAgain() {
        let all = connections(
            connectors: [
                connector("google_drive", name: "Google Drive", connected: true),
                connector("notion", name: "Notion", category: "developer-tools"),
            ],
            servers: [MCPServer(name: "linear", url: "https://linear.example.com/mcp")],
            catalog: ["google-drive", "linear", "sentry"].map { entry($0) })
        #expect(all.offers.map(\.id) == ["account:notion", "catalog:sentry"])
        #expect(BotConnections.groups(all.offers).map(\.title) == ["Developer tools", "More"])
    }

    private func entry(_ name: String) -> MCPCatalogEntry {
        MCPCatalogEntry(name: name, description: "", authType: "none")
    }

    // MARK: - Plugins

    private let plugins: JSONValue = [
        "plugins": [
            ["key": "web", "name": "Web", "status": "enabled", "source": "bundled", "version": "1.2"],
            ["key": "usual-bot", "name": "usual-bot", "status": "enabled"],
            ["key": "notes", "name": "Notes", "status": "not enabled"],
            ["key": "broken", "name": "Broken", "status": "error"],
            ["name": "No key", "status": "enabled"],
        ]
    ]

    @Test func switchesAPluginOnlyOnceHermesConfirms() async throws {
        let (channel, gateway) = await channel()
        let list = InstalledPluginList(profile: "scout", channel: { channel })
        let refresh = Task { await list.refresh() }
        let asked = try await gateway.answer(0, method: "plugins.manage", result: plugins)
        #expect(asked == ["action": "list", "profile": "scout"])
        await refresh.value
        #expect(list.plugins.map(\.name) == ["Broken", "Notes", "usual-bot", "Web"])
        #expect(list.plugins.filter(\.canSwitch).map(\.id) == ["notes", "web"])

        let notes = try #require(list.plugins.first { $0.id == "notes" })
        let refused = Task { await list.setEnabled(true, for: notes) }
        let params = try await gateway.answer(1, method: "plugins.manage", result: ["ok": false])
        #expect(params == ["action": "toggle", "profile": "scout", "key": "notes", "enable": true])
        await refused.value
        #expect(list.plugins.first { $0.id == "notes" }?.isEnabled == false)
        #expect(list.problem != nil)

        let taken = Task { await list.setEnabled(true, for: notes) }
        _ = try await gateway.answer(2, method: "plugins.manage", result: ["ok": true, "restart_required": true])
        await taken.value
        #expect(list.plugins.first { $0.id == "notes" }?.isEnabled == true)
        #expect(list.notice == "Saved. Restart Hermes to finish applying the change.")
    }

    // MARK: - Tools

    @Test func dropsToolsReadFromAnEarlierSession() async throws {
        let (channel, gateway) = await channel()
        var session = "one"
        let tools = BotToolList(profile: "scout", channel: { channel }, sessionID: { session })
        let first = Task { await tools.refresh() }
        let params = try await gateway.answer(0, method: "session.info", result: ["tools": ["search"]])
        #expect(params == ["session_id": "one", "profile": "scout"])
        await first.value
        guard case .ready(let summary) = tools.phase else {
            Issue.record("no tools")
            return
        }
        #expect(summary.loaded == ["search"])

        let second = Task { await tools.refresh() }
        try await waitUntil { gateway.socket.sent.count == 2 }
        session = "two"
        _ = try await gateway.answer(1, method: "session.info", result: ["tools": ["old"]])
        await second.value
        #expect(tools.phase == .noChat)
    }

    @Test func neverOpensAChatToReadItsTools() async {
        let (channel, gateway) = await channel()
        let tools = BotToolList(profile: "scout", channel: { channel }, sessionID: { nil })
        await tools.refresh()
        #expect(tools.phase == .noChat)
        #expect(gateway.socket.sent.isEmpty)
    }

    // MARK: - The skills hub

    @Test func whatWasBrowsedIsSearchedAtOnceAndJoinedByTheHub() async throws {
        let (channel, gateway) = await channel()
        let http = ScriptedHTTP { _ in (404, "{}") }
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        let hub = SkillHub(profile: "ops team", auth: { auth }, channel: { channel })
        let browsing = Task { await hub.look() }
        _ = try await gateway.answer(
            0, method: "skills.manage",
            result: [
                "items": [
                    ["name": "meeting-notes", "identifier": "official/meeting-notes"], ["name": "arabic-editor"],
                ], "total_pages": 2,
            ])
        await browsing.value
        #expect(hub.phase == .ready && hub.hasMore && hub.skills.count == 2)

        let searching = Task { await hub.look("meeting") }
        try await waitUntilOnMain { hub.skills.map(\.name) == ["meeting-notes"] }
        // An older gateway has no search route, so the socket is asked.
        let params = try await gateway.answer(
            1, method: "skills.manage", result: ["results": [["name": "meeting-notes"], ["name": "meeting-prep"]]])
        #expect(params == ["action": "search", "query": "meeting", "profile": "ops team"])
        await searching.value
        #expect(http.requests.first?.url?.query == "profile=ops%20team&q=meeting&limit=20")
        #expect(hub.skills.map(\.name) == ["meeting-notes", "meeting-prep"])
    }

    @Test func addingASkillAsksForItToBeReadFirst() {
        let skill = HubSkill(name: "notes", summary: nil, source: nil, trust: nil, identifier: "hub/notes")
        let words = AppModel.addRequest(skill, bot: "Scout", profile: "scout")
        #expect(words.contains("“notes” (hub/notes)") && words.contains("Scout (profile “scout”). Read it first"))
    }
}
