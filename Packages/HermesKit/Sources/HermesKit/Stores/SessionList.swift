import Foundation
import Observation

/// One independent session in the Sessions list.
public struct SessionRow: Identifiable, Hashable, Sendable {
    public let ref: SessionRef
    public var title: String?
    public var preview: String?
    public var lastActive: Date?
    public var isRunning = false
    /// Marked on this device (`SessionMarks`).
    public var isPinned = false
    public var isArchived = false
    /// Made here, and not listed by the gateway yet.
    var isNew = false
    /// How many messages the gateway has stored, when it says.
    var messages: Int?

    public var id: Contact.ID { ref.id }

    /// Its title, or else how it starts.
    public var name: String {
        title ?? preview.map { String($0.prefix(80)) } ?? String(localized: "New Session")
    }
}

/// The Bots' independent sessions, as the gateway lists them, and which one is open. Read only
/// while the list shows: each Bot's is a request on the gateway's one-at-a-time lane.
@MainActor
@Observable
public final class SessionList {
    /// A Bot whose sessions are listed. `botChats`: its Bot Chats, which never are.
    struct Source {
        let profile: String
        let name: String
        let botChats: Set<String>
    }

    public private(set) var rows: [SessionRow] = []
    public private(set) var isLoading = false
    public private(set) var hasLoaded = false
    /// Why the last read left something out. What was listed stays.
    public private(set) var problem: String?
    /// The session open in Sessions, kept apart from the Bot open in Bots.
    public var selectedID: Contact.ID = SessionRef.newID {
        didSet {
            // Any choice, New Session again included, is over the one to go back to.
            restoring = nil
            if !isResetting { selected?(selectedID) }
        }
    }
    /// Told of each session chosen, to remember it (`SessionMarks.lastOpen`).
    @ObservationIgnored var selected: ((Contact.ID) -> Void)?
    /// Whether New Session is untouched, so going back to this session takes nothing away.
    @ObservationIgnored var canRestore: ((Contact.ID) -> Bool)?
    /// The session open last time, until the gateway lists it.
    @ObservationIgnored private var restoring: Contact.ID?
    @ObservationIgnored private var isResetting = false
    /// The Bot you last chose for new sessions, by profile.
    public internal(set) var chosenProfile: String?
    /// Files waiting in New Session, by the Bot they were added for. Only while the app runs, as in
    /// any chat's box.
    var newSessionFiles: [String: [Attachment]] = [:]
    /// The model and thinking picked for the next session, by the Bot's profile. Each is observed
    /// by itself; this only keeps them (`AppModel.startSettings`).
    @ObservationIgnored var startSettings: [String: StartSettings] = [:]
    /// New Session is on screen and can ask about a pricier model.
    @ObservationIgnored public var asksAboutModels = false
    /// A Bot has more sessions than were read.
    public var hasMore: Bool { !longer.isEmpty }
    private var longer: Set<String> = []

    /// The link whose Hermes can't copy sessions, so the menu says so instead of failing again.
    @ObservationIgnored weak var copiesMissing: JSONRPCChannel?
    /// Sessions being copied now (`AppModel.duplicateSession`).
    @ObservationIgnored var copying: Set<Contact.ID> = []

    /// The list is on screen, so changes on the gateway are read.
    @ObservationIgnored public var isShown = false

    private let sources: @MainActor () -> [Source]
    private let channel: @MainActor () -> JSONRPCChannel?
    /// A session kept though the gateway doesn't list it: it's replying, or holds something unsent.
    private let keeps: @MainActor (Contact.ID) -> Bool
    /// A session marked here under this ID, which it keeps once Hermes compresses it.
    private let isMarked: @MainActor (Contact.ID) -> Bool
    /// How many pages of each Bot's sessions are read.
    @ObservationIgnored private var pages = 1
    /// Bots whose whole list came back empty once, and not yet twice.
    @ObservationIgnored private var emptied: Set<String> = []
    /// Reads asked for while one ran, or in a moment (`refreshSoon`).
    @ObservationIgnored private var queued: Set<String> = []
    @ObservationIgnored private var queuesAll = false
    @ObservationIgnored private var soon: Task<Void, Never>?
    /// Another gateway's sessions: a read under way for the last one's is dropped.
    @ObservationIgnored private var generation = 0

    init(
        sources: @escaping @MainActor () -> [Source], channel: @escaping @MainActor () -> JSONRPCChannel?,
        keeps: @escaping @MainActor (Contact.ID) -> Bool, isMarked: @escaping @MainActor (Contact.ID) -> Bool
    ) {
        self.sources = sources
        self.channel = channel
        self.keeps = keeps
        self.isMarked = isMarked
    }

    // MARK: - Reading

    /// Reads the sessions of `profiles`, or of every Bot.
    public func refresh(only profiles: Set<String>? = nil) async {
        guard !isLoading else { return enqueue(profiles) }
        guard let channel = channel() else { return }
        let run = generation
        isLoading = true
        var problems: [String] = []
        let sources = self.sources()
        for source in sources where profiles?.contains(source.profile) != false {
            do {
                let (found, isLonger) = try await read(source, on: channel)
                guard run == generation else { return }
                guard self.channel() === channel else { break }
                if let note = adopt(found, from: source) { problems.append(note) }
                if isLonger { longer.insert(source.profile) } else { longer.remove(source.profile) }
            } catch {
                guard run == generation else { return }
                guard self.channel() === channel else { break }
                problems.append("\(source.name): \(AppModel.describe(error))")
            }
        }
        isLoading = false
        if self.channel() === channel {
            hasLoaded = true
            problem = problems.first
            if profiles == nil, !sources.isEmpty {
                // Bots that are gone take their sessions with them.
                let listed = Set(sources.map(\.profile))
                rows.removeAll { !listed.contains($0.ref.profile) && $0.id != selectedID && !keeps($0.id) }
                goBack()
            }
        }
        await runQueued()
    }

    /// Goes back to `id` once this gateway lists it. One that's gone, or isn't among the sessions
    /// first read, leaves New Session.
    func restore(_ id: Contact.ID?) {
        guard selectedID == SessionRef.newID, let id, SessionRef(id: id) != nil else { return }
        restoring = id
    }

    /// Once the user starts a drop or chooses a Bot, a late roster read mustn't take the draft away.
    public func keepNewSessionOpen() {
        guard restoring != nil, selectedID == SessionRef.newID else { return }
        restoring = nil
        selected?(SessionRef.newID)
    }

    private func goBack() {
        guard let id = restoring else { return }
        restoring = nil
        if rows.contains(where: { $0.id == id }), canRestore?(id) == true { selectedID = id }
    }

    /// Reads once more in a moment, as changes come several at a time.
    func refreshSoon(_ profiles: Set<String>?) {
        guard isShown else { return }
        enqueue(profiles)
        guard soon == nil else { return }
        soon = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1))
            guard let self, !Task.isCancelled else { return }
            soon = nil
            await runQueued()
        }
    }

    public func showMore() async {
        pages += 1
        await refresh()
    }

    private func enqueue(_ profiles: Set<String>?) {
        if let profiles { queued.formUnion(profiles) } else { queuesAll = true }
    }

    private func runQueued() async {
        guard queuesAll || !queued.isEmpty, !isLoading else { return }
        let next = queuesAll ? nil : queued
        queued = []
        queuesAll = false
        await refresh(only: next)
    }

    /// The stored sessions, then the live ones, which say what's replying and what isn't stored yet.
    private func read(_ source: Source, on channel: JSONRPCChannel) async throws -> ([SessionRow], longer: Bool) {
        var found: [SessionRow] = []
        var isLonger = false
        for (scope, limit) in [("stored", 100), ("live", 200)] {
            var cursor: String?
            var seen: Set<String> = []
            for _ in 0..<pages {
                var params: [String: JSONValue] = [
                    "profile": .string(source.profile), "scope": .string(scope), "picker": true,
                    "include_hidden": false, "limit": .number(Double(limit)),
                ]
                if let cursor { params["cursor"] = .string(cursor) }
                let page = try await channel.call("session.list", params: .object(params))
                for row in try Self.rows(in: page, of: source, known: isKnown) {
                    if let index = found.firstIndex(where: { $0.id == row.id }) {
                        found[index].isRunning = found[index].isRunning || row.isRunning
                    } else {
                        found.append(row)
                    }
                }
                cursor = page["next_cursor"]?.stringValue?.nonBlank
                guard let next = cursor, seen.insert(next).inserted else {
                    cursor = nil
                    break
                }
            }
            if cursor != nil { isLonger = true }
        }
        return (found, isLonger)
    }

    private func isKnown(_ id: Contact.ID) -> Bool {
        id == selectedID || id == restoring || keeps(id) || isMarked(id) || rows.contains { $0.id == id }
    }

    /// Where a chat you have with a Bot comes from. Messaging apps, routines and helpers stay out.
    private static let origins: Set<String> = ["web", "webui", "webapp", "tui", "cli", "desktop", "local", "gui"]

    /// The independent sessions in a `session.list` page. `known`: one already listed here, which
    /// shows though it's empty, and keeps the ID it's listed under after Hermes compresses it into
    /// a new session.
    static func rows(
        in page: JSONValue, of source: Source, known: @MainActor (Contact.ID) -> Bool
    ) throws -> [SessionRow] {
        guard case .array(let sessions)? = page["sessions"] else { throw GatewayError.invalidResponse }
        return sessions.compactMap { session in
            guard session["hidden"]?.boolValue != true, session["archived"]?.boolValue != true,
                session["title"]?.stringValue != BotChat.title,
                let origin = session["source"]?.stringValue, Self.origins.contains(origin)
            else { return nil }
            let root = session["id"]?.stringValue?.nonBlank
            // The session it goes on in, once compressed.
            let ids = [root, session["resolved_id"]?.stringValue?.nonBlank].compactMap(\.self)
            guard !ids.contains(where: source.botChats.contains) else { return nil }
            let refs = ids.compactMap { SessionRef(profile: source.profile, storedID: $0) }
            guard let ref = refs.first(where: { known($0.id) }) ?? refs.last else { return nil }
            let title = session["title"]?.stringValue?.nonBlank ?? session["root_title"]?.stringValue?.nonBlank
            let preview = session["preview"]?.stringValue?.nonBlank
            let isRunning = session["running"]?.boolValue == true
            if session["message_count"]?.intValue == 0, !isRunning, title == nil, preview == nil, !known(ref.id) {
                return nil
            }
            var lastActive: Date?
            for key in ["last_active_at", "last_active", "started_at"] where lastActive == nil {
                if case .number(let seconds)? = session[key] { lastActive = Date(timeIntervalSince1970: seconds) }
            }
            return SessionRow(
                ref: ref, title: title, preview: preview, lastActive: lastActive, isRunning: isRunning,
                messages: session["message_count"]?.intValue)
        }
    }

    /// Puts `found` in place of what was listed for the Bot. Says why when it doesn't.
    private func adopt(_ found: [SessionRow], from source: Source) -> String? {
        let mine = rows.filter { $0.ref.profile == source.profile }
        // Several sessions gone at once is more often a gateway still starting than a clean-out:
        // they go once it says so twice.
        if found.isEmpty, mine.count(where: { !$0.isNew }) > 1, emptied.insert(source.profile).inserted {
            return String(localized: "\(source.name): Hermes listed no sessions, so the last list still shows.")
        }
        if !found.isEmpty { emptied.remove(source.profile) }
        let listed = Set(found.map(\.id))
        let kept = mine.filter { !listed.contains($0.id) && ($0.isNew || $0.id == selectedID || keeps($0.id)) }
        rows = rows.filter { $0.ref.profile != source.profile } + found + kept
        return nil
    }

    // MARK: - Changes made here

    func add(_ row: SessionRow) {
        guard !rows.contains(where: { $0.id == row.id }) else { return }
        rows.append(row)
    }

    func reset() {
        generation += 1
        soon?.cancel()
        soon = nil
        queued = []
        queuesAll = false
        emptied = []
        copiesMissing = nil
        copying = []
        newSessionFiles = [:]
        // A start waiting for a yes gets its no, and stops there.
        for settings in startSettings.values { settings.answerConfirmation(false) }
        startSettings = [:]
        longer = []
        pages = 1
        rows = []
        isLoading = false
        hasLoaded = false
        problem = nil
        isResetting = true
        selectedID = SessionRef.newID
        isResetting = false
    }

    #if DEBUG
        func showDemo(_ rows: [SessionRow]) {
            self.rows = rows
            hasLoaded = true
        }
    #endif
}
