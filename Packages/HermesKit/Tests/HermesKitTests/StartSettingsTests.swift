import Foundation
import Testing

@testable import HermesKit

/// The model and thinking picked before a session exists.
@MainActor
struct StartSettingsTests {
    private static let catalog: JSONValue = [
        "model": "small", "provider": "acme",
        "providers": [
            [
                "slug": "acme", "name": "Acme",
                "models": ["small", "big", "silent", "plain", "switch", "text-embedding-3"],
                "capabilities": [
                    "small": ["reasoning_efforts": ["low", "high"], "reasoning_default": "low"],
                    "big": ["reasoning_efforts": ["low", "medium"], "can_disable_reasoning": false],
                    "plain": ["reasoning": false],
                    "switch": ["reasoning": true, "can_disable_reasoning": true],
                ],
            ]
        ],
    ]
    private static let opened: JSONValue = [
        "session_id": "live", "stored_session_id": "fresh", "info": ["model": "small", "provider": "acme"],
    ]
    private static let big = StartModel(name: "big", provider: "acme")

    private func model(on gateway: ScriptedGateway) async -> AppModel {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        model.channel = channel
        model.link = .online(.canonical)
        var bot = Contact(id: "scout", name: "Scout", details: AgentDetails(profile: "scout"))
        bot.chatID = "bot-chat"
        model.contacts = [bot]
        return model
    }

    /// New Session with the catalog read, as request 0.
    private func ready(_ gateway: ScriptedGateway) async throws -> (AppModel, StartSettings, ChatThread) {
        let model = await model(on: gateway)
        let draft = model.thread(for: try #require(model.sessionContact(for: SessionRef.newID)))
        let settings = model.startSettings(for: "scout")
        async let loaded: Void = settings.load()
        let params = try await gateway.answer(0, method: "model.options", result: Self.catalog)
        await loaded
        #expect(params == ["profile": "scout"])
        return (model, settings, draft)
    }

    private func sent(_ gateway: ScriptedGateway, _ method: String) -> Int {
        gateway.socket.sentMethods.count { $0 == method }
    }

    @Test func onlyLevelsTheGatewayNamesAreOffered() async throws {
        let (_, settings, _) = try await ready(ScriptedGateway())
        let acme = try #require(settings.providers.first)
        #expect(acme.models == ["small", "big", "silent", "plain", "switch"])
        #expect(acme.thinking(of: "small") == .choice([.off, .low, .high]))
        #expect(acme.thinking(of: "acme/small") == .choice([.off, .low, .high]))
        #expect(acme.thinking(of: "big") == .choice([.low, .medium]))
        #expect(acme.thinking(of: "silent") == .managed)
        #expect(acme.thinking(of: "plain") == .none)
        #expect(settings.recommended == .low)
    }

    @Test func aPickMovesToTheNewModelsNearestLevelAndResets() async throws {
        let (_, settings, _) = try await ready(ScriptedGateway())
        #expect(!settings.isPicked)
        settings.setReasoning(.max)
        #expect(settings.reasoning == nil)
        settings.setReasoning(.high)
        settings.setModel(Self.big)
        #expect(settings.model == Self.big)
        #expect(settings.reasoning == .medium)
        settings.reset()
        #expect(settings.model == settings.standard)
        #expect(!settings.isPicked)
    }

    @Test func theSessionIsOnThePickBeforeItsFirstMessage() async throws {
        let gateway = ScriptedGateway()
        let (model, settings, draft) = try await ready(gateway)
        settings.setReasoning(.high)
        settings.setModel(Self.big)

        draft.send("Go")
        _ = try await gateway.answer(1, method: "session.create", result: Self.opened)
        let switched = try await gateway.answer(2, method: "config.set")
        #expect(switched == ["session_id": "live", "key": "model", "value": "big --provider acme --session"])
        #expect(model.drafts[SessionRef.newID] == "Go")
        #expect(sent(gateway, "prompt.submit") == 0)
        let level = try await gateway.answer(3, method: "config.set")
        #expect(level == ["session_id": "live", "key": "reasoning", "value": "medium"])

        try await waitUntilOnMain { sent(gateway, "prompt.submit") == 1 }
        #expect(model.sessions.selectedID == model.sessionRows.first?.id)
        #expect(model.drafts[SessionRef.newID].isEmpty)
        // The next one is on the Bot's own again.
        #expect(!settings.isPicked)
    }

    @Test func thinkingThatsOnlyOnOrOffGoesAsALevel() async throws {
        let gateway = ScriptedGateway()
        let (model, settings, draft) = try await ready(gateway)
        settings.setModel(StartModel(name: "switch", provider: "acme"))
        settings.setReasoning(.enabled)
        #expect(settings.reasoning == .enabled)

        draft.send("Go")
        _ = try await gateway.answer(1, method: "session.create", result: Self.opened)
        _ = try await gateway.answer(2, method: "config.set")
        let level = try await gateway.answer(3, method: "config.set")
        #expect(level["value"] == "medium")
        try await waitUntilOnMain { sent(gateway, "prompt.submit") == 1 }
        #expect(model.sessions.selectedID == model.sessionRows.first?.id)
    }

    @Test func aRefusedModelSendsNothingAndKeepsTheMessageInTheSession() async throws {
        let gateway = ScriptedGateway()
        let (model, settings, draft) = try await ready(gateway)
        settings.setModel(Self.big)

        draft.send("Go")
        _ = try await gateway.answer(1, method: "session.create", result: Self.opened)
        _ = try await gateway.answer(2, method: "config.set", error: (4002, "no such model"))

        try await waitUntilOnMain { model.sessions.selectedID != SessionRef.newID }
        let session = model.sessions.selectedID
        try await waitUntilOnMain { model.drafts[session] == "Go" }
        #expect(model.sessionRows.map(\.id) == [session])
        #expect(model.threads[session]?.state.items.isEmpty == false)
        #expect(sent(gateway, "prompt.submit") == 0)
    }

    @Test(arguments: [true, false]) func aPricierModelAsksFirst(yes: Bool) async throws {
        let gateway = ScriptedGateway()
        let (model, settings, draft) = try await ready(gateway)
        model.sessions.asksAboutModels = true
        settings.setModel(Self.big)

        draft.send("Go")
        _ = try await gateway.answer(1, method: "session.create", result: Self.opened)
        _ = try await gateway.answer(
            2, method: "config.set", result: ["confirm_required": true, "confirm_message": "It costs more."])
        try await waitUntilOnMain { settings.confirming != nil }
        #expect(settings.confirming?.message == "It costs more.")
        settings.answerConfirmation(yes)

        if yes {
            let params = try await gateway.answer(3, method: "config.set")
            #expect(params["confirm_expensive_model"] == true)
            try await waitUntilOnMain { sent(gateway, "prompt.submit") == 1 }
        } else {
            try await waitUntilOnMain { model.drafts[model.sessions.selectedID] == "Go" }
            #expect(sent(gateway, "prompt.submit") == 0)
            #expect(sent(gateway, "config.set") == 1)
        }
    }

    @Test func aSessionThatCouldntStartKeepsThePick() async throws {
        let gateway = ScriptedGateway()
        let (model, settings, draft) = try await ready(gateway)
        settings.setModel(Self.big)

        draft.send("Go")
        _ = try await gateway.answer(1, method: "session.create", error: (5000, "busy"))
        try await waitUntilOnMain { draft.phase == .ready && !draft.state.items.isEmpty }
        #expect(settings.model == Self.big)
        #expect(model.drafts[SessionRef.newID] == "Go")
    }
}
