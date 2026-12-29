import Foundation
import Observation

/// A Hermes plugin on the gateway, as one profile has it.
public struct InstalledPlugin: Identifiable, Equatable, Sendable {
    /// Hermes's key for it, which switching it needs.
    public let id: String
    public let name: String
    public let version: String?
    public let summary: String?
    public let isBundled: Bool
    public internal(set) var isEnabled: Bool
    /// Usual Bot's own plugin is looked after in Settings, and a state Hermes doesn't name is
    /// left alone.
    public let canSwitch: Bool

    static func rows(in answer: JSONValue) throws -> [InstalledPlugin] {
        guard case .array(let rows) = answer["plugins"] else { throw GatewayError.invalidResponse }
        var seen: Set<String> = []
        return rows.compactMap { row -> InstalledPlugin? in
            guard let key = row["key"]?.stringValue?.nonBlank, let name = row["name"]?.stringValue?.nonBlank,
                seen.insert(key).inserted
            else { return nil }
            let status = row["status"]?.stringValue
            let isOurs = key == UsualPlugin.name || name == UsualPlugin.name
            return InstalledPlugin(
                id: key, name: name, version: row["version"]?.stringValue?.nonBlank,
                summary: row["description"]?.stringValue?.nonBlank,
                isBundled: row["source"]?.stringValue == "bundled", isEnabled: status == "enabled",
                canSwitch: !isOurs && ["enabled", "disabled", "not enabled"].contains(status))
        }
        .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }
}

/// One profile's plugins: listed, and switched on or off after you confirm. Adding one is asked of
/// the main Bot, since its code runs on the gateway.
@MainActor
@Observable
public final class InstalledPluginList {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    public let profile: String
    public private(set) var phase: Phase = .loading
    public private(set) var plugins: [InstalledPlugin] = []
    /// The plugin being switched. One at a time.
    public private(set) var changing: InstalledPlugin.ID?
    public private(set) var notice: String?
    public private(set) var problem: String?

    private let channel: @MainActor () -> JSONRPCChannel?
    @ObservationIgnored private var refreshing: Task<Void, Never>?
    @ObservationIgnored private var generation = 0

    init(profile: String, channel: @escaping @MainActor () -> JSONRPCChannel?) {
        self.profile = profile
        self.channel = channel
    }

    /// Reloads the list. Keeps showing the old one if the reload fails, and says so.
    public func refresh() async {
        if let refreshing { return await refreshing.value }
        let task = Task {
            await load()
            refreshing = nil
        }
        refreshing = task
        await task.value
    }

    private func load() async {
        guard let channel = channel() else {
            fail(String(localized: "Reconnect to Hermes to check plugins."))
            return
        }
        let read = generation
        do {
            let answer = try await channel.call(
                "plugins.manage", params: ["action": "list", "profile": .string(profile)], timeout: .seconds(45))
            let loaded = try InstalledPlugin.rows(in: answer)
            // A switch made meanwhile is newer than this answer.
            guard self.channel() === channel, read == generation else { return }
            if loaded != plugins { plugins = loaded }
            phase = .ready
            problem = nil
        } catch {
            fail(String(localized: "Couldn’t refresh plugins. Check the gateway and try again."))
        }
    }

    private func fail(_ message: String) {
        if phase == .ready { problem = message } else { phase = .failed(message) }
    }

    /// Turns a plugin on or off for this profile, once you've confirmed it.
    public func setEnabled(_ enabled: Bool, for plugin: InstalledPlugin) async {
        guard changing == nil, let current = plugins.first(where: { $0.id == plugin.id }), current.canSwitch,
            current.isEnabled != enabled
        else { return }
        notice = nil
        problem = nil
        guard let channel = channel() else {
            problem = String(localized: "Reconnect to Hermes and try again.")
            return
        }
        changing = plugin.id
        defer { changing = nil }
        do {
            let answer = try await channel.call(
                "plugins.manage",
                params: [
                    "action": "toggle", "profile": .string(profile), "key": .string(plugin.id),
                    "enable": .bool(enabled),
                ], timeout: .seconds(45))
            guard self.channel() === channel, answer["ok"]?.boolValue == true
            else { throw GatewayError.invalidResponse }
            generation += 1
            if let index = plugins.firstIndex(where: { $0.id == plugin.id }) { plugins[index].isEnabled = enabled }
            notice =
                answer["restart_required"]?.boolValue == true
                ? String(localized: "Saved. Restart Hermes to finish applying the change.")
                : enabled
                    ? String(localized: "Turned on \(plugin.name).") : String(localized: "Turned off \(plugin.name).")
        } catch {
            problem = String(localized: "Couldn’t confirm the change. Refresh the list before trying again.")
        }
    }
}
