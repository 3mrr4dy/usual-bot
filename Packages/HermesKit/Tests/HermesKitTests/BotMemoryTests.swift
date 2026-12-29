import Foundation
import Testing

@testable import HermesKit

@MainActor
struct BotMemoryTests {
    private func access(_ transport: ScriptedHTTP, active: @escaping @MainActor () -> Bool = { true }) -> MemoryAccess {
        let tokens = TokenSet(
            accessToken: "test", refreshToken: "test", expiresAt: .now.addingTimeInterval(3600),
            provider: "test", userID: "test")
        return MemoryAccess(
            profile: "team+one", auth: AuthSession(
                gateway: testGateway, tokens: tokens, store: MemoryTokenStore(), http: transport),
            active: active)
    }

    @Test func olderGatewayListsNotesEvenWithoutPending() async throws {
        let http = ScriptedHTTP { request in
            switch request.url?.path {
            case "/api/learning/graph":
                return (200, #"{"nodes":[{"kind":"memory","id":"a"}],"memory":[{"source":"user","body":"تجديد الموقع"}]}"#)
            case "/api/memory/pending": return (404, "{}")
            default: return (200, #"{"active":"local"}"#)
            }
        }
        let page = try await access(http).load()
        #expect(page.pending.isEmpty && page.pendingNote != nil)
        #expect(page.entries.count == 1 && page.entries.first?.aboutUser == true)
        #expect(page.entries.first?.matches("الموقع تجديد") == true)
        #expect(page.service == "local")
        #expect(http.requests.allSatisfy { $0.url?.query == "profile=team%2Bone" })
    }

    @Test func cannotReplaceANoteThatHasChangedOrMoved() async throws {
        let http = ScriptedHTTP { _ in (200, #"{"kind":"memory","content":"old words plus an edit"}"#) }
        let memory = access(http)
        let item = BotMemory(id: "note", text: "old words", aboutUser: true)
        var refused = false
        do { try await memory.save(item, seen: "old words", replacement: "new words") }
        catch { refused = true }
        #expect(refused)
        #expect(http.requests.map(\.httpMethod) == ["GET"])
        #expect(!BotMemory.valid("abc\n  §\ndef"))
        #expect(!BotMemory.valid("\n  "))
    }

    @Test func aStaleWindowCannotReadOrWrite() async {
        let http = ScriptedHTTP { _ in (200, "{}") }
        let memory = access(http, active: { false })
        let item = BotMemory(id: "item", text: "words", aboutUser: false)
        _ = try? await memory.load()
        try? await memory.save(item, seen: "words", replacement: nil)
        #expect(http.requests.isEmpty)
    }

    @Test func editsUseTheSameProfileForTheReadAndTheWrite() async throws {
        let http = ScriptedHTTP { request in
            if request.httpMethod == "GET" { return (200, #"{"kind":"memory","content":"words"}"#) }
            return (200, #"{"ok":true}"#)
        }
        let memory = access(http)
        let item = BotMemory(id: "note/1?", text: "words", aboutUser: false)
        try await memory.save(item, seen: "words", replacement: "edited")
        #expect(http.requests.map(\.httpMethod) == ["GET", "PUT"])
        #expect(http.requests.first?.url?.query == "profile=team%2Bone&id=note%2F1%3F")
        #expect(http.requests.last?.url?.query == "profile=team%2Bone")
        let body = try #require(http.requests.last?.httpBody)
        let edit = try JSONDecoder().decode([String: String].self, from: body)
        #expect(edit == ["id": item.id, "profile": "team+one", "content": "edited"])
    }
}
