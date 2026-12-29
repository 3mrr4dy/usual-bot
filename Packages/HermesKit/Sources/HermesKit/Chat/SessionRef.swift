import Foundation

/// An independent session, one of a Bot's chats that isn't its one Bot Chat, as the app's chat IDs
/// name it: the Bot's profile and the session's stored ID. Session chats live beside the Bots'
/// (`AppModel.threads`, `Drafts`), and never in `AppModel.contacts`.
public struct SessionRef: Hashable, Sendable {
    /// New Session: a draft with nothing on the gateway until its first message. There's only
    /// ever one, so asking for it again shows the same draft.
    public static let newID: Contact.ID = "session:new"
    private static let prefix = "session:"

    public let profile: String
    public let storedID: String

    public var id: Contact.ID {
        let escaped = profile.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? profile
        return Self.prefix + escaped + ":" + storedID
    }

    /// `nil` for a stored ID that couldn't be a session's.
    public init?(profile: String, storedID: String) {
        guard !profile.isEmpty, storedID.nonBlank != nil, storedID != ".", storedID != "..",
            !storedID.contains("/")
        else { return nil }
        self.profile = profile
        self.storedID = storedID
    }

    /// `nil` for a Bot's or room's ID, and for New Session.
    public init?(id: Contact.ID) {
        guard Self.isSession(id) else { return nil }
        let parts = id.dropFirst(Self.prefix.count).split(
            separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
        guard parts.count == 2, let profile = String(parts[0]).removingPercentEncoding else { return nil }
        self.init(profile: profile, storedID: String(parts[1]))
    }

    /// A session's chat, New Session included.
    public static func isSession(_ id: Contact.ID) -> Bool { id.hasPrefix(prefix) }
}

/// How a New Session's first message goes: it makes the session, then sends there.
struct SessionStart {
    let isAvailable: @MainActor () -> Bool
    /// Whether the message went. If not, it's back in New Session's message box.
    let send: @MainActor (_ text: String, _ files: [Attachment]) async -> Bool
}

extension Contact {
    /// The Bot this chat is with, for its picture: a session is drawn as its Bot.
    public var botID: Contact.ID { SessionRef.isSession(id) ? details?.profile ?? id : id }
}
