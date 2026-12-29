import Foundation
import Testing

@testable import HermesKit

/// Independent sessions, beside each Bot's one Bot Chat.
@MainActor
struct SessionListTests {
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

    private func newSession(in model: AppModel) throws -> ChatThread {
        model.thread(for: try #require(model.sessionContact(for: SessionRef.newID)))
    }

    private func creates(_ gateway: ScriptedGateway) -> [JSONValue] {
        gateway.socket.sent.filter { $0["method"] == "session.create" }
    }

    @Test func aSessionsIDKeepsItsProfileAndSession() throws {
        let ref = try #require(SessionRef(profile: "my:bot", storedID: "2026:12-a"))
        #expect(SessionRef(id: ref.id) == ref)
        #expect(SessionRef(id: "scout") == nil)
        #expect(SessionRef(id: SessionRef.newID) == nil)
        #expect(SessionRef(profile: "scout", storedID: "../other") == nil)
    }

    @Test func onlySessionChatsAreWorkspaceSessions() async throws {
        let model = await model(on: ScriptedGateway())
        #expect(try newSession(in: model).isWorkspaceSession)
        #expect(!model.thread(for: model.contacts[0]).isWorkspaceSession)
    }

    @Test func theListLeavesOutWhatIsntAnIndependentSession() throws {
        let page: JSONValue = [
            "sessions": [
                ["id": "plan", "title": "Plan", "source": "tui", "message_count": 2],
                ["id": "bot-chat", "title": "Chat", "source": "tui", "message_count": 2],
                ["id": "hidden", "title": "Hidden", "source": "tui", "hidden": true],
                ["id": "archived", "title": "Archived", "source": "tui", "archived": true],
                ["id": "titled", "title": .string(BotChat.title), "source": "tui", "message_count": 2],
                ["id": "telegram", "title": "Phone", "source": "telegram", "message_count": 2],
                ["id": "empty", "source": "tui", "message_count": 0],
            ]
        ]
        let source = SessionList.Source(profile: "scout", name: "Scout", botChats: ["bot-chat"])
        let rows = try SessionList.rows(in: page, of: source, known: { _ in false })
        #expect(rows.map(\.ref.storedID) == ["plan"])
    }

    @Test func newSessionMakesNothingUntilItsFirstMessage() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)

        let first = try newSession(in: model)
        let again = try newSession(in: model)

        #expect(first === again)
        #expect(first.phase == .ready)
        #expect(model.sessionRows.isEmpty)
        #expect(creates(gateway).isEmpty)
    }

    @Test func theFirstMessageMakesOneSessionAndOpensIt() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        let draft = try newSession(in: model)

        draft.send("Plan the release")
        let params = try await gateway.answer(
            0, method: "session.create", result: ["session_id": "live-1", "stored_session_id": "stored-1"])
        try await waitUntilOnMain { model.sessions.selectedID != SessionRef.newID }

        #expect(params["profile"] == "scout")
        #expect(params["source"] == "tui")
        #expect(params["hidden"] == false)
        #expect(params["request_id"]?.stringValue?.isEmpty == false)
        #expect(params["idempotency_key"] == nil)
        #expect(params["title"] == nil)
        #expect(model.sessionRows.map(\.ref.storedID) == ["stored-1"])
        #expect(model.sessionRows.first?.title == "Plan the release")
        #expect(model.sessions.selectedID == model.sessionRows.first?.id)
        #expect(model.drafts[SessionRef.newID].isEmpty)
        #expect(model.contacts.map(\.id) == ["scout"])
    }

    @Test func aSessionThatCouldntStartKeepsTheMessageAndRetriesTheSameRequest() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        let draft = try newSession(in: model)

        draft.send("Plan the release")
        let failed = try await gateway.answer(0, method: "session.create", error: (5000, "busy"))
        try await waitUntilOnMain { !draft.state.items.isEmpty }
        #expect(model.sessionRows.isEmpty)
        #expect(model.drafts[SessionRef.newID] == "Plan the release")
        #expect(draft.phase == .ready)

        draft.send("Plan the release")
        try await waitUntilOnMain { creates(gateway).count == 2 }
        #expect(creates(gateway)[1]["params"]?["request_id"] == failed["request_id"])
    }

    @Test func marksStayOnThisDeviceForEachGateway() throws {
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        let home = try GatewayAddress(parsing: "http://100.101.102.103:9119")
        let work = try GatewayAddress(parsing: "https://hermes.example.com")
        let ref = try #require(SessionRef(profile: "scout", storedID: "plan"))
        let marks = SessionMarks(defaults: defaults)
        marks.load(for: home)
        marks.setPinned(true, ref.id)
        marks.rename(ref.id, to: "  Launch  ")

        marks.unload()
        marks.load(for: work)
        #expect(!marks.isMarked(ref.id))

        marks.unload()
        marks.load(for: home)
        #expect(marks.isPinned(ref.id))
        #expect(marks.name(ref.id) == "Launch")

        marks.rename(ref.id, to: " ")
        #expect(marks.name(ref.id) == nil)
    }

    #if DEBUG
        @Test func theListIsSearchedAndArchivedHere() throws {
            let model = AppModel.demo()
            let plan = try #require(model.sessionRows.first { $0.name == "Plan the 1.0 release" })
            let compare = try #require(model.sessionRows.first { $0.name == "Compare vector databases" })

            model.sessionMarks.setArchived(true, plan.id)
            model.sessionMarks.setPinned(true, compare.id)
            let all = model.sessionSections()
            #expect(all.archived.map(\.id) == [plan.id])
            #expect(all.pinned.map(\.id) == [compare.id])
            #expect(all.recent.count == 1)

            let found = model.sessionSections(matching: "RELEASE plan", open: compare.id)
            #expect(found.archived.map(\.id) == [plan.id])
            #expect(found.count == 1)
            #expect(found.open?.id == compare.id)

            model.sessionMarks.setArchived(false, plan.id)
            #expect(model.sessionSections().archived.isEmpty)
        }
    #endif

    /// Reads the one Bot's sessions, with `plan` stored on the gateway.
    private func readSessions(_ model: AppModel, on gateway: ScriptedGateway) async throws {
        let reading = Task { await model.sessions.refresh() }
        _ = try await gateway.answer(
            0, method: "session.list",
            result: ["sessions": [["id": "plan", "title": "Plan", "source": "tui", "message_count": 2]]])
        _ = try await gateway.answer(1, method: "session.list", result: ["sessions": []])
        await reading.value
    }

    @Test func theLastSessionOpensAgainOnceItsGatewayListsIt() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        let id = try #require(SessionRef(profile: "scout", storedID: "plan")).id

        model.sessions.restore(id)
        #expect(model.sessions.selectedID == SessionRef.newID)
        try await readSessions(model, on: gateway)

        #expect(model.sessions.selectedID == id)
    }

    @Test func startingAFileDropKeepsNewSessionOpenDuringTheFirstRead() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        model.sessions.restore(SessionRef(profile: "scout", storedID: "plan")?.id)
        model.sessions.keepNewSessionOpen()
        try await readSessions(model, on: gateway)
        #expect(model.sessions.selectedID == SessionRef.newID)
    }

    @Test func aDraftInNewSessionStaysOpenOverTheLastSession() async throws {
        let gateway = ScriptedGateway()
        let model = await model(on: gateway)
        model.sessions.restore(SessionRef(profile: "scout", storedID: "plan")?.id)
        model.drafts[SessionRef.newID] = "Something new"

        try await readSessions(model, on: gateway)

        #expect(model.sessions.selectedID == SessionRef.newID)
    }

    @Test func theOpenSessionIsRememberedForItsOwnGateway() throws {
        let marks = SessionMarks(defaults: UserDefaults(suiteName: UUID().uuidString)!)
        let home = try GatewayAddress(parsing: "http://100.101.102.103:9119")
        marks.load(for: home)
        marks.lastOpen = "session:scout:plan"
        marks.load(for: try GatewayAddress(parsing: "https://hermes.example.com"))
        #expect(marks.lastOpen == nil)
        marks.load(for: home)
        #expect(marks.lastOpen == "session:scout:plan")
        marks.clear()
        marks.load(for: home)
        #expect(marks.lastOpen == nil)
    }

    @Test func newSessionShowsTheApprovalsOfTheBotItsWith() async throws {
        let model = await model(on: ScriptedGateway())
        let other = Contact(id: "forge", name: "Forge", details: AgentDetails(profile: "forge"))
        model.contacts.append(other)

        for bot in model.contacts {
            model.chooseSessionBot(bot)
            let session = try #require(model.sessionContact(for: SessionRef.newID))
            #expect(session.name == bot.name)
            #expect(model.allowed(for: session) === model.allowed(for: bot))
        }
    }

    @Test func aRosterReadKeepsSessionsAndTheirDrafts() async throws {
        let model = await model(on: ScriptedGateway())
        let session = try newSession(in: model)
        model.drafts[SessionRef.newID] = "For a session"
        model.drafts["scout"] = "For the Bot"

        model.followProfileChanges([])

        #expect(model.threads[SessionRef.newID] === session)
        #expect(model.drafts[SessionRef.newID] == "For a session")
        #expect(model.drafts["scout"].isEmpty)
    }

    #if DEBUG
        @Test func theDemoStartsASessionOfItsOwn() async throws {
            let model = AppModel.demo()
            let before = model.sessionRows.count
            let botChats = model.contacts.map(\.id)
            #expect(before == 3)

            try newSession(in: model).send("Try a new idea")

            try await waitUntilOnMain { model.sessionRows.count == before + 1 }
            #expect(model.contacts.map(\.id) == botChats)
        }
    #endif
}
