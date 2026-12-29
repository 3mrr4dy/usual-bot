import Foundation
import HermesKit

/// What a Bot did for one reply, which `ReplyToolsMark` shows beside it.
struct ReplyTools: Equatable {
    /// The Advanced view's: every step, in order.
    enum Entry: Equatable, Identifiable {
        case step(ToolStep)
        case thought(id: String, seconds: TimeInterval)
        case progress(id: Int, todos: [LiveActivity.Todo], helpers: [LiveActivity.Helper])

        var id: String {
            switch self {
            case .step(let step): "step-\(step.id)"
            case .thought(let id, _): "thought-\(id)"
            case .progress(let id, _, _): "progress-\(id)"
            }
        }
    }

    let used: [UsedTool]
    /// Empty in the Simple view, which has `used`.
    let entries: [Entry]

    /// `nil` when there's nothing to tell: the turn only talked, or in Simple only reasoned.
    init?(_ items: [TranscriptItem], time: ReplyTime?, showsTools: Bool) {
        used = UsedTool.all(
            in: items.flatMap { item -> [ToolStep] in
                if case .activity(let steps) = item.content { steps } else { [] }
            })
        entries = showsTools ? Self.entries(items, time: time) : []
        if used.isEmpty, entries.isEmpty { return nil }
    }

    var failed: Int { used.reduce(0) { $0 + $1.failed } }

    /// Up to three, each once.
    var symbols: [String] {
        var symbols: [String] = []
        for tool in used where !symbols.contains(tool.symbol) { symbols.append(tool.symbol) }
        guard symbols.isEmpty else { return Array(symbols.prefix(3)) }
        // Advanced also has a turn that only thought or kept a list.
        let listed = entries.contains { if case .progress = $0 { true } else { false } }
        return [listed ? "checklist" : "brain"]
    }

    /// What it used, and after it how often or what didn't work.
    var headline: (title: String, note: String?) {
        guard let first = used.first else { return (String(localized: "Steps before this reply"), nil) }
        guard used.count == 1 else { return (String(localized: "Used \(used.count) tools"), Self.failedNote(failed)) }
        // A service's label is the same when nothing it was asked to do worked.
        let note =
            first.actions.isEmpty || first.failed < first.count
            ? UsedTool.note(count: first.count, failed: first.failed)
            : UsedTool.Action(label: "", count: first.count, failed: first.failed).note
        return (first.label, note)
    }

    /// For VoiceOver and the tooltip: the mark has no words.
    var label: String { [headline.title, headline.note].compactMap(\.self).joined(separator: ", ") }

    static func failedNote(_ count: Int) -> String? {
        switch count {
        case 0: nil
        case 1: String(localized: "1 call didn’t work")
        default: String(localized: "\(count) calls didn’t work")
        }
    }

    private static func entries(_ items: [TranscriptItem], time: ReplyTime?) -> [Entry] {
        var entries: [Entry] = []
        var timed = (time?.steps ?? [])[...]
        func think(until end: Int) {
            for step in timed[timed.startIndex..<end] {
                if case .thinking = step.kind, let seconds = step.seconds {
                    entries.append(.thought(id: step.id, seconds: seconds))
                }
            }
            timed = timed[end...]
        }
        for item in items {
            switch item.content {
            case .activity(let steps):
                for step in steps {
                    if let place = timed.firstIndex(where: { $0.id == step.id }) {
                        think(until: place)
                        timed = timed.dropFirst()
                    }
                    entries.append(.step(step))
                }
            case .progress(let todos, let helpers):
                entries.append(.progress(id: item.id, todos: todos, helpers: helpers))
            default: break
            }
        }
        think(until: timed.endIndex)
        return entries
    }
}

/// A finished turn's work in a session of its own, which `SessionWorkLine` folds into one line just
/// before the answer.
struct SessionWork: Equatable {
    /// `nil` when there's nothing to open: it only took a while.
    let tools: ReplyTools?
    /// How long it took, when this device watched the whole of it.
    let seconds: TimeInterval?

    /// `nil` for a turn with neither.
    init?(tools: ReplyTools?, time: ReplyTime?) {
        let seconds = time.flatMap { $0.seconds >= ReplyTime.shortestReply ? $0.seconds : nil }
        if tools == nil, seconds == nil { return nil }
        self.tools = tools
        self.seconds = seconds
    }

    /// "Worked for 2m 14s", or what it used when nobody timed it: history doesn't say when a turn began.
    var title: String {
        seconds.map { String(localized: "Worked for \(ReplyTimeWords.shown($0))") } ?? tools?.headline.title ?? ""
    }

    /// Quieter after it: what didn't work, or how often.
    var note: String? {
        seconds == nil ? tools?.headline.note : tools.flatMap { ReplyTools.failedNote($0.failed) }
    }

    /// As VoiceOver reads it.
    var spoken: String {
        let title = seconds.map { String(localized: "Worked for \(ReplyTimeWords.spoken($0))") } ?? self.title
        return [title, note].compactMap(\.self).joined(separator: ", ")
    }
}

/// Where a chat tells what its finished turns did. Everything the Bot said stays a message; only its
/// tool calls and progress leave their rows. In a Bot's chat they go behind a mark on the turn's last
/// message, and in a session of its own into a line before the answer.
struct ReplyToolsIndex: Equatable {
    /// By the item the mark goes with: the turn's last message, or its first step when it ended
    /// without one.
    private(set) var marks: [TranscriptItem.ID: ReplyTools] = [:]
    /// By the item the line goes above: the first message of the turn's answer, or its first step when
    /// it ended without one. Only a session's.
    private(set) var works: [TranscriptItem.ID: SessionWork] = [:]
    /// The same items, for `TranscriptView.joins`, which every row asks.
    private(set) var lines: Set<TranscriptItem.ID> = []
    /// Items told behind a mark or a line, which get no row.
    private(set) var told: Set<TranscriptItem.ID> = []
    /// Steps whose row shows the mark or the line, as no message came after them. They stay in the Simple view.
    private(set) var standing: Set<TranscriptItem.ID> = []

    init() {}

    /// The running turn's aren't in it, from `turnStart` on: what it does shows as it goes.
    init(
        _ items: [TranscriptItem], exchanges: [BotExchange], times: [TranscriptItem.ID: ReplyTime], isRunning: Bool,
        turnStart: Int, showsTools: Bool, isSession: Bool = false
    ) {
        let folded = Dictionary(
            exchanges.filter { !$0.items.isEmpty }.map { ($0.items.lowerBound, $0.items.upperBound) },
            uniquingKeysWith: { first, _ in first })
        func finish(_ turn: Range<Int>) {
            var turn = turn
            if isRunning, turn.upperBound > turnStart {
                // A chat opened while its turn runs has the turn's first part from history. It's a
                // finished turn's when it ends in words.
                guard turn.lowerBound < turnStart else { return }
                turn = turn.lowerBound..<turnStart
                guard items[turn].last(where: { $0.isStep || $0.isSaid })?.isSaid == true else { return }
            }
            add(items[turn], times: times, showsTools: showsTools, isSession: isSession)
        }
        var from = 0
        var index = 0
        /// Set once the turn's time is known, by its last message: the calls it timed, as some can come
        /// after that message. Anything else is a turn Hermes started itself, which can come without a line.
        var timed: Set<String>?
        func followsTimedTurn(_ item: TranscriptItem) -> Bool {
            guard let timed else { return false }
            if case .activity(let steps) = item.content { return !steps.contains { timed.contains($0.id) } }
            return item.isSaid
        }
        while index < items.count {
            if let end = folded[index] {
                finish(from..<index)
                (from, index, timed) = (end, end, nil)
                continue
            }
            let item = items[index]
            if index > from, item.startsTurn || followsTimedTurn(item) {
                finish(from..<index)
                (from, timed) = (index, nil)
            }
            if let time = times[item.id] { timed = Set(time.steps.map(\.id)) }
            index += 1
        }
        finish(min(from, items.count)..<items.count)
    }

    private mutating func add(
        _ turn: ArraySlice<TranscriptItem>, times: [TranscriptItem.ID: ReplyTime], showsTools: Bool,
        isSession: Bool
    ) {
        let work = turn.filter { $0.isStep || $0.isProgress }
        let time = turn.lazy.compactMap { times[$0.id] }.last
        let tools = ReplyTools(work, time: time, showsTools: showsTools)
        let session = isSession ? SessionWork(tools: tools, time: time) : nil
        guard isSession ? session != nil : tools != nil else { return }
        if tools != nil { told.formUnion(work.map(\.id)) }
        let place: TranscriptItem.ID
        if let reply = isSession ? Self.answer(in: turn) : turn.last(where: \.isSaid) {
            place = reply.id
        } else if tools != nil, let first = work.first(where: \.isStep) ?? work.first {
            place = first.id
            told.remove(place)
            standing.insert(place)
        } else {
            return
        }
        if isSession {
            works[place] = session
            lines.insert(place)
        } else {
            marks[place] = tools
        }
    }

    /// The first message of what the turn said last, all of it with no tool in between. A tool can
    /// follow it.
    private static func answer(in turn: ArraySlice<TranscriptItem>) -> TranscriptItem? {
        guard let last = turn.lastIndex(where: \.isSaid) else { return nil }
        let start = turn[...last].lastIndex(where: \.isStep) ?? turn.startIndex
        return turn[start...last].first(where: \.isSaid)
    }
}

extension TranscriptItem {
    fileprivate var isStep: Bool { if case .activity = content { true } else { false } }
    fileprivate var isProgress: Bool { if case .progress = content { true } else { false } }
    fileprivate var isSaid: Bool { if case .assistant = content { true } else { false } }
}

/// A conversation's body runs with each word of a reply, and its items stay the same meanwhile, so
/// they're gone through again only when something here changed.
@MainActor final class ReplyToolsCache {
    private struct Key: Equatable {
        let items: [TranscriptItem]
        let times: [TranscriptItem.ID: ReplyTime]
        let isRunning: Bool
        let turnStart: Int
        let showsTools: Bool
        let isSession: Bool
    }

    private var key: Key?
    private var found = ReplyToolsIndex()

    func tools(in thread: ChatThread, showsTools: Bool) -> ReplyToolsIndex {
        let state = thread.state
        let key = Key(
            items: state.items, times: state.replyTimes, isRunning: state.isRunning, turnStart: state.turnStart,
            showsTools: showsTools, isSession: thread.isWorkspaceSession)
        if key != self.key {
            self.key = key
            found = ReplyToolsIndex(
                key.items, exchanges: BotExchange.all(in: key.items), times: key.times, isRunning: key.isRunning,
                turnStart: key.turnStart, showsTools: showsTools, isSession: key.isSession)
        }
        return found
    }
}
