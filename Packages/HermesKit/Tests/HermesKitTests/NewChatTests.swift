import Foundation
import Synchronization
import Testing

@testable import HermesKit

/// New Chat: ending a Bot Chat on a scripted gateway, and what's left when that goes wrong.
@MainActor
struct NewChatTests {
    /// The one chat the gateway keeps, and how it answers a write to it.
    private struct Record {
        var revision = 3
        var isArchived = false
        var title = "Bot Chat"
        /// Archiving frees the name, as Hermes does.
        var freesTitle = true
        var conflicts = 0
        /// The write lands and its answer is lost.
        var losesAnswer = false
        var isUnreadable = false
        var refusal: (Int, String)?
    }

    private final class Gateway: Sendable {
        let record = Mutex(Record())
        let writes = Mutex<[JSONValue]>([])

        func answer(_ request: URLRequest) throws -> (Int, String) {
            guard request.url?.path().hasPrefix("/api/sessions/old") == true else { return (404, "{}") }
            if request.httpMethod == "PATCH", let body = request.jsonBody { writes.withLock { $0.append(body) } }
            return try record.withLock { record in
                if request.url?.path().hasSuffix("/mutation-snapshot") == true {
                    return (200, #"{"runtime_revision":\#(record.revision)}"#)
                }
                guard request.httpMethod == "PATCH" else {
                    if record.isUnreadable { throw URLError(.timedOut) }
                    return (200, #"{"archived":\#(record.isArchived),"title":"\#(record.title)"}"#)
                }
                if let refusal = record.refusal { return refusal }
                if record.conflicts > 0 {
                    record.conflicts -= 1
                    record.revision += 1
                    return (409, #"{"detail":"revision_conflict"}"#)
                }
                record.revision += 1
                record.isArchived = request.jsonBody?["archived"] == true
                if record.isArchived, record.freesTitle { record.title = "" }
                if record.losesAnswer { throw URLError(.networkConnectionLost) }
                return (200, "{}")
            }
        }
    }

    @MainActor private struct Setup {
        let model: AppModel
        let gateway: Gateway
        let socket: FakeSocket
        var bot: Contact { model.contacts[0] }
        var thread: ChatThread { model.thread(for: bot) }
        var history: BotHistory { model.sessionMarks.history }
    }

    /// Scout's chat "old", open and idle.
    private func setUp(running: Bool = false) async throws -> Setup {
        let gateway = Gateway()
        let http = ScriptedHTTP { try gateway.answer($0) }
        let socket = FakeSocket()
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: http, defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let channel = JSONRPCChannel(socket: socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let ready: JSONValue = [
            "jsonrpc": "2.0", "method": "event",
            "params": ["type": "gateway.ready", "payload": ["session_authority": true]],
        ]
        socket.deliver(String(decoding: try JSONEncoder().encode(ready), as: UTF8.self))
        #expect(try await channel.waitUntilReady().dialect == .canonical)
        model.auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "basic",
                userID: "u1"),
            store: MemoryTokenStore(), http: http)
        model.session = .signedIn(testGateway)
        model.channel = channel
        model.link = .online(.canonical)
        model.contacts = [
            Contact(id: "scout", name: "Scout", chatID: "old", details: AgentDetails(profile: "scout"))
        ]
        let setup = Setup(model: model, gateway: gateway, socket: socket)
        setup.thread.begin(
            with: BotChat.Opened(
                sessionID: "old", storedID: "old",
                history: [
                    HistoryMessage(role: "user", text: "Hi", timestamp: 1),
                    HistoryMessage(role: "assistant", text: "Hello", timestamp: 2),
                ], running: running, historyOmitted: false))
        return setup
    }

    private func start(_ setup: Setup) async throws {
        try await setup.model.startNewChat(with: setup.bot, replacing: "old")
    }

    // MARK: - Starting

    @Test func theOldChatEndsAndACleanOneTakesItsPlace() async throws {
        let setup = try await setUp()
        let old = setup.thread
        setup.model.drafts["scout"] = "For later"
        try await start(setup)

        let writes = setup.gateway.writes.withLock { $0 }
        #expect(writes.count == 1)
        #expect(writes.first?["archived"] == true)
        #expect(writes.first?["expected_revision"] == 3)
        #expect(writes.first?["profile"] == "scout")

        #expect(setup.thread !== old)
        #expect(setup.thread.state.items.isEmpty)
        #expect(setup.thread.transcriptLoad > old.transcriptLoad)
        #expect(old.liveSessionID == nil)
        #expect(!old.canHold)
        #expect(setup.model.drafts["scout"] == "For later")
        #expect(setup.model.earlierChats(of: setup.bot).map(\.id) == ["old"])
        #expect(!setup.model.isStartingNewChat(with: setup.bot))
        #expect(setup.bot.chatID == nil)
    }

    @Test func aBusyChatOrAnotherChatIsLeftAlone() async throws {
        let busy = try await setUp(running: true)
        #expect(busy.model.newChatUnavailable(with: busy.bot) != nil)
        await #expect(throws: (any Error).self) { try await start(busy) }

        let idle = try await setUp()
        await #expect(throws: (any Error).self) {
            try await idle.model.startNewChat(with: idle.bot, replacing: "another")
        }
        // The Bot this was asked about is another profile now.
        let stale = Contact(id: "scout", name: "Scout", details: AgentDetails(profile: "forge"))
        await #expect(throws: (any Error).self) { try await idle.model.startNewChat(with: stale, replacing: "old") }
        #expect(busy.gateway.writes.withLock { $0.isEmpty })
        #expect(idle.gateway.writes.withLock { $0.isEmpty })
        #expect(idle.thread.canSend)
    }

    @Test func whatYouSendMeanwhileWaitsForTheNewChat() async throws {
        let setup = try await setUp()
        let old = setup.thread
        old.isStartingOver = true
        old.send("Next topic")
        #expect(old.outbox.map(\.text) == ["Next topic"])
        #expect(!setup.socket.sentMethods.contains("prompt.submit"))

        setup.history.start("old", of: "scout")
        setup.gateway.record.withLock {
            $0.isArchived = true
            $0.title = ""
        }
        await setup.model.settleNewChats()
        #expect(setup.thread !== old)
        #expect(setup.thread.outbox.map(\.text) == ["Next topic"])
    }

    // MARK: - Going wrong

    @Test func aChangeMeanwhileIsLookedAtOnceMore() async throws {
        let once = try await setUp()
        once.gateway.record.withLock { $0.conflicts = 1 }
        try await start(once)
        #expect(once.gateway.writes.withLock { $0.compactMap { $0["expected_revision"] } } == [3, 4])

        let twice = try await setUp()
        twice.gateway.record.withLock { $0.conflicts = 2 }
        await #expect(throws: (any Error).self) { try await start(twice) }
        #expect(twice.thread.canSend)
        #expect(twice.thread.storedID == "old")
        #expect(twice.model.earlierChats(of: twice.bot).isEmpty)
    }

    @Test func aRefusalLeavesTheChatAsItWas() async throws {
        let setup = try await setUp()
        let old = setup.thread
        setup.gateway.record.withLock { $0.refusal = (422, #"{"detail":"unknown field"}"#) }
        await #expect(throws: (any Error).self) { try await start(setup) }
        #expect(setup.thread === old)
        #expect(old.canSend)
        #expect(old.state.items.count == 2)
        #expect(!setup.model.isStartingNewChat(with: setup.bot))
    }

    @Test func aLostAnswerIsReadBack() async throws {
        let setup = try await setUp()
        setup.gateway.record.withLock { $0.losesAnswer = true }
        try await start(setup)
        #expect(setup.gateway.writes.withLock { $0.count } == 1)
        #expect(setup.model.earlierChats(of: setup.bot).map(\.id) == ["old"])
    }

    @Test func anUnknownOutcomeHoldsTheChatUntilItsKnown() async throws {
        let setup = try await setUp()
        let old = setup.thread
        setup.gateway.record.withLock {
            $0.losesAnswer = true
            $0.isUnreadable = true
        }
        await #expect(throws: (any Error).self) { try await start(setup) }
        #expect(setup.model.isStartingNewChat(with: setup.bot))
        #expect(!old.canSend)
        #expect(old.canHold)

        // Back after a drop, it doesn't open the chat that may be over.
        old.detach()
        setup.model.openThread(for: setup.bot)
        #expect(!old.isOpening)

        setup.gateway.record.withLock { $0.isUnreadable = false }
        await setup.model.settleNewChats()
        #expect(setup.thread !== old)
        #expect(!setup.model.isStartingNewChat(with: setup.bot))
        #expect(setup.gateway.writes.withLock { $0.count } == 1)
    }

    @Test func aGatewayThatKeepsTheNameGetsItsChatBack() async throws {
        let setup = try await setUp()
        let old = setup.thread
        setup.gateway.record.withLock { $0.freesTitle = false }
        await #expect(throws: (any Error).self) { try await start(setup) }
        #expect(setup.gateway.writes.withLock { $0.compactMap { $0["archived"] } } == [true, false])
        #expect(setup.thread === old)
        #expect(old.canSend)
        #expect(setup.model.earlierChats(of: setup.bot).isEmpty)
    }

    // MARK: - The old ID

    @Test func aStaleListCantBringTheOldChatBack() async throws {
        let setup = try await setUp()
        try await start(setup)
        var stale = setup.bot
        stale.chatID = "old"
        #expect(setup.model.withoutRetiredChat(stale).chatID == nil)

        // Found by its name, it really is the Bot's again.
        setup.model.openedBotChat("old", of: "scout")
        #expect(setup.model.withoutRetiredChat(stale).chatID == "old")
        #expect(setup.model.earlierChats(of: setup.bot).isEmpty)
    }

    @Test func anUnfinishedStartOutlivesARelaunch() {
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        let before = BotHistory(defaults: defaults)
        before.load(under: "one")
        before.start("old", of: "scout")
        before.renameProfile(from: "scout", to: "ranger")

        let after = BotHistory(defaults: defaults)
        after.load(under: "one")
        #expect(after.starting(of: "ranger") == "old")
        after.retire(EarlierBotChat(id: "old", startedAt: nil, endedAt: .now), of: "ranger")
        #expect(after.starting(of: "ranger") == nil)
        #expect(after.isEarlier("old", of: "ranger"))
    }
}
