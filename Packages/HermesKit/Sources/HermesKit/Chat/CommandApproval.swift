import Foundation
import Observation

/// A single gateway setting. Commands with side effects are never sent by a read,
/// nor is an unanswered write automatically retried on another connection.
@MainActor @Observable
public final class CommandApproval {
    public enum Mode: String, Sendable {
        case inherit = "off"
        case bypass = "on"
        case manual, smart, never

        var wire: String { self == .never ? "off" : rawValue }
        var isForChat: Bool { self == .inherit || self == .bypass }

        static func read(_ value: JSONValue?, chat: Bool) -> Self? {
            if chat {
                switch value {
                case .bool(true), .number(1), .string("1"), .string("on"), .string("true"): return .bypass
                case .bool(false), .number(0), .string("0"), .string("off"), .string("false"): return .inherit
                default: return nil
                }
            }
            switch value {
            case .string("manual"): return .manual
            case .string("smart"): return .smart
            case .bool(false), .string("off"): return .never
            default: return nil
            }
        }
    }

    public private(set) var mode: Mode?
    public private(set) var busy = false
    public private(set) var problem: String?
    public private(set) var uncertain = false
    private var subject: String?
    private var revision = 0

    func apply(
        _ requested: Mode?, profile: String, session: String?, demo: Bool, channel: JSONRPCChannel?,
        current: () -> Bool
    ) async {
        let chat = session != nil
        let identity = profile + "\n" + (session ?? "")
        if let requested {
            guard !busy, requested.isForChat == chat, mode != nil, subject == identity else { return }
        }
        if subject != identity {
            mode = nil
            uncertain = false
            subject = identity
        } else if busy { return }
        revision += 1
        let own = revision
        busy = true
        problem = nil
        defer { if own == revision { busy = false } }
        if demo {
            mode = requested ?? mode ?? (chat ? .inherit : .manual)
            return
        }
        guard let channel, current() else {
            problem = String(localized: "Reconnect to check this setting.")
            return
        }
        var params: [String: JSONValue] = [
            "profile": .string(profile), "key": .string(chat ? "yolo" : "approvals.mode")
        ]
        if let session { params["session_id"] = .string(session) }
        do {
            if let requested {
                uncertain = true
                let change = params.merging(["value": .string(requested.wire)]) { _, new in new }
                _ = try await channel.call("config.set", params: .object(change))
                guard own == revision, current() else { return }
            }
            let result = try await channel.call("config.get", params: .object(params))
            guard own == revision, current() else { return }
            guard let actual = Mode.read(result["value"], chat: chat) else {
                problem = String(localized: "This gateway didn't report an approval setting.")
                return
            }
            mode = actual
            uncertain = false
            if let requested, actual != requested {
                problem = String(localized: "Hermes kept the previous setting.")
            }
        } catch {
            guard own == revision else { return }
            problem = AppModel.describe(error)
        }
    }
}

extension ChatThread {
    public var approvalSessionID: String? { sessionID }

    /// A suspended confirmation belongs only to the session that opened it.
    public func chatApproval(_ value: CommandApproval.Mode? = nil, session: String, list: AlwaysAllowList) async {
        guard sessionID == session, !session.isEmpty, value?.isForChat != false else { return }
        let link = channel()
        await commandApproval.apply(value, profile: list.profile, session: session, demo: list.isDemo, channel: link) {
            self.sessionID == session && self.channel() === link
        }
    }
}

extension AlwaysAllowList {
    public func profileApproval(_ value: CommandApproval.Mode? = nil) async {
        guard value?.isForChat != true else { return }
        let link = channel()
        await commandApproval.apply(value, profile: profile, session: nil, demo: isDemo, channel: link) {
            self.channel() === link
        }
    }
}
