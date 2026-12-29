import Foundation
import Testing

@testable import HermesKit

@MainActor
struct ConnectorListTests {
    private func list() async -> (ConnectorList, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        return (ConnectorList(profile: "scout", channel: { channel }, pollInterval: .milliseconds(10)), gateway)
    }

    private let listed: JSONValue = [
        "available": true,
        "connectors": [
            ["connector": "gmail", "enabled": true, "connected": true, "connection_status": "active"],
            ["connector": "slack", "enabled": true, "connected": false, "status_reason": "Token revoked"],
            ["connector": "jira", "enabled": false, "connected": false],
        ],
    ]
    private let catalog: JSONValue = [
        "connectors": [
            ["slug": "gmail", "name": "Gmail", "description": "Email", "category": "mail"],
            ["slug": "slack", "name": "Slack", "description": "Chat", "category": "chat"],
            ["slug": "notion", "name": "Notion", "description": "Pages", "category": "docs"],
        ]
    ]
    private let accounts: JSONValue = [
        "accounts": [
            [
                "connection_id": "acc-1", "connector": "gmail", "status": "active", "label": "me@example.com",
                "active": true, "disabled": false, "created_at": "", "updated_at": "",
            ],
            [
                "connection_id": "acc-old", "connector": "gmail", "status": "inactive", "label": "old",
                "active": false, "disabled": true, "created_at": "", "updated_at": "",
            ],
        ]
    ]

    private func load(_ list: ConnectorList, _ gateway: ScriptedGateway, from index: Int = 0) async throws {
        let refresh = Task { await list.refresh() }
        try await answerLoad(gateway, from: index)
        await refresh.value
    }

    /// Answers the three reads of one refresh, which a change here starts on its own.
    private func answerLoad(_ gateway: ScriptedGateway, from index: Int, accounts: JSONValue? = nil) async throws {
        let accounts = accounts ?? self.accounts
        let params = try await gateway.answer(index, method: "connectors.list", result: listed)
        #expect(params == ["owner": ["type": "account"], "profile": "scout"])
        // The catalog and the accounts are read together, in either order.
        for offset in 1...2 {
            try await waitUntil { gateway.socket.sent.count > index + offset }
            let method = gateway.socket.sent[index + offset]["method"]?.stringValue ?? ""
            _ = try await gateway.answer(
                index + offset, method: method, result: method == "connectors.catalog" ? catalog : accounts)
        }
    }

    @Test func listsTheCatalogWithConnectedAppsFirst() async throws {
        let (list, gateway) = await list()
        try await load(list, gateway)
        #expect(list.phase == .ready)
        #expect(list.connectors.map(\.slug) == ["gmail", "notion", "slack"])
        #expect(list.connectors[0].isConnected)
        #expect(list.connectors[0].accountIDs == ["acc-1"])
        #expect(list.connectors[2].statusReason == "Token revoked")
    }

    @Test func aGatewayWithoutConnectorsSaysSo() async throws {
        let (list, gateway) = await list()
        let refresh = Task { await list.refresh() }
        _ = try await gateway.answer(0, method: "connectors.list", result: ["available": false, "connectors": []])
        await refresh.value
        #expect(list.phase == .unavailable)
    }

    @Test func connectOpensTheVendorPageAndWaitsForHermes() async throws {
        let (list, gateway) = await list()
        try await load(list, gateway)
        let notion = try #require(list.connectors.first { $0.slug == "notion" })
        var opened: [URL] = []
        let connecting = Task { await list.connect(notion) { opened.append($0) } }
        let params = try await gateway.answer(
            3, method: "connectors.connect",
            result: [
                "op_id": "acct-op", "seq": 2, "deadline_at": 1_800_000_000, "settled": false,
                "targets": [
                    [
                        "name": "notion", "kind": "connector", "action": "connect", "state": "initiated",
                        "connect_url": "https://connect.example.com/notion",
                    ]
                ],
            ])
        #expect(params == ["owner": ["type": "account"], "profile": "scout", "connectors": ["notion"]])
        try await waitUntilOnMain { list.connecting["notion"] == .waiting }
        #expect(opened == [URL(string: "https://connect.example.com/notion")!])

        let status = try await gateway.answer(
            4, method: "connectors.operation.status",
            result: [
                "op_id": "acct-op", "seq": 3, "deadline_at": 1_800_000_000, "settled": true,
                "targets": [["name": "notion", "kind": "connector", "action": "connect", "state": "connected"]],
            ])
        #expect(status == ["owner": ["type": "account"], "profile": "scout", "op_id": "acct-op"])
        await connecting.value
        #expect(list.connecting["notion"] == nil)
        #expect(list.notice == "Connected Notion.")
        #expect(opened.count == 1)
    }

    @Test func aFailedConnectSaysWhy() async throws {
        let (list, gateway) = await list()
        try await load(list, gateway)
        let slack = try #require(list.connectors.first { $0.slug == "slack" })
        let connecting = Task { await list.connect(slack) { _ in } }
        _ = try await gateway.answer(
            3, method: "connectors.connect",
            result: [
                "op_id": "acct-op", "seq": 2, "deadline_at": 1_800_000_000, "settled": false,
                "targets": [
                    [
                        "name": "slack", "kind": "connector", "action": "connect", "state": "failed",
                        "detail": "not allowed by your organization's policy",
                    ]
                ],
            ])
        await connecting.value
        #expect(list.connecting["slack"] == .failed("not allowed by your organization's policy"))
    }

    @Test func disconnectRemovesEachLiveAccount() async throws {
        let (list, gateway) = await list()
        try await load(list, gateway)
        let gmail = try #require(list.connectors.first { $0.slug == "gmail" })
        let disconnecting = Task { await list.disconnect(gmail) }
        let params = try await gateway.answer(
            3, method: "connectors.accounts.remove",
            result: ["connection_id": "acc-1", "connector": "gmail", "status": "removed"])
        #expect(params == ["profile": "scout", "connection_id": "acc-1"])
        await disconnecting.value
        #expect(list.notice == "Disconnected Gmail.")
        #expect(list.connectors.first { $0.slug == "gmail" }?.isYours == false)
        try await answerLoad(gateway, from: 4, accounts: ["accounts": []])
    }

    private let twoAccounts: JSONValue = [
        "accounts": [
            ["connection_id": "acc-1", "connector": "gmail", "status": "active", "label": "me@example.com"],
            ["connection_id": "acc-2", "connector": "Gmail", "status": "expired", "label": "acc-2"],
            ["connection_id": "acc-3", "connector": "linear", "status": "active", "alias": "Team"],
        ]
    ]

    private func loadedWithTwo() async throws -> (ConnectorList, ScriptedGateway) {
        let (list, gateway) = await list()
        let refresh = Task { await list.refresh() }
        try await answerLoad(gateway, from: 0, accounts: twoAccounts)
        await refresh.value
        return (list, gateway)
    }

    @Test func groupsAccountsByAppAndHidesTheirIDs() async throws {
        let (list, _) = try await loadedWithTwo()
        let gmail = try #require(list.connectors.first { $0.slug == "gmail" })
        #expect(gmail.category == "mail")
        #expect(gmail.accounts.map(\.title) == ["me@example.com", nil])
        #expect(gmail.lapsedAccounts.map(\.id) == ["acc-2"])
        // Signing in again with two accounts would add a third.
        #expect(gmail.needsSignIn && !gmail.canReconnect)
        // Known only from its account.
        let linear = try #require(list.connectors.first { $0.slug == "linear" })
        #expect(linear.isConnected && linear.accounts.first?.title == "Team")
    }

    @Test func severalAccountsAreNeverRemovedTogether() async throws {
        let (list, gateway) = try await loadedWithTwo()
        let gmail = try #require(list.connectors.first { $0.slug == "gmail" })
        await list.disconnect(gmail)
        #expect(list.problem == "Choose one account to disconnect.")
        #expect(gateway.socket.sent.count == 3)

        let removing = Task { await list.remove(gmail.accounts[1], of: gmail) }
        let params = try await gateway.answer(
            3, method: "connectors.accounts.remove", result: ["connection_id": "acc-2", "status": "removed"])
        #expect(params == ["profile": "scout", "connection_id": "acc-2"])
        #expect(await removing.value)
        #expect(list.connectors.first { $0.slug == "gmail" }?.accountIDs == ["acc-1"])
    }

    @Test func anAnswerAboutAnotherAccountChangesNothing() async throws {
        let (list, gateway) = try await loadedWithTwo()
        let gmail = try #require(list.connectors.first { $0.slug == "gmail" })
        let removing = Task { await list.remove(gmail.accounts[0], of: gmail) }
        _ = try await gateway.answer(
            3, method: "connectors.accounts.remove", result: ["connection_id": "acc-2", "status": "removed"])
        #expect(await removing.value == false)
        #expect(list.connectors.first { $0.slug == "gmail" }?.accountIDs == ["acc-1", "acc-2"])
        #expect(list.problem != nil && list.messageID == "gmail" && list.changing.isEmpty)
    }

    @Test func renamesOneAccountOnceHermesConfirmsIt() async throws {
        let (list, gateway) = try await loadedWithTwo()
        let gmail = try #require(list.connectors.first { $0.slug == "gmail" })
        #expect(await list.rename(gmail.accounts[0], of: gmail, to: "  ") == false)
        let renaming = Task { await list.rename(gmail.accounts[0], of: gmail, to: "Work") }
        let params = try await gateway.answer(
            3, method: "connectors.accounts.rename", result: ["connection_id": "acc-1", "alias": "Work"])
        #expect(params == ["profile": "scout", "connection_id": "acc-1", "alias": "Work"])
        #expect(await renaming.value)
        #expect(list.connectors.first { $0.slug == "gmail" }?.accounts.first?.title == "Work")
    }

    @Test func stoppingBeforeHermesAnswersSkipsItThereToo() async throws {
        let (list, gateway) = await list()
        try await load(list, gateway)
        let notion = try #require(list.connectors.first { $0.slug == "notion" })
        var opened: [URL] = []
        let connecting = Task { await list.connect(notion) { opened.append($0) } }
        try await waitUntilOnMain { list.connecting["notion"] == .starting }
        await list.cancelConnecting(notion)
        _ = try await gateway.answer(3, method: "connectors.connect", result: ["op_id": "acct-op"])
        let params = try await gateway.answer(4, method: "connection.respond", result: ["ok": true])
        #expect(params["op_id"]?.stringValue == "acct-op")
        await connecting.value
        #expect(opened.isEmpty && list.connecting["notion"] == nil)
    }

    @Test func connectingOfflineSaysSo() async {
        let list = ConnectorList(profile: "scout", channel: { nil })
        let notion = ConnectorList.Connector(slug: "notion", name: "Notion", summary: nil, isConnected: false)
        await list.connect(notion) { _ in }
        #expect(list.connecting["notion"] == .failed("Reconnect to Hermes and try again."))
    }

    @Test func readsTheToolsOfTheAppAskedFor() async throws {
        let (list, gateway) = await list()
        try await load(list, gateway)
        let gmail = try #require(list.connectors.first { $0.slug == "gmail" })
        let reading = Task { await list.loadTools(of: gmail) }
        let params = try await gateway.answer(
            3, method: "connectors.tools",
            result: [
                "connector": "gmail", "stale": true,
                "tools": [
                    ["slug": "GMAIL_READ", "name": "Read", "facet": "read"],
                    ["slug": "GMAIL_ODD", "facet": "sideways", "deprecated": true],
                ],
            ])
        #expect(params == ["profile": "scout", "slug": "gmail", "refresh": false])
        await reading.value
        guard case .ready(let tools, isStale: true) = list.catalogs["gmail"] else {
            Issue.record("no tools")
            return
        }
        #expect(tools.map(\.effect) == [.read, .unclassified])
        #expect(tools[1].name == "GMAIL_ODD" && tools[1].isDeprecated)

        let again = Task { await list.loadTools(of: gmail, fresh: true) }
        _ = try await gateway.answer(4, method: "connectors.tools", result: ["connector": "slack", "tools": []])
        await again.value
        guard case .failed = list.catalogs["gmail"] else {
            Issue.record("took another app's tools")
            return
        }
    }
}
