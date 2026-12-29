import Foundation
import Observation

/// A Bot Chat that was started over, in Hermes's own app or the web client. Hermes keeps it, archived
/// and without its "Bot Chat" name, so only its ID finds it again. None of its words are kept here.
public struct EarlierBotChat: Codable, Equatable, Identifiable, Sendable {
    /// The stored session's ID.
    public let id: String
    public let startedAt: Date?
    /// When it ended, or when this device noticed if the gateway doesn't say.
    public let endedAt: Date

    public init(id: String, startedAt: Date?, endedAt: Date) {
        self.id = id
        self.startedAt = startedAt
        self.endedAt = endedAt
    }
}

/// The chats this device saw each Bot leave behind, by profile. Hermes can't list them: a retired Bot
/// Chat looks like any untitled session you archived, so only one that was seen as the Bot's own chat
/// is kept. Part of `SessionMarks`, so it's kept for each gateway and goes on signing out.
@MainActor
@Observable
public final class BotHistory {
    private struct Stored: Codable, Equatable {
        /// Each Bot's chat, as last seen.
        var current: [String: String] = [:]
        /// Chats a Bot no longer has, and when that was seen, until the gateway says why.
        var unconfirmed: [String: [String: Date]] = [:]
        var earlier: [String: [EarlierBotChat]] = [:]
        /// Chats New Chat asked to end, until the gateway has said how that went. Optional, so what
        /// was kept before it still loads.
        var starting: [String: String]?
    }

    private static let limit = 500

    private var stored = Stored()
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var storageKey: String?
    @ObservationIgnored var isConfirming = false
    /// Requests in flight, keyed by profile and chat. IDs can repeat across profiles.
    @ObservationIgnored var settling: Set<[String]> = []

    init(defaults: UserDefaults) {
        self.defaults = defaults
    }

    /// Newest first.
    func earlier(of profile: String) -> [EarlierBotChat] {
        (stored.earlier[profile] ?? []).sorted { $0.endedAt > $1.endedAt }
    }

    var unconfirmed: [(profile: String, id: String, seen: Date)] {
        stored.unconfirmed.flatMap { profile, chats in chats.map { (profile, $0.key, $0.value) } }
    }

    /// The gateway lists `id` as the chat of `profile`. The one before it may have been started over,
    /// or only compressed into another session.
    func saw(_ id: String, of profile: String, at now: Date = .now) {
        // A list read before the archive landed can still name the old chat.
        guard stored.earlier[profile]?.contains(where: { $0.id == id }) != true else { return }
        change {
            let earlier = $0.earlier[profile] ?? []
            if let last = $0.current[profile], last != id, !earlier.contains(where: { $0.id == last }) {
                $0.unconfirmed[profile, default: [:]][last] = now
            }
            $0.current[profile] = id
            $0.unconfirmed[profile]?[id] = nil
        }
    }

    /// What the gateway said about a chat a Bot no longer has: `nil` when it wasn't started over.
    func settle(_ id: String, of profile: String, as chat: EarlierBotChat?) {
        change {
            // It's the Bot's chat again, or was settled meanwhile.
            guard $0.unconfirmed[profile]?.removeValue(forKey: id) != nil else { return }
            guard let chat, $0.earlier[profile]?.contains(where: { $0.id == id }) != true else { return }
            let all = ($0.earlier[profile] ?? []) + [chat]
            $0.earlier[profile] = Array(all.sorted { $0.endedAt > $1.endedAt }.prefix(Self.limit))
        }
    }

    func isEarlier(_ id: String, of profile: String) -> Bool {
        stored.earlier[profile]?.contains { $0.id == id } == true
    }

    /// `id` is the chat of `profile` after all.
    func isCurrentAgain(_ id: String, of profile: String) {
        change { $0.earlier[profile]?.removeAll { $0.id == id } }
    }

    // MARK: - New Chat

    /// The chat of `profile` that New Chat asked to end, while how that went isn't known.
    func starting(of profile: String) -> String? { stored.starting?[profile] }

    var allStarting: [(profile: String, chat: String)] {
        (stored.starting ?? [:]).map { (profile: $0.key, chat: $0.value) }
    }

    func start(_ id: String, of profile: String) {
        change { $0.starting = ($0.starting ?? [:]).merging([profile: id]) { $1 } }
    }

    func stopStarting(_ id: String, of profile: String) {
        change {
            let left = ($0.starting ?? [:]).filter { $0.key != profile || $0.value != id }
            $0.starting = left.isEmpty ? nil : left
        }
    }

    /// The gateway confirmed that `chat` is over. One write, so a quit can't leave it half known.
    func retire(_ chat: EarlierBotChat, of profile: String) {
        change {
            let left = ($0.starting ?? [:]).filter { $0.key != profile || $0.value != chat.id }
            $0.starting = left.isEmpty ? nil : left
            $0.unconfirmed[profile]?[chat.id] = nil
            if $0.current[profile] == chat.id { $0.current[profile] = nil }
            let others = ($0.earlier[profile] ?? []).filter { $0.id != chat.id }
            $0.earlier[profile] = Array(
                (others + [chat]).sorted { $0.endedAt > $1.endedAt }.prefix(Self.limit))
        }
    }

    func renameProfile(from old: String, to new: String) {
        guard old != new else { return }
        change {
            if let id = $0.starting?.removeValue(forKey: old) { $0.starting?[new] = id }
            if let id = $0.current.removeValue(forKey: old) { $0.current[new] = id }
            if let chats = $0.unconfirmed.removeValue(forKey: old) {
                $0.unconfirmed[new, default: [:]].merge(chats) { first, _ in first }
            }
            if let chats = $0.earlier.removeValue(forKey: old) { $0.earlier[new, default: []] += chats }
        }
    }

    private func change(_ edit: (inout Stored) -> Void) {
        var next = stored
        edit(&next)
        guard next != stored else { return }
        stored = next
        guard let storageKey else { return }
        defaults.set(try? JSONEncoder().encode(stored), forKey: storageKey)
    }

    // MARK: - This device

    func load(under key: String) {
        storageKey = key + "-history"
        stored =
            defaults.data(forKey: key + "-history").flatMap { try? JSONDecoder().decode(Stored.self, from: $0) }
            ?? Stored()
    }

    func clear() {
        if let storageKey { defaults.removeObject(forKey: storageKey) }
        unload()
    }

    func unload() {
        storageKey = nil
        stored = Stored()
    }
}

// MARK: - Reading one

/// One message of an earlier chat, as the reader shows it.
public struct BotHistoryMessage: Identifiable, Equatable, Sendable {
    public enum Author: Equatable, Sendable {
        case you, bot
        /// A routine, a background task or another Bot, by name.
        case other(String)
    }

    /// Stays the same as older messages are added before it.
    public let id: Int
    public let author: Author
    public let text: String
    /// The names of the files sent with it.
    public let files: [String]
    public let date: Date?

    init?(_ item: TranscriptItem, id: Int) {
        var files: [String] = []
        switch item.content {
        case .user(let words):
            let split = AttachmentRef.split(InjectedContext.strip(words))
            author = .you
            text = split.text
            files = split.attachments.map(\.name)
        case .assistant(let words):
            author = .bot
            // A file the Bot sent is a line naming its path on the gateway.
            text = words.components(separatedBy: "\n").filter { line in
                let bare = line.trimmingCharacters(in: .whitespaces)
                guard bare.hasPrefix("MEDIA:") else { return true }
                files.append((String(bare.dropFirst(6)) as NSString).lastPathComponent)
                return false
            }.joined(separator: "\n")
        case .routine(let name, let output): (author, text) = (.other(name), output)
        case .background(_, let result): (author, text) = (.other(String(localized: "Background task")), result)
        case .botMessage(let from, let words, _): (author, text) = (.other(from), words)
        default: return nil
        }
        guard text.nonBlank != nil || !files.isEmpty else { return nil }
        self.id = id
        self.files = files
        date = item.date
    }
}

/// An earlier chat's messages, as far back as they've been read. Oldest first.
public struct BotHistoryTranscript: Equatable, Sendable {
    public fileprivate(set) var messages: [BotHistoryMessage] = []
    /// There are older messages.
    public fileprivate(set) var isCut = false
    /// Where the next page starts. Without one, a cut chat can't be read further back.
    fileprivate var cursor: String?
    fileprivate var used: Set<String> = []

    public var canReadOlder: Bool { isCut && cursor != nil }

    /// The messages that have every word of `query`, oldest first; none for a query too short to use.
    @concurrent public func matches(_ query: String) async -> [Int] {
        guard let search = SpelledSearch(query) else { return [] }
        var found: [Int] = []
        for message in messages {
            if Task.isCancelled { return [] }
            let words = ([MessageSearch.plain(message.text)] + message.files).joined(separator: "\n")
            if search.matches(in: words) != nil { found.append(message.id) }
        }
        return found
    }

    /// The end of the chat as words to start from, for a message box.
    func context() -> BranchContext? {
        let items = messages.compactMap { message -> TranscriptItem? in
            switch message.author {
            case .you: TranscriptItem(id: message.id, content: .user(message.text))
            case .bot: TranscriptItem(id: message.id, content: .assistant(message.text))
            case .other: nil
            }
        }
        guard let last = items.last else { return nil }
        return BranchContext(items: items, upTo: last.id, historyCut: isCut, from: "an earlier chat with you")
    }

    /// The chat as Markdown, with the keys and passwords it recognises taken out.
    public func markdown(botName: String, title: String) -> String {
        var parts = ["# \(botName): \(title)"]
        if isCut { parts.append("_" + String(localized: "Older messages aren't in this file.") + "_") }
        for message in messages {
            let name =
                switch message.author {
                case .you: String(localized: "You")
                case .bot: botName
                case .other(let name): name
                }
            let time = message.date.map { " · " + $0.formatted(date: .abbreviated, time: .shortened) } ?? ""
            parts.append("## \(name)\(time)")
            if let words = message.text.nonBlank { parts.append(words) }
            if !message.files.isEmpty { parts.append(message.files.map { "- \($0)" }.joined(separator: "\n")) }
        }
        return BranchContext.withoutSecrets(parts.joined(separator: "\n\n")) + "\n"
    }
}

/// Reads one Bot's earlier chats over HTTP. It never attaches to a chat, so nothing about it changes.
@MainActor public struct BotHistoryReader {
    static let pageLimit = 500

    let profile: String
    let fetch: @MainActor (String) async throws -> JSONValue
    /// Still the gateway, sign-in and Bot it was made for.
    let isCurrent: @MainActor () -> Bool

    /// The newest messages of `chat`, or `transcript` with the page before it added.
    public func read(
        _ chat: EarlierBotChat, before transcript: BotHistoryTranscript? = nil
    ) async throws -> BotHistoryTranscript {
        guard isCurrent() else { throw GatewayError.disconnected }
        guard ![".", "..", ""].contains(chat.id) else { throw GatewayError.invalidResponse }
        var path =
            "/api/sessions/\(GatewayRoutines.escape(chat.id))/messages?profile=\(GatewayRoutines.escape(profile))"
            + "&order=latest&limit=\(Self.pageLimit)&inline_images=false"
        var next = BotHistoryTranscript()
        if let transcript {
            guard let cursor = transcript.cursor else { return transcript }
            path += "&before_cursor=\(GatewayRoutines.escape(cursor))"
            next.used = transcript.used.union([cursor])
        }
        let page = try await fetch(path)
        try Task.checkCancellation()
        guard isCurrent() else { throw GatewayError.disconnected }
        let cursor = page["pagination"]?["next_cursor"]?.stringValue?.nonBlank
        guard case .array(let rows)? = page["messages"] else { throw GatewayError.invalidResponse }
        // Another Bot's, or the same page over and over, which would never end.
        if let named = page["profile"]?.stringValue?.nonBlank, named != profile { throw GatewayError.invalidResponse }
        if let cursor, next.used.contains(cursor) { throw GatewayError.invalidResponse }

        // In the order they were written, whichever way the gateway sent them.
        let history = rows.compactMap(HistoryMessage.init(storedRow:)).enumerated()
            .sorted { ($0.element.timestamp ?? 0, $0.offset) < ($1.element.timestamp ?? 0, $1.offset) }
            .map(\.element)
        let items = ThreadState(history: history, running: false).items
        let start = (transcript?.messages.first?.id ?? 0) - items.count
        let added = items.enumerated().compactMap { BotHistoryMessage($0.element, id: start + $0.offset) }
        next.messages = added + (transcript?.messages ?? [])
        next.isCut = page["pagination"]?["has_more"]?.boolValue ?? (cursor != nil || rows.count >= Self.pageLimit)
        next.cursor = next.isCut ? cursor : nil
        return next
    }

    /// Everything before `transcript`, up to `pages` more pages.
    public func readAll(
        of chat: EarlierBotChat, from transcript: BotHistoryTranscript, pages: Int = 20
    ) async throws -> BotHistoryTranscript {
        var all = transcript
        for _ in 0..<pages where all.canReadOlder { all = try await read(chat, before: all) }
        return all
    }
}

// MARK: - The model

extension AppModel {
    /// Notes which chat each Bot has, and asks the gateway about any it no longer has. Only reads.
    /// Call it after each read of the Bot list, or a chat started over twice in between is missed.
    public func recordBotChats() async {
        await settleNewChats()
        guard !isDemo, isSignedIn, link.isOnline, let auth else { return }
        let history = sessionMarks.history
        for contact in contacts where contact.kind == .agent {
            if let id = contact.chatID { history.saw(id, of: contact.details?.profile ?? contact.id) }
        }
        guard !history.isConfirming else { return }
        history.isConfirming = true
        defer { history.isConfirming = false }
        for (profile, id, seen) in history.unconfirmed {
            let path = "/api/sessions/\(GatewayRoutines.escape(id))?profile=\(GatewayRoutines.escape(profile))"
            do {
                let record = try await auth.json(JSONValue.self, path: path)
                guard self.auth === auth, link.isOnline else { return }
                history.settle(id, of: profile, as: EarlierBotChat(retired: record, id: id, seen: seen))
            } catch GatewayError.http(status: 404, _) {
                guard self.auth === auth else { return }
                history.settle(id, of: profile, as: nil)
            } catch {
                // Asked again after the next read of the list.
                guard self.auth === auth, link.isOnline else { return }
            }
        }
    }

    /// The chats `bot` was started over from, newest first.
    public func earlierChats(of bot: Contact) -> [EarlierBotChat] {
        guard bot.kind == .agent else { return [] }
        #if DEBUG
            if isDemo { return DemoBotHistory.chats }
        #endif
        return sessionMarks.history.earlier(of: bot.details?.profile ?? bot.id).filter { $0.id != bot.chatID }
    }

    /// `nil` while there's no gateway to read from.
    public func historyReader(for bot: Contact) -> BotHistoryReader? {
        let profile = bot.details?.profile ?? bot.id
        #if DEBUG
            if isDemo {
                return BotHistoryReader(profile: profile, fetch: { _ in DemoBotHistory.page }, isCurrent: { true })
            }
        #endif
        guard bot.kind == .agent, let auth, link.isOnline else { return nil }
        return BotHistoryReader(
            profile: profile,
            fetch: { try await auth.json(JSONValue.self, path: $0) },
            isCurrent: { [weak self, weak auth] in
                guard let self, let auth, self.auth === auth, link.isOnline, !lock.isLocked else { return false }
                return contacts.contains { $0.id == bot.id && ($0.details?.profile ?? $0.id) == profile }
            })
    }

    /// Puts the end of an earlier chat in `bot`'s message box, after what's there, and asks for its
    /// chat to open. Nothing is sent. Answers whether there were words to add.
    public func continueEarlierChat(_ transcript: BotHistoryTranscript, with bot: Contact) -> Bool {
        guard isSignedIn, !lock.isLocked, contacts.contains(where: { $0.id == bot.id && $0.kind == .agent }),
            let text = transcript.context()?.text.nonBlank
        else { return false }
        appendToDraft(text, in: bot.id)
        drafts.save()
        requestedContactID = bot.id
        return true
    }
}

extension EarlierBotChat {
    static func isArchived(_ record: JSONValue) -> Bool {
        record["archived"]?.boolValue == true || record["archived"] == .number(1)
    }

    /// `nil` unless `record` is archived and without a title, which is how Hermes leaves a Bot Chat
    /// that was started over. A compressed one isn't archived.
    init?(retired record: JSONValue, id: String, seen: Date) {
        guard Self.isArchived(record), record["title"]?.stringValue?.nonBlank == nil else { return nil }
        func time(_ key: String) -> Date? {
            guard case .number(let seconds)? = record[key], seconds > 0 else { return nil }
            return Date(timeIntervalSince1970: seconds)
        }
        self.init(id: id, startedAt: time("started_at"), endedAt: time("ended_at") ?? seen)
    }
}

#if DEBUG
    /// The demo's one earlier chat, the same for each Bot.
    private enum DemoBotHistory {
        static let start = Date.now.addingTimeInterval(-9 * 86_400)
        static let chats = [
            EarlierBotChat(id: "demo-earlier", startedAt: start, endedAt: start.addingTimeInterval(5_400))
        ]
        static var page: JSONValue {
            let said = [
                ("user", "Can you plan the launch week?"),
                ("assistant", "Here's a first plan:\n\n- **Monday**: the announcement\n- **Wednesday**: a demo call"),
                ("user", "أضف يوم الخميس لمراجعة النتائج"),
                ("assistant", "تمت الإضافة. الخميس لمراجعة النتائج."),
            ]
            let rows = said.enumerated().map { index, line -> JSONValue in
                let time = start.timeIntervalSince1970 + Double(index) * 120
                return ["role": .string(line.0), "content": .string(line.1), "timestamp": .number(time)]
            }
            return ["messages": .array(rows)]
        }
    }
#endif
