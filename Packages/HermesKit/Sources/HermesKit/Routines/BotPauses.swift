import Foundation
import Observation

/// One gateway's paused Bots, by profile. A pause is saved before anything changes on the gateway,
/// so quitting halfway never loses which routines to turn back on.
@MainActor
@Observable
public final class BotPauses {
    /// What pausing or resuming one Bot works with.
    struct Work {
        let profile: String
        let name: String
        let backend: any RoutineBackend
        /// `nil` in the demo, which has no gateway.
        let copies: (any BotPauseCopies)?
        /// Still on the connection this began on. Asked before each change, so a routine is never
        /// changed on another gateway.
        let isCurrent: @MainActor () -> Bool
    }

    static let keyPrefix = "routineHolds-"

    public private(set) var paused: [String: BotPause] = [:]
    /// Profiles being paused or resumed now.
    public private(set) var busy: Set<String> = []
    /// What went wrong last, until it's tried again or dismissed.
    public private(set) var problems: [String: String] = [:]

    /// When each pause last changed here, so an older read can't undo it.
    @ObservationIgnored private var changedAt: [String: Date] = [:]
    @ObservationIgnored private let gateway: String
    /// `nil` keeps nothing past this run: the demo.
    @ObservationIgnored private let defaults: UserDefaults?
    /// The last reads of the gateway's copies (`AppModel.syncBotPauses`).
    @ObservationIgnored var lastSync: Date?
    @ObservationIgnored var lastSettle: Date?
    @ObservationIgnored var syncedChannel: ObjectIdentifier?

    init(gateway: String, defaults: UserDefaults?) {
        self.gateway = gateway
        self.defaults = defaults
        guard let data = defaults?.data(forKey: Self.keyPrefix + gateway),
            let kept = try? JSONDecoder().decode([String: BotPause].self, from: data)
        else { return }
        paused = kept
    }

    /// Nothing to say about any Bot.
    public var isQuiet: Bool { paused.isEmpty && busy.isEmpty && problems.isEmpty }

    public func dismissProblem(_ profile: String) { problems[profile] = nil }

    func note(_ problem: String, on profile: String) { problems[profile] = problem }

    // MARK: - Pause and resume

    /// Turns off the routines that are on and remembers which they were. `stopWork` runs once
    /// they're off, or as many as would go.
    func pause(_ work: Work, now: Date = .now, stopWork: () -> Void = {}) async {
        let id = work.profile
        guard paused[id] == nil, begin(id) else { return }
        defer { busy.remove(id) }

        // Another device may have paused it since the last read: what it holds is off already, and
        // would be missed below.
        var held: [Routine.ID] = []
        do {
            held = try await work.copies?.current(id)?.routines ?? []
        } catch {
            guard work.isCurrent() else { return }
            let reason = Self.sentence(RoutineList.describe(error))
            problems[id] = String(localized: "Couldn't pause \(work.name): \(reason) Nothing changed.")
            return
        }
        guard work.isCurrent() else { return }

        let routines: [Routine]
        do {
            routines = try await work.backend.list()
        } catch {
            guard work.isCurrent() else { return }
            problems[id] = String(
                localized: "Couldn't pause \(work.name): its routines couldn't be read. Nothing changed.")
            return
        }
        guard work.isCurrent() else { return }

        held = BotPause.union(held, routines.filter { $0.isOn && !$0.isFinished }.map(\.id))
        set(BotPause(since: now, heldRoutines: held), for: id)
        await turnOff(work, among: routines)
        guard work.isCurrent() else { return }
        stopWork()
        await copy(work)
    }

    /// Turns back on the routines the pause turned off. One that won't stays held, for the next try.
    func resume(_ work: Work) async {
        let id = work.profile
        guard paused[id] != nil, begin(id) else { return }
        defer { busy.remove(id) }
        await finishResuming(work)
    }

    /// Finishes what a lost connection or a refusal left undone: a resume, a routine still on, or
    /// the gateway's copy.
    func settle(_ work: Work) async {
        let id = work.profile
        guard let pause = paused[id], pause.isResuming || !pause.isSettled || !pause.isOnGateway, begin(id)
        else { return }
        defer { busy.remove(id) }
        if pause.isResuming { return await finishResuming(work) }
        if !pause.isSettled {
            do {
                let routines = try await work.backend.list()
                guard work.isCurrent() else { return }
                await turnOff(work, among: routines)
            } catch {
                guard work.isCurrent() else { return }
                problems[id] = String(localized: "\(work.name)'s routines couldn't be read. Try again.")
            }
            guard work.isCurrent() else { return }
        }
        await copy(work)
    }

    private func finishResuming(_ work: Work) async {
        let id = work.profile
        change(id) { $0.isResuming = true }
        if let copies = work.copies {
            do {
                let theirs = try await copies.take(id)
                // Saved even if the connection changed meanwhile: the gateway no longer has them.
                change(id) {
                    $0.heldRoutines = BotPause.union($0.heldRoutines, theirs)
                    $0.isOnGateway = false
                }
            } catch {
                guard work.isCurrent() else { return }
                // A gateway that never took the copy has none to give back.
                if paused[id]?.isOnGateway == true {
                    change(id) { $0.isResuming = false }
                    let reason = Self.sentence(RoutineList.describe(error))
                    problems[id] = String(localized: "Couldn't resume \(work.name): \(reason)")
                    return
                }
            }
        }
        guard work.isCurrent() else { return }

        let routines: [Routine]
        do {
            routines = try await work.backend.list()
        } catch {
            guard work.isCurrent() else { return }
            change(id) { $0.isResuming = false }
            problems[id] = String(
                localized: "Couldn't resume \(work.name): its routines couldn't be read. Try again.")
            return
        }
        guard work.isCurrent(), let held = paused[id]?.heldRoutines else { return }

        let result = await turn(held, on: true, among: routines, work)
        // Left halfway: every routine stays held, and those already on are skipped next time.
        guard result.isFinished else { return }
        guard !result.failed.isEmpty else {
            set(nil, for: id)
            return
        }
        change(id) {
            $0.heldRoutines = result.failed
            $0.isResuming = false
        }
        let reason = Self.sentence(result.reason ?? "")
        problems[id] =
            result.failed.count == 1
            ? String(localized: "One routine didn't turn back on: \(reason) Resume tries again.")
            : String(localized: "\(result.failed.count) routines didn't turn back on: \(reason) Resume tries again.")
        await copy(work)
    }

    private func turnOff(_ work: Work, among routines: [Routine]) async {
        let id = work.profile
        guard let held = paused[id]?.heldRoutines else { return }
        let result = await turn(held, on: false, among: routines, work)
        guard result.isFinished else { return }
        change(id) { $0.isSettled = result.failed.isEmpty }
        guard !result.failed.isEmpty else { return }
        let reason = Self.sentence(result.reason ?? "")
        problems[id] =
            result.failed.count == 1
            ? String(localized: "One routine is still on: \(reason)")
            : String(localized: "\(result.failed.count) routines are still on: \(reason)")
    }

    /// Switches `ids`, going on past one that's refused. One that's gone, finished or already so is
    /// done.
    private func turn(
        _ ids: [Routine.ID], on: Bool, among routines: [Routine], _ work: Work
    ) async -> (failed: [Routine.ID], reason: String?, isFinished: Bool) {
        var failed: [Routine.ID] = []
        var reason: String?
        for id in ids {
            guard let routine = routines.first(where: { $0.id == id }), !routine.isFinished, routine.isOn != on
            else { continue }
            guard work.isCurrent() else { return (failed, reason, false) }
            do {
                _ = try await work.backend.setOn(on, id: id)
            } catch GatewayError.http(status: 404, _) {
                // Deleted meanwhile.
            } catch {
                failed.append(id)
                reason = reason ?? RoutineList.describe(error)
            }
        }
        // A refusal as the connection went says nothing about the routine.
        return (failed, reason, work.isCurrent())
    }

    /// Gives the gateway its copy. A gateway that won't keep it is asked again later; the pause
    /// holds on this device either way.
    private func copy(_ work: Work) async {
        let id = work.profile
        guard let copies = work.copies, let pause = paused[id], !pause.isOnGateway, work.isCurrent(),
            let saved = try? await copies.merge(pause, profile: id)
        else { return }
        change(id) {
            $0.since = saved.since
            $0.heldRoutines = saved.heldRoutines
            $0.isOnGateway = true
        }
    }

    // MARK: - Other devices

    /// Takes in the gateway's copies, read at `sentAt`: a Bot paused on another device shows paused
    /// here, and one resumed there no longer does.
    func adopt(_ copies: [String: BotPauseCopy], profiles: Set<String>, sentAt: Date) {
        for id in profiles where !busy.contains(id) {
            if let changed = changedAt[id], changed >= sentAt { continue }
            if let copy = copies[id] {
                if paused[id] == nil { set(copy.pause, for: id) }
            } else if let pause = paused[id], pause.isOnGateway, !pause.isResuming {
                set(nil, for: id)
                problems[id] = nil
            }
        }
    }

    // MARK: - Bots that go

    func rename(from old: String, to new: String) {
        problems[new] = problems.removeValue(forKey: old)
        guard let pause = paused[old] else { return }
        set(nil, for: old)
        set(pause, for: new)
    }

    func forget(_ profile: String) {
        problems[profile] = nil
        if paused[profile] != nil { set(nil, for: profile) }
    }

    /// Keeps only the pauses the gateway has no copy of, which nothing else remembers.
    func forgetCopied() {
        problems = [:]
        for (id, pause) in paused where pause.isOnGateway { set(nil, for: id) }
    }

    // MARK: - Keeping

    private func begin(_ id: String) -> Bool {
        guard busy.insert(id).inserted else { return false }
        problems[id] = nil
        return true
    }

    private func change(_ id: String, _ edit: (inout BotPause) -> Void) {
        guard var pause = paused[id] else { return }
        edit(&pause)
        set(pause, for: id)
    }

    private func set(_ pause: BotPause?, for id: String) {
        changedAt[id] = .now
        guard paused[id] != pause else { return }
        paused[id] = pause
        guard let defaults else { return }
        let key = Self.keyPrefix + gateway
        if paused.isEmpty {
            defaults.removeObject(forKey: key)
        } else if let data = try? JSONEncoder().encode(paused) {
            defaults.set(data, forKey: key)
        }
    }

    /// The gateway's reasons don't all end as sentences, and more words follow them here.
    private static func sentence(_ text: String) -> String {
        guard let last = text.last else { return "" }
        return ".!?…".contains(last) ? text : text + "."
    }
}

/// The pauses of each gateway, held apart from the app model, which has no place for them.
@MainActor
enum BotPauseShelf {
    private struct Place: Hashable {
        let defaults: ObjectIdentifier
        let gateway: String
        let isKept: Bool
    }

    private struct Shelved {
        /// Held, so its identity in `Place` stays its own.
        let defaults: UserDefaults
        let pauses: BotPauses
    }

    private static var shelf: [Place: Shelved] = [:]

    static func pauses(for gateway: String, defaults: UserDefaults, isKept: Bool) -> BotPauses {
        let place = Place(defaults: ObjectIdentifier(defaults), gateway: gateway, isKept: isKept)
        if let shelved = shelf[place] { return shelved.pauses }
        let pauses = BotPauses(gateway: gateway, defaults: isKept ? defaults : nil)
        shelf[place] = Shelved(defaults: defaults, pauses: pauses)
        return pauses
    }
}
