import Foundation
import Testing

@testable import HermesKit

@MainActor
struct BotPausesTests {
    /// A gateway's routines for one Bot, kept in memory.
    private final class FakeRoutines: RoutineBackend {
        var routines: [Routine]
        /// Routines the gateway won't switch, and why.
        var refused: [Routine.ID: GatewayError] = [:]
        var isUnreadable = false
        var switched: [String] = []

        init(_ routines: [Routine]) { self.routines = routines }

        var on: [Routine.ID] { routines.filter(\.isOn).map(\.id) }

        func list() async throws -> [Routine] {
            if isUnreadable { throw GatewayError.timedOut }
            return routines
        }

        func setOn(_ on: Bool, id: String) async throws -> Routine? {
            switched.append("\(id) \(on ? "on" : "off")")
            if let error = refused[id] { throw error }
            guard let index = routines.firstIndex(where: { $0.id == id }) else { return nil }
            routines[index].isOn = on
            return routines[index]
        }

        func create(_ body: JSONValue) async throws -> Routine? { nil }
        func update(id: String, _ updates: JSONValue) async throws -> Routine? { nil }
        func delete(id: String) async throws {}
        func trigger(id: String) async throws -> Routine? { nil }
        func cancel(id: String) async throws -> Bool { false }
        func features() async -> RoutineFeatures? { RoutineFeatures.none }
        func runs(id: String) async throws -> [RoutineRun] { [] }
        func messages(runID: String) async throws -> [HistoryMessage] { [] }
        func templates() async throws -> [RoutineTemplate] { [] }
        func create(template key: String, values: [String: String]) async throws -> JSONValue { .null }
        func skills() async throws -> [Skill] { [] }
        func deliveryTargets() async throws -> [DeliveryTarget] { [] }
    }

    private final class FakeCopies: BotPauseCopies {
        var copies: [String: BotPauseCopy] = [:]
        var isRefusing = false

        func current(_ profile: String) async throws -> BotPauseCopy? { copies[profile] }

        func merge(_ pause: BotPause, profile: String) async throws -> BotPause {
            if isRefusing { throw GatewayError.timedOut }
            copies[profile] = BotPauseCopy(since: pause.since, routines: pause.heldRoutines)
            return pause
        }

        func take(_ profile: String) async throws -> [Routine.ID] {
            if isRefusing { throw GatewayError.timedOut }
            return copies.removeValue(forKey: profile)?.routines ?? []
        }
    }

    private final class Connection {
        var isUp = true
    }

    private let backend = FakeRoutines([
        Routine(id: "news", name: "News", schedule: "daily", isOn: true),
        Routine(id: "bins", name: "Bins", schedule: "weekly", isOn: false),
        Routine(id: "mail", name: "Mail", schedule: "hourly", isOn: true),
        Routine(id: "once", name: "Once", schedule: "once", isOn: true, isFinished: true),
    ])
    private let copies = FakeCopies()
    private let connection = Connection()
    private let pauses = BotPauses(gateway: "https://one.example", defaults: nil)

    private func work(_ profile: String = "scout") -> BotPauses.Work {
        BotPauses.Work(
            profile: profile, name: "Scout", backend: backend, copies: copies,
            isCurrent: { [connection] in connection.isUp })
    }

    @Test func resumeTurnsOnOnlyWhatThePauseTurnedOff() async {
        await pauses.pause(work())
        #expect(backend.switched == ["news off", "mail off"])
        #expect(pauses.paused["scout"]?.heldRoutines == ["news", "mail"])
        #expect(pauses.paused["scout"]?.isSettled == true)
        #expect(copies.copies["scout"]?.routines == ["news", "mail"])

        backend.switched = []
        await pauses.resume(work())
        #expect(backend.switched == ["news on", "mail on"])
        #expect(!backend.on.contains("bins"))
        #expect(pauses.isQuiet)
        #expect(copies.copies.isEmpty)
    }

    @Test func aRoutineThatStaysOnIsTriedAgain() async {
        backend.refused["news"] = .timedOut
        await pauses.pause(work())
        #expect(backend.on.contains("news") && !backend.on.contains("mail"))
        #expect(pauses.paused["scout"]?.isSettled == false)
        #expect(pauses.problems["scout"] != nil)

        backend.refused = [:]
        backend.switched = []
        await pauses.settle(work())
        #expect(backend.switched == ["news off"])
        #expect(pauses.paused["scout"]?.isSettled == true)
        #expect(pauses.problems.isEmpty)
    }

    @Test func aRoutineThatStaysOffIsAllResumeTriesNext() async {
        await pauses.pause(work())
        backend.refused["mail"] = .timedOut
        await pauses.resume(work())
        #expect(pauses.paused["scout"]?.heldRoutines == ["mail"])
        #expect(pauses.paused["scout"]?.isResuming == false)
        #expect(pauses.problems["scout"] != nil)

        // Turned off by hand since: it isn't the pause's any more.
        backend.routines[0].isOn = false
        backend.refused = [:]
        await pauses.resume(work())
        #expect(!backend.on.contains("news") && backend.on.contains("mail"))
        #expect(pauses.isQuiet)
    }

    @Test func aDeletedRoutineIsNoFailure() async {
        await pauses.pause(work())
        backend.refused["news"] = .http(status: 404, message: nil)
        backend.routines.removeAll { $0.id == "mail" }
        await pauses.resume(work())
        #expect(pauses.isQuiet)
    }

    @Test func nothingChangesWhenTheRoutinesCannotBeRead() async {
        backend.isUnreadable = true
        await pauses.pause(work())
        #expect(pauses.paused.isEmpty && backend.switched.isEmpty && copies.copies.isEmpty)
        #expect(pauses.problems["scout"] != nil)
    }

    @Test func aConnectionLostHalfwayFinishesLater() async {
        await pauses.pause(work())
        copies.isRefusing = true
        await pauses.resume(work())
        #expect(pauses.paused["scout"]?.isResuming == false)
        #expect(backend.on == ["once"])

        connection.isUp = false
        await pauses.resume(work())
        #expect(pauses.paused["scout"]?.isResuming == true)
        #expect(backend.on == ["once"])

        connection.isUp = true
        copies.isRefusing = false
        await pauses.settle(work())
        #expect(pauses.isQuiet)
        #expect(backend.on == ["news", "mail", "once"])
    }

    @Test func otherDevicesPausesComeAndGo() async {
        let theirs = BotPauseCopy(since: Date(timeIntervalSince1970: 100), routines: ["news"])
        pauses.adopt(["scout": theirs], profiles: ["scout", "chef"], sentAt: .distantFuture)
        #expect(pauses.paused == ["scout": theirs.pause])
        pauses.adopt([:], profiles: ["scout", "chef"], sentAt: .distantFuture)
        #expect(pauses.paused.isEmpty)
    }

    @Test func aReadFromBeforeAChangeUndoesNothing() async {
        let sentAt = Date.now.addingTimeInterval(-1)
        await pauses.pause(work())
        pauses.adopt([:], profiles: ["scout"], sentAt: sentAt)
        #expect(pauses.paused["scout"] != nil)
    }

    @Test func aPauseTheGatewayHasNoCopyOfStays() async {
        copies.isRefusing = true
        await pauses.pause(work())
        pauses.adopt([:], profiles: ["scout"], sentAt: .distantFuture)
        pauses.forgetCopied()
        #expect(pauses.paused["scout"]?.heldRoutines == ["news", "mail"])
    }

    @Test func pausesAreKeptByGatewayAndProfile() async throws {
        let suite = "BotPausesTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let first = BotPauses(gateway: "https://one.example", defaults: defaults)
        await first.pause(work())
        #expect(first.paused["chef"] == nil)

        #expect(BotPauses(gateway: "https://one.example", defaults: defaults).paused == first.paused)
        #expect(BotPauses(gateway: "https://two.example", defaults: defaults).paused.isEmpty)

        first.rename(from: "scout", to: "ranger")
        let again = BotPauses(gateway: "https://one.example", defaults: defaults)
        #expect(Array(again.paused.keys) == ["ranger"])
        again.forget("ranger")
        #expect(defaults.data(forKey: BotPauses.keyPrefix + "https://one.example") == nil)
    }

    @Test func theGatewaysCopyJoinsAnotherDevicesAndIsGuarded() async throws {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let pause = BotPause(since: Date(timeIntervalSince1970: 200), heldRoutines: ["mail", "news"])
        async let saved = GatewayPauseCopies(channel: channel).merge(pause, profile: "scout")

        let row: JSONValue = [
            "name": "scout", "ui_meta": ["usual-bot": ["pause": ["since": 100, "routines": ["news"]]]],
            "ui_meta_revisions": ["usual-bot": 4],
        ]
        _ = try await gateway.answer(0, method: "profiles.list", result: ["profiles": .array([row])])
        let sent = try await gateway.answer(
            1, method: "profiles.configure", result: ["ok": true, "applied": ["ui_meta": true]])
        #expect(try await saved.heldRoutines == ["news", "mail"])
        #expect(sent["ui_meta"] == ["usual-bot": ["pause": ["since": 100, "routines": ["news", "mail"]]]])
        #expect(sent["ui_meta_expected_revisions"] == ["usual-bot": 4])
    }
}
