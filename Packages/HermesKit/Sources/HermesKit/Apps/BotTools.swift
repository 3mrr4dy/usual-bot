import Foundation
import Observation

/// One Bot's tools, read from its open chat. Never opens a chat to find out: that would start a
/// session you didn't ask for.
@MainActor
@Observable
public final class BotToolList {
    public enum Phase: Equatable {
        /// No chat with it is open here, so Hermes has nothing to report.
        case noChat
        case loading
        case ready(SessionToolSummary)
        case failed
    }

    public let profile: String
    public private(set) var phase: Phase = .noChat

    private let channel: @MainActor () -> JSONRPCChannel?
    private let sessionID: @MainActor () -> String?
    @ObservationIgnored private var read: UUID?

    init(
        profile: String, channel: @escaping @MainActor () -> JSONRPCChannel?,
        sessionID: @escaping @MainActor () -> String?
    ) {
        self.profile = profile
        self.channel = channel
        self.sessionID = sessionID
    }

    public func refresh() async {
        let read = UUID()
        self.read = read
        guard let channel = channel(), let session = sessionID() else {
            phase = .noChat
            return
        }
        if case .ready = phase {} else { phase = .loading }
        let answer = try? await channel.call(
            "session.info", params: ["session_id": .string(session), "profile": .string(profile)])
        guard self.read == read else { return }
        // Another session's answer says nothing about this one.
        guard self.channel() === channel, sessionID() == session else {
            phase = .noChat
            return
        }
        if let answer, let summary = SessionToolSummary(answer) {
            phase = .ready(summary)
        } else {
            phase = .failed
        }
    }
}
