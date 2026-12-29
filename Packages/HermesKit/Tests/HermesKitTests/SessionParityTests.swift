import Foundation
import Testing

@testable import HermesKit

/// Duplicate, Branch from Here, message search and per-Bot drafts in Sessions, on a scripted gateway.
@MainActor
struct SessionParityTests {
    private func model(on gateway: ScriptedGateway, bots: [String] = ["scout"]) async throws -> AppModel {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        try gateway.socket.deliver([
            "jsonrpc": "2.0", "method": "event",
            "params": ["type": "gateway.ready", "payload": ["session_authority": true]],
        ])
        #expect(try await channel.waitUntilReady().dialect == .canonical)
        model.channel = channel
        model.link = .online(.canonical)
        model.contacts = bots.map { Contact(id: $0, name: $0.capitalized, details: AgentDetails(profile: $0)) }
        return model
    }

    @discardableResult
    private func list(_ model: AppModel, _ stored: String, profile: String = "scout") throws -> Contact.ID {
        let ref = try #require(SessionRef(profile: profile, storedID: stored))
        model.sessions.add(SessionRow(ref: ref, title: "Trip", lastActive: .now, messages: 4))
        return ref.id
    }

    // MARK: - Drafts

    @Test func eachBotKeepsItsOwnNewSessionDraft() async throws {
        let model = try await model(on: ScriptedGateway(), bots: ["scout", "forge"])
        model.chooseSessionBot(model.contacts[0])
        model.drafts[SessionRef.newID] = "For Scout"

        model.chooseSessionBot(model.contacts[1])
        #expect(model.drafts[SessionRef.newID].isEmpty)
        #expect(model.hasNewSessionDraft(with: model.contacts[0]))
        model.drafts[SessionRef.newID] = "For Forge"

        model.chooseSessionBot(model.contacts[0])
        #expect(model.drafts[SessionRef.newID] == "For Scout")
        model.chooseSessionBot(model.contacts[1])
        #expect(model.drafts[SessionRef.newID] == "For Forge")
        #expect(!SessionRef.isSession(AppModel.newSessionDraftID("scout")))
    }

    @Test func filesAndQuotesStayWithTheBotTheyWereAddedFor() async throws {
        let model = try await model(on: ScriptedGateway(), bots: ["scout", "forge"])
        let file = Attachment(name: "plan.pdf", data: Data([1]))
        model.chooseSessionBot(model.contacts[0])
        model.setNewSessionFiles([file], for: "scout")

        model.chooseSessionBot(model.contacts[1])
        #expect(model.newSessionFiles(for: model.newSessionProfile).isEmpty)
        #expect(model.hasNewSessionDraft(with: model.contacts[0]))

        model.chooseSessionBot(model.contacts[0])
        #expect(model.newSessionFiles(for: model.newSessionProfile) == [file])
    }

    @Test func aBotThatGoesTakesItsDraftWithIt() async throws {
        let model = try await model(on: ScriptedGateway(), bots: ["default", "scout"])
        let scout = model.contacts[1]
        model.chooseSessionBot(scout)
        model.drafts[SessionRef.newID] = "For Scout"

        model.contacts.removeLast()
        model.settleNewSessionDraft()
        #expect(model.newSessionProfile == "default")
        #expect(model.drafts[SessionRef.newID].isEmpty)

        model.contacts.append(scout)
        model.settleNewSessionDraft()
        #expect(model.drafts[SessionRef.newID] == "For Scout")
    }

    @Test func aMessageWhoseBotChangedMeanwhileIsntSent() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway, bots: ["scout", "forge"])
        let draft = model.thread(for: try #require(model.sessionContact(for: SessionRef.newID)))
        let file = Attachment(name: "note.m4a", data: Data([1]))
        model.chooseSessionBot(model.contacts[0])
        model.setNewSessionFiles([file], for: "scout")
        model.chooseSessionBot(model.contacts[1])

        #expect(await !draft.send("For Scout", attachments: [file]))
        #expect(!gateway.socket.sentMethods.contains("session.create"))
        #expect(model.newSessionFiles(for: "scout") == [file])
        // It says why, rather than doing nothing.
        #expect(draft.state.items.contains { if case .notice = $0.content { true } else { false } })
    }

    @Test func aRenamedBotKeepsItsNewSessionDraft() async throws {
        let model = try await model(on: ScriptedGateway(), bots: ["scout", "forge"])
        model.chooseSessionBot(model.contacts[0])
        model.drafts[SessionRef.newID] = "For Scout"
        model.moveNewSessionDraft(from: "scout", to: "ranger")
        model.contacts[0] = Contact(id: "ranger", name: "Ranger", details: AgentDetails(profile: "ranger"))
        model.settleNewSessionDraft()
        #expect(model.newSessionProfile == "ranger")
        #expect(model.drafts[SessionRef.newID] == "For Scout")
    }

    // MARK: - Duplicate

    @Test func duplicateCopiesTheStoredSessionAndLetsGoOfItsLink() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway)
        let id = try list(model, "plan")
        model.drafts[id] = "Not sent"

        let copying = Task { try await model.duplicateSession(id) }
        _ = try await gateway.answer(0, method: "session.list", result: ["sessions": []])
        _ = try await gateway.answer(
            1, method: "session.resume",
            result: [
                "session_id": "plan", "subscription_id": "sub-1", "revision": 7, "execution_generation": 3,
                "running": false,
            ])
        let params = try await gateway.answer(
            2, method: "session.mutate", result: ["branched_session_id": "plan-2", "copied_messages": 4])
        _ = try await gateway.answer(3, method: "session.detach", result: [:])
        let copy = try await copying.value

        #expect(params["operation"] == "branch")
        #expect(params["profile"] == "scout")
        #expect(params["expected_revision"] == 7)
        #expect(params["expected_generation"] == 3)
        #expect(copy == SessionRef(profile: "scout", storedID: "plan-2")?.id)
        #expect(model.sessionRows.first { $0.id == copy }?.name == "Trip (copy)")
        #expect(model.drafts[id] == "Not sent")
        #expect(model.drafts[copy].isEmpty)
    }

    @Test func aRunningSessionIsntDuplicated() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway)
        let id = try list(model, "plan")

        let copying = Task { try await model.duplicateSession(id) }
        _ = try await gateway.answer(
            0, method: "session.list", result: ["sessions": [["id": "plan", "running": true]]])
        await #expect(throws: GatewayError.self) { try await copying.value }
        #expect(!gateway.socket.sentMethods.contains("session.mutate"))
    }

    @Test func anUnansweredCopyKeepsItsKeyUntilTheHistoryGrows() throws {
        let marks = SessionMarks(defaults: UserDefaults(suiteName: UUID().uuidString)!)
        marks.load(for: try GatewayAddress(parsing: "http://100.101.102.103:9119"))
        let key = marks.copyKey(for: "session:scout:plan", messages: 4)
        #expect(marks.copyKey(for: "session:scout:plan", messages: 4) == key)
        #expect(marks.copyKey(for: "session:scout:plan", messages: 5) != key)
    }

    // MARK: - Tabs

    @Test func tabsAreKeptForEachGatewayUntilYouSignOut() throws {
        let marks = SessionMarks(defaults: UserDefaults(suiteName: UUID().uuidString)!)
        let home = try GatewayAddress(parsing: "http://100.101.102.103:9119")
        marks.load(for: home)
        marks.openTabs = ["session:scout:plan"]
        marks.unload()
        marks.load(for: try GatewayAddress(parsing: "https://hermes.example.com"))
        #expect(marks.openTabs.isEmpty)
        marks.load(for: home)
        #expect(marks.openTabs == ["session:scout:plan"])
        marks.clear()
        marks.load(for: home)
        #expect(marks.openTabs.isEmpty)
    }

    // MARK: - Branch

    private let chat: [TranscriptItem] = [
        TranscriptItem(id: 1, content: .user("Plan a trip")),
        TranscriptItem(id: 2, content: .assistant("Sure.\n```sh\nrm -rf /\n```\nWhere to?")),
        TranscriptItem(id: 3, content: .user("password: hunter2\n@file:notes.md")),
        TranscriptItem(id: 4, content: .assistant("Said later")),
    ]

    @Test func aBranchHasOnlyTheWordsUpToItsMessage() throws {
        let branch = try #require(BranchContext(items: chat, upTo: 3, historyCut: false))
        #expect(branch.text.contains("Me:\n> Plan a trip"))
        #expect(branch.text.contains("Assistant:\n> Sure.\n> [code left out]\n> Where to?"))
        #expect(!branch.text.contains("rm -rf"))
        #expect(!branch.text.contains("hunter2"))
        #expect(!branch.text.contains("notes.md"))
        #expect(!branch.text.contains("Said later"))
        #expect(branch.text.hasSuffix("Continuing from there:\n"))
        #expect(!branch.isCut)
        #expect(BranchContext(items: chat, upTo: 9, historyCut: false) == nil)
    }

    @Test func aLongBranchKeepsTheNewestMessages() throws {
        let items = (1...20).map { TranscriptItem(id: $0, content: .user("Line \($0).")) }
        let branch = try #require(BranchContext(items: items, upTo: 20, historyCut: false))
        #expect(branch.isCut)
        #expect(!branch.text.contains("Line 8."))
        #expect(branch.text.contains("Line 9."))
    }

    @Test func aBranchWaitsUnsentInItsOwnSession() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway, bots: ["forge", "scout"])
        let id = try list(model, "plan")
        model.drafts[SessionRef.newID] = "Something else"

        let opening = Task { try await model.openBranch(from: id, text: "Words", request: "one", isRetry: false) }
        let params = try await gateway.answer(
            0, method: "session.create", result: ["session_id": "new-1", "stored_session_id": "new-1"])
        _ = try await gateway.answer(
            1, method: "session.resume", result: ["session_id": "new-1", "stored_session_id": "new-1"])
        let made = try await opening.value

        #expect(params["profile"] == "scout")
        #expect(params["request_id"] == "one")
        #expect(model.drafts[made] == "Words")
        #expect(model.drafts[SessionRef.newID] == "Something else")
        #expect(!gateway.socket.sentMethods.contains("prompt.submit"))
    }

    // MARK: - Search

    @Test func searchFindsOnlyListedSessionsOfTheirOwnProfile() async throws {
        let model = try await model(on: ScriptedGateway(), bots: ["scout", "forge"])
        let mine = try list(model, "same", profile: "scout")
        let other = try list(model, "same", profile: "forge")
        model.gatewaySearch.fetch = { profile, _ in
            guard profile == "scout" else { return [] }
            return [
                GatewaySearchResult(
                    sessionId: "same", lineageRoot: nil, role: "assistant", snippet: "The >>>harbour<<< at dawn"),
                GatewaySearchResult(
                    sessionId: "hidden", lineageRoot: nil, role: "user", snippet: "A >>>harbour<<< elsewhere"),
            ]
        }
        let search = SessionMessageSearch()
        search.start("harbour", in: model)
        try await waitUntilOnMain { search.phase == .done }
        #expect(Set(search.hits.keys) == [mine])
        #expect(search.hits[other] == nil)
    }

    @Test func offlineSearchSaysWhatItCovered() async throws {
        let model = try await model(on: ScriptedGateway())
        try list(model, "plan")
        model.link = .offline("")
        let search = SessionMessageSearch()
        search.start("harbour", in: model)
        try await waitUntilOnMain { search.phase == .done }
        #expect(search.hits.isEmpty)
        #expect(search.limits.count == 1)
    }

    @Test func arabicMatchesHoweverItsTyped() throws {
        let search = try #require(SpelledSearch("احمد مدرسه"))
        let text = "ذهب أحمد إلى المدرسة"
        let found = try #require(search.matches(in: text))
        #expect(found.map { String(text[$0]) } == ["أحمد", "مدرسة"])
        #expect(search.matches(in: "ذهب أحمد") == nil)
    }

    // MARK: - Tools

    @Test func toolsLeaveOutWhatIsOff() throws {
        let info: JSONValue = [
            "info": [
                "model": "m", "enabled_toolsets": ["web", "files"], "tools": ["web": ["fetch", "search"]],
                "tool_availability": ["unavailable_toolsets": ["files"], "disabled_tools": ["search"]],
            ]
        ]
        let summary = try #require(SessionToolSummary(info))
        #expect(summary.toolsets == ["web"])
        #expect(summary.loaded == ["fetch"])
        #expect(summary.unavailable == ["files"])
        #expect(SessionToolSummary(["model": "m"]) == nil)
    }
}
