import Foundation

/// What a session runs with: its model, approvals and tools, as Hermes says now (`session.info`).
/// Launch details, environment variables and connector errors in the answer are left out.
public struct SessionToolSummary: Equatable, Sendable {
    public let model: String?
    public let approval: String?
    /// Toolsets it can use. A tool in one may load only when it's needed.
    public let toolsets: [String]
    /// Tools loaded already, by name.
    public let loaded: [String]
    public let unavailable: [String]
    public let count: Int

    /// `nil` when the gateway says nothing about tools.
    init?(_ result: JSONValue) {
        var info = result
        if case .object? = result["info"] { info = result["info"] ?? result }
        var listed: [JSONValue] = []
        var saysTools = info["tool_count"]?.intValue != nil
        switch info["tools"] {
        case .array(let tools)?:
            listed = tools
            saysTools = true
        case .object(let groups)?:
            listed = groups.sorted { $0.key < $1.key }.flatMap { CanonicalProtocol.rows($0.value) }
            saysTools = true
        default: break
        }
        if case .array? = info["enabled_toolsets"] { saysTools = true }
        guard saysTools else { return nil }
        let availability = info["tool_availability"]
        let off = Self.names(CanonicalProtocol.rows(availability?["unavailable_toolsets"]))
        let disabled = Self.names(CanonicalProtocol.rows(availability?["disabled_tools"]))
        unavailable = off
        toolsets = Self.names(CanonicalProtocol.rows(info["enabled_toolsets"])).filter { !off.contains($0) }
        loaded = Self.names(listed).filter { !disabled.contains($0) }
        count = info["tool_count"]?.intValue ?? loaded.count
        model = info["model"]?.stringValue?.nonBlank
        approval = info["approval_mode"]?.stringValue?.nonBlank
    }

    private static func names(_ values: [JSONValue]) -> [String] {
        var seen: Set<String> = []
        return values.compactMap { value in
            let name = (value.stringValue ?? value["name"]?.stringValue)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            guard let name, !name.isEmpty, seen.insert(name).inserted else { return nil }
            return name
        }
    }
}

extension AppModel {
    /// Reads what the open session `id` runs with. `nil` in the demo, which has no gateway to ask.
    public func sessionTools(of id: Contact.ID) async throws -> SessionToolSummary? {
        if isDemo { return nil }
        guard let channel, link.isOnline, let ref = SessionRef(id: id), let session = threads[id]?.liveSessionID
        else { throw GatewayError.disconnected }
        let info = try await channel.call(
            "session.info", params: ["session_id": .string(session), "profile": .string(ref.profile)])
        guard self.channel === channel, threads[id]?.liveSessionID == session else { throw GatewayError.disconnected }
        guard let summary = SessionToolSummary(info) else { throw GatewayError.invalidResponse }
        return summary
    }
}
