import Foundation
import Testing

@testable import HermesKit

/// The chats a Bot was started over from: which are kept, and reading them back.
@MainActor
struct BotHistoryTests {
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!
    private let chat = EarlierBotChat(id: "old", startedAt: nil, endedAt: Date(timeIntervalSince1970: 100))

    private func reader(
        isCurrent: Bool = true, _ answer: @escaping @MainActor (String) throws -> JSONValue
    ) -> BotHistoryReader {
        BotHistoryReader(profile: "scout", fetch: { try answer($0) }, isCurrent: { isCurrent })
    }

    private func row(_ role: String, _ text: String, at time: Double) -> JSONValue {
        ["role": .string(role), "content": .string(text), "timestamp": .number(time)]
    }

    // MARK: - What's kept

    @Test func equalIDsOnTwoProfilesDoNotShareAnArchiveDecision() {
        let history = BotHistory(defaults: defaults)
        history.start(chat.id, of: "first")
        history.start(chat.id, of: "second")
        history.retire(chat, of: "second")
        #expect(history.earlier(of: "first").isEmpty)
        #expect(history.starting(of: "first") == chat.id)
        #expect(history.starting(of: "second") == nil)
        history.start(chat.id, of: "second")
        history.stopStarting(chat.id, of: "first")
        #expect(history.starting(of: "second") == chat.id)
    }

    @Test func aReplacedChatIsListedOnlyOnceItsRetirementIsConfirmed() {
        let history = BotHistory(defaults: defaults)
        history.saw("old", of: "scout")
        history.saw("new", of: "scout")
        #expect(history.earlier(of: "scout").isEmpty)
        #expect(history.unconfirmed.map(\.id) == ["old"])

        history.settle("old", of: "scout", as: chat)
        #expect(history.earlier(of: "scout") == [chat])
        #expect(history.earlier(of: "forge").isEmpty)
        #expect(history.unconfirmed.isEmpty)
    }

    @Test func aCompressedChatAndAStaleListLeaveNothing() {
        let history = BotHistory(defaults: defaults)
        history.saw("old", of: "scout")
        history.saw("next", of: "scout")
        history.settle("old", of: "scout", as: nil)
        #expect(history.earlier(of: "scout").isEmpty)

        // Back to the same chat before the gateway was asked: it's still the Bot's.
        history.saw("other", of: "scout")
        history.saw("next", of: "scout")
        #expect(!history.unconfirmed.contains { $0.id == "next" })
    }

    @Test func onlyAnArchivedUntitledSessionCountsAsRetired() {
        let seen = Date(timeIntervalSince1970: 50)
        func read(_ record: JSONValue) -> EarlierBotChat? { EarlierBotChat(retired: record, id: "old", seen: seen) }
        #expect(read(["archived": true, "title": .null, "ended_at": 100])?.endedAt == chat.endedAt)
        #expect(read(["archived": 1])?.endedAt == seen)
        #expect(read(["archived": true, "title": "Tax return"]) == nil)
        #expect(read(["archived": false]) == nil)
    }

    @Test func eachGatewayKeepsItsOwnUntilSignOut() {
        let history = BotHistory(defaults: defaults)
        history.load(under: "one")
        history.saw("old", of: "scout")
        history.saw("new", of: "scout")
        history.settle("old", of: "scout", as: chat)
        history.renameProfile(from: "scout", to: "ranger")

        history.load(under: "two")
        #expect(history.earlier(of: "ranger").isEmpty)
        history.load(under: "one")
        #expect(history.earlier(of: "ranger") == [chat])
        history.clear()
        history.load(under: "one")
        #expect(history.earlier(of: "ranger").isEmpty)
    }

    // MARK: - Reading

    @Test func olderPagesGoBeforeAndKeepTheOthersInPlace() async throws {
        let reader = self.reader { path in
            #expect(path.contains("/api/sessions/old/messages?profile=scout"))
            if path.contains("before_cursor=c1") {
                return ["messages": [self.row("user", "First", at: 1)], "pagination": ["has_more": false]]
            }
            return [
                "messages": [self.row("assistant", "Third", at: 3), self.row("user", "Second", at: 2)],
                "pagination": ["has_more": true, "next_cursor": "c1"],
            ]
        }
        let newest = try await reader.read(chat)
        #expect(newest.messages.map(\.text) == ["Second", "Third"])
        #expect(newest.canReadOlder)

        let all = try await reader.readAll(of: chat, from: newest)
        #expect(all.messages.map(\.text) == ["First", "Second", "Third"])
        #expect(all.messages.suffix(2).map(\.id) == newest.messages.map(\.id))
        #expect(!all.isCut)
        #expect(await all.matches("second") == [newest.messages[0].id])
    }

    @Test func anotherProfilesAnswerOrARepeatedPageIsRefused() async throws {
        await #expect(throws: GatewayError.invalidResponse) {
            try await reader { _ in ["messages": [], "profile": "forge"] }.read(chat)
        }
        let looping = reader { _ in ["messages": [], "pagination": ["has_more": true, "next_cursor": "c1"]] }
        let first = try await looping.read(chat)
        await #expect(throws: GatewayError.invalidResponse) { try await looping.read(chat, before: first) }
        await #expect(throws: GatewayError.disconnected) {
            try await reader(isCurrent: false) { _ in ["messages": []] }.read(chat)
        }
    }

    @Test func theCopyAndTheFileLeaveSecretsOut() async throws {
        let key = "sk-abcdefghijklmnop1234"
        let transcript = try await reader { _ in
            ["messages": [self.row("user", "Use \(key)", at: 1), self.row("assistant", "Done", at: 2)]]
        }.read(chat)
        let context = try #require(transcript.context())
        #expect(context.text.contains("an earlier chat with you"))
        #expect(context.text.contains("> Done"))
        #expect(!context.text.contains(key))
        #expect(!transcript.markdown(botName: "Scout", title: "Trip").contains(key))
    }

    @Test func continuingAddsToTheDraftAndSendsNothing() async throws {
        let http = ScriptedHTTP { _ in (200, "{}") }
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: http, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let bot = Contact(id: "scout", name: "Scout", details: AgentDetails(profile: "scout"))
        model.contacts = [bot]
        model.session = .signedIn(try GatewayAddress(parsing: "https://hermes.example.com"))
        model.drafts["scout"] = "Mine"
        let transcript = try await reader { _ in ["messages": [self.row("user", "Plan it", at: 1)]] }.read(chat)

        #expect(model.continueEarlierChat(transcript, with: bot))
        #expect(model.drafts["scout"].hasPrefix("Mine\n\n"))
        #expect(model.drafts["scout"].contains("> Plan it"))
        #expect(model.requestedContactID == "scout")
        #expect(http.requests.isEmpty)
    }
}
