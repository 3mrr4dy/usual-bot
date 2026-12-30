import Foundation
import Testing

@testable import HermesKit

/// Thinking levels as a gateway declares them (`Web/tests/chat/providerDials.test.ts`).
struct DeclaredThinkingTests {
    static let row: JSONValue = [
        "slug": "go", "name": "Go",
        "models": ["ladder", "toggle", "lasting", "one", "automatic", "plain", "named", "text-embedding-3-small"],
        "featured_models": ["toggle"],
        "capabilities": [
            "ladder": ["reasoning": ["supported": true, "toggle": true, "effort": ["low", "medium", "xhigh"]]],
            "toggle": ["reasoning": true, "can_disable_reasoning": true],
            "lasting": ["reasoning_efforts": ["high"], "persistent_reasoning": true, "can_disable_reasoning": false],
            "one": ["reasoning_efforts": ["max"], "can_disable_reasoning": false],
            "automatic": ["reasoning": true],
            "plain": ["reasoning": false],
            "named": ["reasoning_efforts": [["id": "low", "label": "Quick"], "max", "enabled"]],
        ],
    ]

    @Test func eachModelGetsWhatItsEntrySays() throws {
        let go = try #require(ModelProvider(row: Self.row)).offered
        #expect(go.thinking(of: "ladder") == .choice([.off, .low, .medium, .xhigh]))
        #expect(go.thinking(of: "toggle") == .choice([.off, .enabled]))
        #expect(go.thinking(of: "lasting") == .choice([.high, .persistent]))
        #expect(go.thinking(of: "one") == .fixed(.max))
        #expect(go.thinking(of: "automatic") == .managed)
        #expect(go.thinking(of: "plain") == .none)
        #expect(go.thinking(of: "named") == .choice([.off, .low, .max]))
        #expect(go.label(of: .low, for: "named") == "Quick")
        #expect(go.models.first == "toggle")
        #expect(!go.models.contains("text-embedding-3-small"))
    }

    @Test func theMacsLadderHasNeitherNewLevel() throws {
        let go = try #require(ModelProvider(row: Self.row))
        #expect(ReasoningLevel.allCases.map(\.rawValue)
            == ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"])
        #expect(go.levels(for: "toggle") == ReasoningLevel.allCases)
        #expect(go.levels(for: "lasting") == [.high])
    }

    @Test func onAndPersistentGoToTheNearestLevel() {
        #expect(ReasoningLevel.high.nearest(in: [.off, .enabled]) == .enabled)
        #expect(ReasoningLevel.persistent.nearest(in: [.off, .low, .high]) == .high)
        #expect(ReasoningLevel.enabled.setting == "medium")
        #expect(ReasoningLevel.persistent.setting == "persistent")
        #expect(ReasoningLevel.off.setting == "none")
    }
}

/// An open chat that offers only declared levels, as iPhone's do.
@MainActor
struct DeclaredThinkingChatTests {
    private func openThread(
        on model: String, effort: String, wire: String = ""
    ) async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", channel: { channel })
        thread.offersOnlyDeclaredLevels = true
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume",
            result: [
                "session_id": "live-1", "running": false, "messages": .array([]),
                "info": [
                    "model": .string(model), "provider": "go", "reasoning_effort": .string(effort),
                    "reasoning_effort_wire": .string(wire),
                ],
            ])
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway)
    }

    private func readCatalog(_ thread: ChatThread) throws {
        thread.modelProviders = [try #require(ModelProvider(row: DeclaredThinkingTests.row))]
    }

    @Test func nothingIsOfferedUntilTheCatalogSays() async throws {
        let (thread, _) = try await openThread(on: "automatic", effort: "high")
        let model = try #require(thread.model)
        #expect(thread.thinking(of: model) == .none)
        #expect(thread.reasoningLevels(for: model).isEmpty)
        try readCatalog(thread)
        #expect(thread.thinking(of: model) == .managed)
        #expect(thread.reasoningLevels(for: model).isEmpty)
    }

    @Test func aToggleReadsAnyLevelAsOnAndSendsOne() async throws {
        let (thread, gateway) = try await openThread(on: "toggle", effort: "none")
        try readCatalog(thread)
        #expect(thread.shownReasoning(try #require(thread.model)) == .off)

        thread.setReasoning(.enabled)
        #expect(thread.shownReasoning(try #require(thread.model)) == .enabled)
        let on = try await gateway.answer(1, method: "config.set", result: ["value": "medium"])
        #expect(on == ["session_id": "live-1", "key": "reasoning", "value": "medium"])

        // The gateway says it back as the level it was sent.
        thread.model?.reasoning = .medium
        #expect(thread.shownReasoning(try #require(thread.model)) == .enabled)

        thread.setReasoning(.off)
        let off = try await gateway.answer(2, method: "config.set", result: ["value": "none"])
        #expect(off["value"] == "none")
    }

    @Test func persistentGoesAsItIs() async throws {
        let (thread, gateway) = try await openThread(on: "lasting", effort: "high")
        try readCatalog(thread)
        thread.setReasoning(.persistent)
        let params = try await gateway.answer(1, method: "config.set", result: ["value": "persistent"])
        #expect(params["value"] == "persistent")
        #expect(thread.shownReasoning(try #require(thread.model)) == .persistent)
    }

    @Test func theLevelHermesReallySendsShowsUntilYouPick() async throws {
        let (thread, _) = try await openThread(on: "ladder", effort: "xhigh", wire: "low")
        try readCatalog(thread)
        #expect(thread.shownReasoning(try #require(thread.model)) == .low)
        thread.setReasoning(.xhigh)
        #expect(thread.shownReasoning(try #require(thread.model)) == .xhigh)
    }

    @Test func theMacShowsALevelOutsideItsLadderAsUnset() async throws {
        let (thread, _) = try await openThread(on: "lasting", effort: "persistent")
        thread.offersOnlyDeclaredLevels = false
        #expect(thread.shownReasoning(try #require(thread.model)) == nil)
    }
}
