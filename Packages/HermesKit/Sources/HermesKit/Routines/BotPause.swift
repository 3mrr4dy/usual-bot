import Foundation

/// A Bot whose routines were turned off together. Resume turns back on only the ones the pause
/// turned off: one that was already off stays off.
public struct BotPause: Equatable, Sendable, Codable {
    /// When it was paused; 1970 when another device didn't say.
    public var since: Date
    /// The routines that were on, by ID. The only ones Resume may turn on.
    public var heldRoutines: [Routine.ID]
    /// Every held routine is off on the gateway. Until then the pause is tried again.
    public var isSettled = false
    /// Resume began and hasn't finished, so it goes on once the gateway is back.
    public var isResuming = false
    /// The gateway has its copy, which your other devices read.
    public var isOnGateway = false

    /// `first`, then what `second` adds, without repeats.
    static func union(_ first: [Routine.ID], _ second: [Routine.ID]) -> [Routine.ID] {
        var seen = Set<Routine.ID>()
        return (first + second).filter { seen.insert($0).inserted }
    }
}

/// What the gateway keeps of a pause.
struct BotPauseCopy: Equatable, Sendable {
    var since: Date
    var routines: [Routine.ID]

    /// The pause as this device keeps it: settled, since another device made it.
    var pause: BotPause {
        BotPause(since: since, heldRoutines: routines, isSettled: true, isOnGateway: true)
    }
}

/// Where the gateway keeps the copies. Tests have one of their own.
@MainActor
protocol BotPauseCopies {
    /// Another device's pause of `profile`, if any.
    func current(_ profile: String) async throws -> BotPauseCopy?
    /// Saves `pause` with whatever another device's copy holds. Answers the pause as saved.
    func merge(_ pause: BotPause, profile: String) async throws -> BotPause
    /// Takes the copy away for Resume. Answers the routines it held.
    func take(_ profile: String) async throws -> [Routine.ID]
}

/// The copies in each profile's `ui_meta['usual-bot']`, in the shape the web app writes: Hermes
/// keeps them and sends them with every roster read. Hermes doesn't act on them; the routines are
/// what's held.
struct GatewayPauseCopies: BotPauseCopies {
    let channel: JSONRPCChannel

    private static let key = "usual-bot"
    private static let attempts = 3

    private struct Stored {
        var copy: BotPauseCopy?
        /// `nil` on an older gateway, which reports no revisions and takes writes unguarded.
        var revision: Int?
    }

    /// Every profile's copy, for those that have one, and the profiles there are.
    func all() async throws -> (profiles: Set<String>, copies: [String: BotPauseCopy]) {
        var profiles: Set<String> = []
        var copies: [String: BotPauseCopy] = [:]
        for row in try await rows() {
            guard let name = row["name"]?.stringValue else { continue }
            profiles.insert(name)
            copies[name] = Self.copy(in: row)
        }
        return (profiles, copies)
    }

    func current(_ profile: String) async throws -> BotPauseCopy? {
        try await read(profile).copy
    }

    /// Two devices pausing the same Bot at once both keep the routines they turned off.
    func merge(_ pause: BotPause, profile: String) async throws -> BotPause {
        for _ in 0..<Self.attempts {
            let stored = try await read(profile)
            var merged = pause
            if let copy = stored.copy {
                merged.heldRoutines = BotPause.union(copy.routines, pause.heldRoutines)
                merged.since = min(pause.since, copy.since)
            }
            let value: JSONValue = .object([
                "pause": .object([
                    "since": .number(merged.since.timeIntervalSince1970),
                    "routines": .array(merged.heldRoutines.map(JSONValue.string)),
                ])
            ])
            if try await write(value, profile: profile, revision: stored.revision) { return merged }
        }
        throw Self.conflict
    }

    func take(_ profile: String) async throws -> [Routine.ID] {
        for _ in 0..<Self.attempts {
            let stored = try await read(profile)
            guard let copy = stored.copy else { return [] }
            if try await write(.null, profile: profile, revision: stored.revision) { return copy.routines }
        }
        throw Self.conflict
    }

    static func copy(in row: JSONValue) -> BotPauseCopy? {
        guard let pause = row["ui_meta"]?[key]?["pause"], case .object = pause else { return nil }
        var since: Double = 0
        if case .number(let seconds)? = pause["since"], seconds.isFinite { since = seconds }
        var routines: [Routine.ID] = []
        if case .array(let ids)? = pause["routines"] { routines = ids.compactMap(\.stringValue) }
        return BotPauseCopy(since: Date(timeIntervalSince1970: since), routines: routines)
    }

    private func rows() async throws -> [JSONValue] {
        let list = try await channel.call("profiles.list", params: ["include_sessions": false])
        guard case .array(let rows)? = list["profiles"] else { throw GatewayError.invalidResponse }
        return rows
    }

    private func read(_ profile: String) async throws -> Stored {
        guard let row = try await rows().first(where: { $0["name"]?.stringValue == profile }) else {
            throw GatewayError.invalidResponse
        }
        var stored = Stored(copy: Self.copy(in: row))
        if case .object(let revisions)? = row["ui_meta_revisions"] {
            stored.revision = max(revisions[Self.key]?.intValue ?? 0, 0)
        }
        return stored
    }

    /// The gateway merges `ui_meta` key by key, and `null` removes one. Answers `false` when
    /// another device wrote in between.
    private func write(_ value: JSONValue, profile: String, revision: Int?) async throws -> Bool {
        var params: [String: JSONValue] = ["name": .string(profile), "ui_meta": .object([Self.key: value])]
        if let revision {
            params["ui_meta_expected_revisions"] = .object([Self.key: .number(Double(revision))])
        }
        let result = try await channel.call("profiles.configure", params: .object(params))
        if let conflicts = result["applied"]?["ui_meta_conflicts"], conflicts != .null { return false }
        guard result["applied"]?["ui_meta"]?.boolValue == true else {
            throw GatewayError.rpc(code: 0, message: String(localized: "The gateway didn't keep it."))
        }
        return true
    }

    private static var conflict: GatewayError {
        .rpc(
            code: 0,
            message: String(localized: "This Bot's pause was changing on another device. Try again."))
    }
}
