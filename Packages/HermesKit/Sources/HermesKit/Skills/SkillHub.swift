import Foundation
import Observation

/// A skill on Hermes's skills hub.
public struct HubSkill: Identifiable, Equatable, Sendable {
    public let name: String
    public let summary: String?
    public let source: String?
    public let trust: String?
    /// What Hermes installs it by. A search doesn't always say.
    public let identifier: String?

    public var id: String { identifier ?? "\(source ?? "")/\(name)" }

    static func rows(_ value: JSONValue?) throws -> [HubSkill] {
        guard case .array(let rows)? = value else { throw GatewayError.invalidResponse }
        return unique(
            rows.compactMap { row in
                guard let name = row["name"]?.stringValue?.nonBlank else { return nil }
                return HubSkill(
                    name: name, summary: row["description"]?.stringValue?.nonBlank,
                    source: row["source"]?.stringValue?.nonBlank,
                    trust: trust(row) ?? row["trust"]?.stringValue?.nonBlank,
                    identifier: row["identifier"]?.stringValue?.nonBlank)
            })
    }

    /// The dashboard's client rewrites snake_case names, and the socket keeps them.
    private static func trust(_ row: JSONValue) -> String? {
        (row["trust_level"] ?? row["trustLevel"])?.stringValue?.nonBlank
    }

    static func unique(_ skills: [HubSkill]) -> [HubSkill] {
        var seen: Set<String> = []
        return skills.filter { seen.insert($0.id).inserted }
    }

    /// A search says less of a skill than the browse does.
    func isSame(as other: HubSkill) -> Bool {
        guard name == other.name else { return false }
        if let identifier, let theirs = other.identifier { return identifier == theirs }
        guard let source, let theirs = other.source else { return true }
        return source == theirs
    }
}

/// One profile's look through Hermes's skills hub. Reading only: the hub's own `install` skips
/// Hermes's questions, so adding one is asked of the main Bot (`AppModel.askToAdd`). What was
/// browsed stays, and a search goes through it at once while the hub's slower answer comes.
@MainActor
@Observable
public final class SkillHub {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    public let profile: String
    /// Of what's shown: the search while there are words, or the browse. `skills` can have some in
    /// any of them.
    public var phase: Phase { words.isEmpty ? browsing : searching }
    public private(set) var skills: [HubSkill] = []
    /// The next page didn't come. What's here stays.
    public private(set) var problem: String?
    public private(set) var isLoadingMore = false
    public var hasMore: Bool { words.isEmpty && browsing == .ready && page < pages }

    private var words = ""
    private var browsing = Phase.loading
    private var searching = Phase.loading
    private var browsed: [HubSkill] = []
    private var found: [HubSkill] = []
    private var page = 0
    private var pages = 0
    /// Only the latest search counts.
    @ObservationIgnored private var asked = 0
    @ObservationIgnored private var firstPage: Task<Void, Never>?

    private let auth: @MainActor () -> AuthSession?
    private let channel: @MainActor () -> JSONRPCChannel?

    init(
        profile: String, auth: @escaping @MainActor () -> AuthSession?,
        channel: @escaping @MainActor () -> JSONRPCChannel?
    ) {
        self.profile = profile
        self.auth = auth
        self.channel = channel
    }

    /// Shows what's here already that matches, asking the hub nothing.
    public func filter(_ query: String) {
        asked += 1
        words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        found = []
        searching = .loading
        show()
    }

    /// Looks for `query`, or browses without one.
    public func look(_ query: String = "") async {
        filter(query)
        guard !words.isEmpty else { return await browse() }
        let mine = asked
        do {
            let (skills, isPartial) = try await search(words)
            guard mine == asked else { return }
            found = skills
            searching = isPartial ? .failed(String(localized: "Some sources timed out.")) : .ready
        } catch {
            guard mine == asked, !Task.isCancelled else { return }
            searching = .failed(Self.describe(error))
        }
        show()
    }

    /// The next page while browsing. A search has only one.
    public func more() async {
        guard hasMore, !isLoadingMore else { return }
        isLoadingMore = true
        problem = nil
        do {
            let (skills, pages) = try await read(page: page + 1)
            page += 1
            self.pages = pages
            browsed = HubSkill.unique(browsed + skills)
        } catch {
            problem = Self.describe(error)
        }
        isLoadingMore = false
        show()
    }

    /// The first page, once. Kept even when a search starts meanwhile.
    private func browse() async {
        if browsing == .ready, !browsed.isEmpty { return }
        if let firstPage { return await firstPage.value }
        let task = Task {
            browsing = .loading
            do {
                (browsed, pages) = try await read(page: 1)
                page = 1
                browsing = .ready
            } catch {
                browsing = .failed(Self.describe(error))
            }
            firstPage = nil
            show()
        }
        firstPage = task
        await task.value
    }

    private func show() {
        guard !words.isEmpty else {
            skills = browsed
            return
        }
        let needles = MessageSearch.fold(words).split(whereSeparator: \.isWhitespace)
        let kept = browsed.filter { skill in
            let text = MessageSearch.fold("\(skill.name) \(skill.summary ?? "")")
            return needles.allSatisfy { text.contains($0) }
        }
        skills = HubSkill.unique(kept + found.filter { hit in !browsed.contains { $0.isSame(as: hit) } })
    }

    // MARK: - Asking

    private struct Offline: Error {}

    private func read(page: Int) async throws -> ([HubSkill], Int) {
        guard let channel = channel() else { throw Offline() }
        let answer = try await channel.call(
            "skills.manage",
            params: ["action": "browse", "page": .number(Double(page)), "profile": .string(profile)],
            timeout: .seconds(60))
        return (try HubSkill.rows(answer["items"]), answer["total_pages"]?.intValue ?? 1)
    }

    /// The dashboard's route says where each came from. Older gateways lack it.
    private func search(_ words: String) async throws -> ([HubSkill], isPartial: Bool) {
        guard let auth = auth(), let channel = channel() else { throw Offline() }
        do {
            let answer = try await auth.json(
                JSONValue.self,
                path: "/api/skills/hub/search?profile=\(Self.escape(profile))&q=\(Self.escape(words))&limit=20",
                timeout: 60)
            var isPartial = false
            if case .array(let late)? = answer["timed_out"] ?? answer["timedOut"] { isPartial = !late.isEmpty }
            return (try HubSkill.rows(answer["results"]), isPartial)
        } catch GatewayError.http(status: 404, _), GatewayError.http(status: 405, _) {
            let answer = try await channel.call(
                "skills.manage",
                params: ["action": "search", "query": .string(words), "profile": .string(profile)],
                timeout: .seconds(60))
            return (try HubSkill.rows(answer["results"]), false)
        }
    }

    private static func escape(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? text
    }

    private static func describe(_ error: any Error) -> String {
        error is Offline
            ? String(localized: "Reconnect to Hermes and try again.") : AppModel.describe(error)
    }
}
