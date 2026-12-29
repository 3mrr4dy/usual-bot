import Foundation

/// Native counterpart to the web client's MemoryList. Never infer a write destination from the
/// current selection. A note belongs to one profile on the gateway that listed it.
public struct BotMemory: Identifiable, Sendable {
    public let id: String
    public let text: String
    public let aboutUser: Bool

    public func matches(_ query: String) -> Bool {
        let body = MessageSearch.fold(text)
        return MessageSearch.fold(query).split(whereSeparator: \.isWhitespace).allSatisfy { body.contains($0) }
    }

    public static func valid(_ text: String) -> Bool {
        !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !text.split(whereSeparator: \.isNewline).contains { $0.trimmingCharacters(in: .whitespaces) == "§" }
    }

    struct Graph: Decodable, Sendable {
        struct Node: Decodable, Sendable { let kind: String?; let id: String? }
        struct Note: Decodable, Sendable { let body: String?; let source: String? }
        let nodes: [Node]
        let memory: [Note]

        func notes() throws -> [BotMemory] {
            let keys = nodes.filter { $0.kind == "memory" }.map(\.id)
            guard keys.count == memory.count, Set(keys).count == keys.count else { throw GatewayError.invalidResponse }
            return try zip(keys, memory).map { key, entry in
                guard let key, !key.isEmpty, let text = entry.body else { throw GatewayError.invalidResponse }
                return BotMemory(id: key, text: text, aboutUser: entry.source == "profile" || entry.source == "user")
            }
        }
    }
}

public struct PendingBotMemory: Identifiable, Decodable, Sendable {
    public struct Change: Decodable, Sendable {
        public let before: String?
        public let after: String?
    }
    public let id: String
    public let summary: String?
    public let operations: [Change]?
    public let stale: Bool?
}

public struct MemoryPage: Sendable {
    public let entries: [BotMemory]
    public let pending: [PendingBotMemory]
    public let pendingNote: String?
    public let service: String?
}

/// Keep authentication and route construction out of the view. The instance dies with its screen.
@MainActor public struct MemoryAccess {
    public let profile: String
    private let auth: AuthSession
    private let active: @MainActor () -> Bool

    init(profile: String, auth: AuthSession, active: @escaping @MainActor () -> Bool) {
        self.profile = profile
        self.auth = auth
        self.active = active
    }

    private struct Queue: Decodable, Sendable { let items: [PendingBotMemory] }
    private struct Status: Decodable, Sendable { let active: String? }
    private struct Detail: Decodable, Sendable { let content: String?; let kind: String? }
    private struct Reply: Decodable, Sendable { let ok: Bool? }
    private struct Edit: Encodable, Sendable { let id: String; let profile: String; let content: String? }
    private enum Problem: LocalizedError {
        case changed, refused, invalid
        var errorDescription: String? {
            switch self {
            case .changed: "This entry changed on Hermes. Reopen the latest copy before editing it."
            case .refused: "Hermes didn’t save this change."
            case .invalid: "Enter a note without a line containing only §."
            }
        }
    }

    private func check() throws {
        try Task.checkCancellation()
        guard active() else { throw GatewayError.disconnected }
    }

    private func encode(_ value: String) throws -> String {
        guard !value.isEmpty, value != ".", value != "..",
              let escaped = value.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters)
        else { throw GatewayError.invalidResponse }
        return escaped
    }

    private func path(_ route: String) throws -> String {
        try route + "?profile=" + encode(profile)
    }

    public func load() async throws -> MemoryPage {
        try check()
        let graph = try await auth.json(BotMemory.Graph.self, path: path("/api/learning/graph"))
        let entries = try graph.notes()
        try check()
        var pending: [PendingBotMemory] = []
        var note: String?
        do {
            pending = try await auth.json(Queue.self, path: path("/api/memory/pending")).items
        } catch GatewayError.http(let status, _) where [404, 405].contains(status) {
            note = "To check pending edits, use /memory pending in this Bot’s chat."
        } catch {
            note = "Couldn’t check for pending edits. Refresh to try again."
        }
        try check()
        let status = try? await auth.json(Status.self, path: path("/api/memory"))
        try check()
        return MemoryPage(entries: entries, pending: pending, pendingNote: note, service: status?.active)
    }

    public func read(_ entry: BotMemory) async throws -> String {
        try check()
        let url = try path("/api/learning/node") + "&id=" + encode(entry.id)
        let item = try await auth.json(Detail.self, path: url)
        try check()
        guard item.kind == "memory", let text = item.content,
            text.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix(entry.text.trimmingCharacters(in: .whitespacesAndNewlines))
        else { throw Problem.changed }
        return text
    }

    public func save(_ entry: BotMemory, seen: String, replacement: String?) async throws {
        if let replacement, !BotMemory.valid(replacement) { throw Problem.invalid }
        guard try await read(entry) == seen else { throw Problem.changed }
        try check()
        let reply = try await auth.json(Reply.self, path: path("/api/learning/node"),
            method: replacement == nil ? "DELETE" : "PUT",
            body: Edit(id: entry.id, profile: profile, content: replacement?.trimmingCharacters(in: .whitespacesAndNewlines)))
        try check()
        if reply.ok == false { throw Problem.refused }
    }

    public func respond(to item: PendingBotMemory, allowing: Bool) async throws {
        try check()
        guard !allowing || item.stale != true else { throw Problem.changed }
        let route = try "/api/memory/pending/" + encode(item.id) + (allowing ? "/approve" : "/discard")
        let reply = try await auth.json(Reply.self, path: path(route), method: "POST", body: [String: String]())
        try check()
        if reply.ok == false { throw Problem.refused }
    }
}

extension AppModel {
    public func memoryAccess(for contact: Contact) -> MemoryAccess? {
        guard contact.kind == .agent, let auth, link.isOnline,
            contacts.contains(where: { $0.id == contact.id && $0.kind == .agent })
        else { return nil }
        let profile = contact.details?.profile ?? contact.id
        return MemoryAccess(profile: profile, auth: auth) { [weak self, weak auth] in
            guard let self, let auth, self.auth === auth, link.isOnline else { return false }
            return contacts.contains { $0.kind == .agent && $0.id == contact.id && ($0.details?.profile ?? $0.id) == profile }
        }
    }
}
