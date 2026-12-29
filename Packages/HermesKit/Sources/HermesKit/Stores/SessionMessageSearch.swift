import Foundation
import Observation

/// A query's words, compared as the web compares them: ignoring case, accents, width and how Arabic
/// is typed (a missing hamza, ه for ة, ى for ي, a stretched word, either set of digits).
struct SpelledSearch: Sendable {
    let words: [String]
    /// The gateway's own search takes Arabic only as it's spelled, so those sessions are read too.
    let hasArabic: Bool

    init?(_ query: String) {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= MessageSearch.minimumLength else { return nil }
        words = trimmed.split(whereSeparator: \.isWhitespace).map { Self.fold(String($0)) }.filter { !$0.isEmpty }
        guard !words.isEmpty else { return nil }
        hasArabic = trimmed.unicodeScalars.contains { (0x0600...0x06FF).contains($0.value) }
    }

    static func fold(_ text: String) -> String { text.reduce(into: "") { $0 += fold($1) } }

    private static func fold(_ character: Character) -> String {
        if character.isASCII { return character.lowercased() }
        var folded = String.UnicodeScalarView()
        for scalar in character.lowercased().decomposedStringWithCompatibilityMapping.unicodeScalars {
            switch scalar.properties.generalCategory {
            case .nonspacingMark, .spacingMark, .enclosingMark: continue
            default: break
            }
            switch scalar.value {
            case 0x0621, 0x0640: continue  // ء and the stretch
            case 0x0649, 0x06CC: folded.append("\u{064A}")
            case 0x0629: folded.append("\u{0647}")
            case 0x06A9: folded.append("\u{0643}")
            case 0x0671: folded.append("\u{0627}")
            case 0x0660...0x0669, 0x06F0...0x06F9: folded.append(Unicode.Scalar(UInt8(0x30 + (scalar.value & 0xF))))
            default: folded.append(scalar)
            }
        }
        return String(folded)
    }

    /// Where the words are in `text` as written; `nil` unless it has them all.
    func matches(in text: String) -> [Range<String.Index>]? {
        let found = find(in: text)
        return found.missing ? nil : found.ranges
    }

    private func find(in text: String) -> (ranges: [Range<String.Index>], missing: Bool) {
        var folded: [UInt8] = []
        // For each byte of `folded`, the character it came from.
        var places: [String.Index] = []
        for index in text.indices {
            for byte in Self.fold(text[index]).utf8 {
                folded.append(byte)
                places.append(index)
            }
        }
        var ranges: [Range<String.Index>] = []
        var missing = false
        for word in words {
            let needle = Array(word.utf8)
            var from = 0
            var found = false
            while from + needle.count <= folded.count {
                guard folded[from] == needle[0], folded[from..<(from + needle.count)].elementsEqual(needle) else {
                    from += 1
                    continue
                }
                found = true
                let last = places[from + needle.count - 1]
                ranges.append(places[from]..<text.index(after: last))
                from += needle.count
            }
            if !found { missing = true }
        }
        return (ranges.sorted { $0.lowerBound < $1.lowerBound }, missing)
    }

    /// One line of `plain` around its first match, short enough for a row.
    func snippet(of plain: String, around first: String.Index) -> (text: String, matches: [Range<String.Index>]) {
        var start = plain.startIndex
        if plain.distance(from: plain.startIndex, to: first) > 40 {
            start = plain.index(first, offsetBy: -24)
            if let space = plain[start..<first].firstIndex(of: " ") { start = plain.index(after: space) }
        }
        let end = plain.index(start, offsetBy: 160, limitedBy: plain.endIndex) ?? plain.endIndex
        let text =
            (start > plain.startIndex ? "…" : "") + plain[start..<end] + (end < plain.endIndex ? "…" : "")
        return (text, find(in: text).ranges)
    }
}

/// A message as the search reads it.
private struct SessionLine: Sendable {
    let itemID: Int?
    let isMine: Bool
    let date: Date?
    let plain: String

    /// `loaded`: these are the items on screen, so a hit can go straight to one.
    static func lines(of items: [TranscriptItem], loaded: Bool) -> [SessionLine] {
        items.compactMap { item in
            let text: String
            let isMine: Bool
            switch item.content {
            case .user(let words): (text, isMine) = (words, true)
            case .assistant(let words): (text, isMine) = (words, false)
            default: return nil
            }
            return SessionLine(itemID: loaded ? item.id : nil, isMine: isMine, date: item.date, plain: text)
        }
    }

    /// The newest that has every word. Off the main thread: a long session takes a moment to read.
    @concurrent static func newest(
        in lines: [SessionLine], of id: Contact.ID, search: SpelledSearch
    ) async -> MessageHit? {
        for line in lines.reversed() {
            if Task.isCancelled { return nil }
            let plain = MessageSearch.plain(line.plain)
            guard let first = search.matches(in: plain)?.first else { continue }
            let snippet = search.snippet(of: plain, around: first.lowerBound)
            let needle = MessageSearch.fold(snippet.text).split { !$0.isLetter && !$0.isNumber }.map(String.init)
            return MessageHit(
                contactID: id, itemID: line.itemID, author: line.isMine ? .you : .agent, date: line.date,
                snippet: snippet.text, matches: snippet.matches, needle: needle.filter { $0.count >= 2 })
        }
        return nil
    }
}

/// Search Messages in Sessions: looks inside the sessions listed, on every profile. Off until you
/// ask. What's open is read here; the gateway's own search answers for the rest, and where it can't
/// (Arabic spelled another way, an older Hermes) a few sessions are read at a time.
@MainActor
@Observable
public final class SessionMessageSearch {
    public enum Phase: Equatable, Sendable {
        case off, searching, done
        case failed(String)
    }

    public private(set) var phase = Phase.off
    /// The best match in each session, by its ID.
    public private(set) var hits: [Contact.ID: MessageHit] = [:]
    /// What wasn't covered, a sentence each.
    public private(set) var limits: [String] = []
    /// Sessions that can still be read (`searchMore`).
    public var more: Int { unread.count }

    /// Sessions read message by message for one answer.
    static let readLimit = 12

    private var unread: [SessionRow] = []
    @ObservationIgnored private var failedReads = 0
    @ObservationIgnored private var cutReads = 0
    @ObservationIgnored private var said: [String] = []
    @ObservationIgnored private var search: SpelledSearch?
    @ObservationIgnored private var task: Task<Void, Never>?

    public init() {}

    public var isOn: Bool { phase != .off }

    /// Searches for `query`, `pause` after the last call: typing calls again.
    public func start(_ query: String, in model: AppModel, pause: Duration = .zero) {
        clear()
        guard let search = SpelledSearch(query) else {
            // Too short yet: it goes on once there's more.
            phase = .done
            return
        }
        self.search = search
        phase = .searching
        let words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        task = Task { [weak self, weak model] in
            if pause > .zero { guard (try? await Task.sleep(for: pause)) != nil else { return } }
            guard let self, let model, !Task.isCancelled else { return }
            await run(words, search, in: model)
        }
    }

    /// Reads the next few of the sessions not covered yet.
    public func searchMore(in model: AppModel) {
        guard let search, phase == .done, !unread.isEmpty else { return }
        phase = .searching
        task = Task { [weak self, weak model] in
            guard let self, let model else { return }
            let link = model.channel
            await read(search, in: model, on: link)
            finish(in: model, on: link)
        }
    }

    /// Keeps what was found so far.
    public func stop() {
        guard phase == .searching else { return }
        task?.cancel()
        task = nil
        phase = .done
    }

    public func reset() {
        clear()
        phase = .off
    }

    private func clear() {
        task?.cancel()
        task = nil
        search = nil
        hits = [:]
        limits = []
        said = []
        unread = []
        failedReads = 0
        cutReads = 0
    }

    private func run(_ query: String, _ search: SpelledSearch, in model: AppModel) async {
        let link = model.channel
        let profiles = Set(model.contacts.filter { $0.kind == .agent }.map { $0.details?.profile ?? $0.id })
        var pending: [SessionRow] = []
        // Only what this gateway lists now, of the profiles you can use.
        for row in model.sessionRows where profiles.contains(row.ref.profile) {
            if let thread = model.threads[row.id] {
                // A message just sent may not be in the gateway's index yet.
                let lines = SessionLine.lines(of: thread.state.items, loaded: true)
                let hit = await SessionLine.newest(in: lines, of: row.id, search: search)
                guard !Task.isCancelled else { return }
                if let hit {
                    hits[row.id] = hit
                    continue
                }
                if thread.hasFullHistory { continue }
            }
            pending.append(row)
        }
        guard !model.isDemo, !pending.isEmpty else {
            phase = .done
            return
        }
        guard model.link.isOnline, link != nil else {
            limits = [String(localized: "Offline. Only messages loaded on this device were searched.")]
            phase = .done
            return
        }

        var failures = 0
        var toRead: [SessionRow] = []
        let groups = Dictionary(grouping: pending, by: \.ref.profile).sorted { $0.key < $1.key }
        for (profile, rows) in groups {
            do {
                let found = try await model.searchSessions(on: profile, for: query)
                guard !Task.isCancelled, model.channel === link else { return finish(in: model, on: link) }
                let plain = MessageSearch(query)
                for row in rows {
                    guard let plain,
                        let hit = found.lazy.filter({ $0.isInBotChat(row.ref.storedID) })
                            .compactMap({ $0.hit(in: row.id, query: plain) }).first
                    else {
                        if search.hasArabic { toRead.append(row) }
                        continue
                    }
                    hits[row.id] = hit
                }
                if found.count >= GatewaySearch.resultLimit {
                    let name = model.sessionBotName(profile)
                    said.append(String(localized: "\(name): there were too many matches to show them all."))
                }
            } catch GatewayError.http(status: let status, let message)
                where (status == 404 && message?.hasPrefix("Profile") != true) || status == 405
            {
                // An older Hermes without the search: its sessions are read instead.
                toRead += rows
            } catch {
                guard !Task.isCancelled else { return }
                failures += 1
                said.append(String(localized: "\(model.sessionBotName(profile)): couldn't search these messages."))
            }
        }
        if failures == groups.count, hits.isEmpty {
            phase = .failed(String(localized: "Couldn't search messages."))
            return
        }
        unread = toRead.sorted { ($0.lastActive ?? .distantPast) > ($1.lastActive ?? .distantPast) }
        await read(search, in: model, on: link)
        finish(in: model, on: link)
    }

    private func read(_ search: SpelledSearch, in model: AppModel, on link: JSONRPCChannel?) async {
        guard let link else { return }
        for _ in 0..<Self.readLimit {
            guard !Task.isCancelled, model.channel === link, let row = unread.first else { return }
            // Read without attaching, so nothing about the session changes.
            let history = await BotChat.newestMessages(
                profile: row.ref.profile, sessionID: row.ref.storedID, on: link)
            guard !Task.isCancelled, model.channel === link else { return }
            var hit: MessageHit?
            if let history {
                let items = ThreadState(history: history, running: false).items
                hit = await SessionLine.newest(
                    in: SessionLine.lines(of: items, loaded: false), of: row.id, search: search)
                guard !Task.isCancelled else { return }
                if hit == nil, history.count >= 200 { cutReads += 1 }
            } else {
                failedReads += 1
            }
            unread.removeAll { $0.id == row.id }
            if let hit { hits[row.id] = hit }
        }
    }

    private func finish(in model: AppModel, on link: JSONRPCChannel?) {
        guard !Task.isCancelled else { return }
        guard model.channel === link else {
            hits = [:]
            unread = []
            limits = []
            phase = .failed(String(localized: "The connection changed. Search again."))
            return
        }
        var limits = said
        if failedReads > 0 { limits.append(String(localized: "\(failedReads) sessions couldn't be read.")) }
        if cutReads > 0 {
            limits.append(String(localized: "Only the newest messages were searched in \(cutReads) long sessions."))
        }
        self.limits = limits
        phase = .done
    }
}

extension AppModel {
    fileprivate func sessionBotName(_ profile: String) -> String {
        contacts.first { $0.kind == .agent && ($0.details?.profile ?? $0.id) == profile }?.name ?? profile
    }

    /// One profile's matches, from the search Bot Chats use (`lookUpMessages`).
    fileprivate func searchSessions(on profile: String, for query: String) async throws -> [GatewaySearchResult] {
        if let fetch = gatewaySearch.fetch { return try await fetch(profile, query) }
        guard let auth else { throw GatewayError.disconnected }
        let escape = { (text: String) in
            text.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? text
        }
        let path =
            "/api/sessions/search?q=\(escape(query))&profile=\(escape(profile))&limit=\(GatewaySearch.resultLimit)"
        return try await auth.json(GatewaySearchResult.Page.self, path: path, timeout: 20).results
    }

    /// Where a hit is once its session has loaded: the hit with its message, or why it can't show.
    public func locateInSession(_ hit: MessageHit) async -> Result<MessageHit, GatewayError> {
        guard let contact = sessionContact(for: hit.contactID),
            sessions.rows.contains(where: { $0.id == hit.contactID })
        else { return .failure(Self.said(String(localized: "This session is no longer on the gateway."))) }
        let thread = thread(for: contact)
        if let itemID = hit.itemID, thread.state.items.contains(where: { $0.id == itemID }) { return .success(hit) }
        if let reason = await loadFullHistory(of: contact) { return .failure(Self.said(reason)) }
        guard let message = loadedMessage(matching: hit, in: thread.state.items) else {
            return .failure(
                Self.said(String(localized: "Couldn't find this message. It may have been removed.")))
        }
        return .success(
            MessageHit(
                contactID: hit.contactID, itemID: message.itemID, author: hit.author, date: message.date,
                snippet: hit.snippet, matches: hit.matches))
    }
}
