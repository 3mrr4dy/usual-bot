import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

/// What a finished turn did: beside a Bot's reply, and in a line before a session's answer.
@MainActor
struct ReplyToolsTests {
    private static let user = TranscriptItem.Content.user("Go")

    private func items(_ contents: TranscriptItem.Content...) -> [TranscriptItem] {
        contents.enumerated().map { TranscriptItem(id: $0.offset, content: $0.element) }
    }

    private func step(_ name: String, _ state: ToolStep.State = .done) -> ToolStep {
        ToolStep(id: "\(name)-\(UUID().uuidString)", name: name, context: "SECRET", summary: "SECRET", state: state)
    }

    private func used(_ names: String...) -> TranscriptItem.Content { .activity(names.map { step($0) }) }

    private func index(
        _ items: [TranscriptItem], times: [Int: ReplyTime] = [:], runningFrom start: Int? = nil,
        showsTools: Bool = false, isSession: Bool = false
    ) -> ReplyToolsIndex {
        ReplyToolsIndex(
            items, exchanges: BotExchange.all(in: items), times: times, isRunning: start != nil,
            turnStart: start ?? items.count, showsTools: showsTools, isSession: isSession)
    }

    private func rows(_ items: [TranscriptItem], showsTools: Bool, isSession: Bool = false) -> [Int] {
        let tools = index(items, showsTools: showsTools, isSession: isSession)
        return TranscriptView.rows(
            of: items, cardsAt: items.count, showingTools: showsTools, keeping: tools.standing, beside: tools.told
        ).compactMap { if case .item(let index, _) = $0 { index } else { nil } }
    }

    // MARK: Where the mark goes

    @Test(arguments: [false, true])
    func everyMessageStaysAndTheToolsGoWithTheTurnsLast(showsTools: Bool) {
        let items = self.items(
            Self.user, used("read_file"), .assistant("Looking"), used("terminal"), .assistant("Done"), Self.user,
            .assistant("Hi"))
        #expect(Set(index(items, showsTools: showsTools).marks.keys) == [4])
        #expect(rows(items, showsTools: showsTools) == [0, 2, 4, 5, 6])
    }

    @Test(arguments: [false, true])
    func aTurnThatEndedWithoutAReplyKeepsItsToolsInTheirPlace(showsTools: Bool) {
        let items = self.items(Self.user, used("terminal"), .notice("Stopped"))
        #expect(Set(index(items, showsTools: showsTools).marks.keys) == [1])
        #expect(rows(items, showsTools: showsTools) == [0, 1, 2])
    }

    @Test func theRunningTurnWaits() {
        let items = self.items(
            Self.user, used("patch"), .assistant("A"), Self.user, used("patch"), .assistant("Still at it"))
        #expect(Set(index(items, runningFrom: 4).marks.keys) == [2])
        // Opened while it ran: history has the turn's first part.
        #expect(Set(index(Array(items.prefix(5)), runningFrom: 5).marks.keys) == [2])
    }

    @Test func aTurnHermesStartsItselfIsNotTheOneBefore() {
        let items = self.items(Self.user, used("patch"), .assistant("A"), used("terminal"), .assistant("B"))
        let marks = index(items, times: [2: ReplyTime(steps: [], seconds: 9)]).marks
        #expect(marks[2]?.label == "Worked on files")
        #expect(marks[4]?.label == "Ran commands")
    }

    @Test func aToolThatRunsAfterTheReplyIsStillItsOwn() {
        let saved = step("memory")
        let items = self.items(Self.user, used("patch"), .assistant("A"), .activity([saved]))
        let time = ReplyTime(
            steps: [.init(id: saved.id, kind: .tool(name: saved.name, context: ""), seconds: 1)], seconds: 9)
        let found = index(items, times: [2: time])
        #expect(Set(found.marks.keys) == [2])
        #expect(found.marks[2]?.used.count == 2)
    }

    @Test func aTurnThatOnlyTalkedOrReasonedHasNone() {
        #expect(index(items(Self.user, .assistant("Hi"))).marks.isEmpty)
        #expect(index(items(Self.user, used("think"), .assistant("Hi"))).marks.isEmpty)
    }

    // MARK: A session

    @Test(arguments: [false, true])
    func aSessionsLineGoesAboveTheWholeAnswerAndTakesTheStepsRows(showsTools: Bool) throws {
        let saved = step("memory")
        let items = self.items(
            Self.user, used("read_file"), .assistant("Looking"), used("terminal"), .assistant("Done"),
            .assistant("One more thing"), .activity([saved]))
        let time = ReplyTime(
            steps: [.init(id: saved.id, kind: .tool(name: saved.name, context: ""), seconds: 1)], seconds: 134.6)
        let found = index(
            items, times: [5: time], showsTools: showsTools, isSession: true)
        #expect(found.marks.isEmpty)
        #expect(Set(found.works.keys) == [4])
        let work = try #require(found.works[4])
        #expect(work.title == "Worked for 2m 14s")
        #expect(work.spoken == "Worked for 2 minutes, 14 seconds")
        #expect(work.tools?.used.count == 3)
        #expect(rows(items, showsTools: showsTools, isSession: true) == [0, 2, 4, 5])
    }

    @Test func aSessionNobodyTimedSaysWhatItUsed() {
        let items = self.items(
            Self.user, .activity([step("web_search"), step("terminal", .failed)]), .assistant("Done"))
        #expect(index(items, isSession: true).works[2]?.spoken == "Used 2 tools, 1 call didn’t work")
        // Too quick to say.
        let quick = [2: ReplyTime(steps: [], seconds: 4.9)]
        #expect(index(items, times: quick, isSession: true).works[2]?.title == "Used 2 tools")
    }

    @Test func aSessionThatOnlyThoughtHasATimeAndNothingToOpen() throws {
        let items = self.items(Self.user, .assistant("Hi"))
        #expect(index(items, isSession: true).works.isEmpty)
        let work = index(items, times: [1: ReplyTime(steps: [], seconds: 12)], isSession: true).works[1]
        #expect(try #require(work).title == "Worked for 12s")
        #expect(work?.tools == nil)
    }

    @Test func aStoppedSessionTurnKeepsItsLineWhereItsStepsWere() {
        let items = self.items(Self.user, used("terminal"), .notice("Stopped"))
        #expect(index(items, isSession: true).works[1]?.title == "Ran commands")
        #expect(rows(items, showsTools: false, isSession: true) == [0, 1, 2])
    }

    @Test func aLineBeforeTheAnswerPartsItFromTheMessageAbove() {
        let items = self.items(Self.user, .assistant("Looking"), used("terminal"), .assistant("Done"))
        let found = index(items, isSession: true)
        let lines = found.lines
        #expect(
            !TranscriptView.joins(items, at: 3, dates: [:], showingTools: false, beside: found.told, partedAt: lines)
                .above)
        #expect(
            !TranscriptView.joins(items, at: 1, dates: [:], showingTools: false, beside: found.told, partedAt: lines)
                .below)
    }

    // MARK: What it says

    @Test func theMarkHasEachIconOnceAndThreeAtMost() throws {
        func symbols(_ names: String...) throws -> [String] {
            let work = items(.activity(names.map { step($0) }))
            return try #require(ReplyTools(work, time: nil, showsTools: false)).symbols
        }
        #expect(try symbols("mcp__harbor__search", "mcp__linear__list").count == 1)
        #expect(try symbols("read_file", "terminal", "web_search", "memory", "cronjob").count == 3)
    }

    @Test func itSaysWhatFailedAndNeverHowLongItTook() throws {
        let work = items(.activity([step("web_search"), step("terminal", .failed)]))
        let time = ReplyTime(steps: [], seconds: 134)
        let tools = try #require(ReplyTools(work, time: time, showsTools: false))
        #expect(tools.label == "Used 2 tools, 1 call didn’t work")
    }

    @Test func simpleNamesToolsAndNeverWhatTheyWereGiven() {
        let tools = UsedTool.all(in: [
            step("mcp__harbor__harbor_search_siteCatalog"), step("mcp__harbor__open_page", .failed),
            step("patch", .failed), step("terminal"), step("terminal"), step("think"), step("tool_search"),
        ])
        #expect(tools.map(\.label) == ["Used Harbor", "Couldn’t edit files", "Ran commands"])
        #expect(tools[0].actions.map(\.label) == ["Search site catalog", "Open page"])
        #expect(tools[0].actions.map(\.note) == [nil, "didn’t work"])
        #expect(UsedTool.note(count: tools[2].count, failed: tools[2].failed) == "2 times")
        #expect(!"\(tools)".contains("SECRET"))
    }

    @Test func advancedTellsEveryStepInOrderWithItsThinking() throws {
        let (read, run) = (step("read_file"), step("terminal"))
        let time = ReplyTime(
            steps: [
                .init(id: "t0", kind: .thinking, seconds: 4),
                .init(id: read.id, kind: .tool(name: read.name, context: ""), seconds: 1),
                .init(id: "t1", kind: .thinking, seconds: 9),
                .init(id: run.id, kind: .tool(name: run.name, context: ""), seconds: 1),
            ], seconds: 20)
        let work = items(.activity([read, run]), .progress(todos: [], helpers: []))
        let tools = try #require(ReplyTools(work, time: time, showsTools: true))
        #expect(
            tools.entries.map(\.id) == ["thought-t0", "step-\(read.id)", "thought-t1", "step-\(run.id)", "progress-1"])
    }
}
