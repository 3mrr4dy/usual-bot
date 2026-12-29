import Foundation
import Observation

/// What you've done to sessions in the list: pinned, renamed and archived. Kept on this device for
/// each gateway, and never sent: Hermes and its other apps keep a session's own name and place.
@MainActor
@Observable
public final class SessionMarks {
    private struct Stored: Codable, Equatable {
        var pinned: Set<Contact.ID> = []
        var archived: Set<Contact.ID> = []
        var names: [Contact.ID: String] = [:]
    }

    private var stored = Stored()
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var storageKey: String?

    init(defaults: UserDefaults) {
        self.defaults = defaults
    }

    func isPinned(_ id: Contact.ID) -> Bool { stored.pinned.contains(id) }
    func isArchived(_ id: Contact.ID) -> Bool { stored.archived.contains(id) }
    func name(_ id: Contact.ID) -> String? { stored.names[id] }
    /// Listed under this ID here, so it stays under it (`SessionList.rows(in:of:known:)`).
    func isMarked(_ id: Contact.ID) -> Bool { isPinned(id) || isArchived(id) || name(id) != nil }

    public func setPinned(_ pinned: Bool, _ id: Contact.ID) {
        change { if pinned { $0.pinned.formUnion([id]) } else { $0.pinned.subtract([id]) } }
    }

    /// An archived session keeps its pin for when it's restored.
    public func setArchived(_ archived: Bool, _ id: Contact.ID) {
        change { if archived { $0.archived.formUnion([id]) } else { $0.archived.subtract([id]) } }
    }

    /// An empty name goes back to the session's own.
    public func rename(_ id: Contact.ID, to name: String) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        change { $0.names[id] = name.isEmpty ? nil : String(name.prefix(200)) }
    }

    /// A Bot renamed on the gateway keeps its sessions' marks.
    func renameProfile(from old: String, to new: String) {
        func moved(_ id: Contact.ID) -> Contact.ID {
            guard let ref = SessionRef(id: id), ref.profile == old else { return id }
            return SessionRef(profile: new, storedID: ref.storedID)?.id ?? id
        }
        change {
            $0.pinned = Set($0.pinned.map(moved))
            $0.archived = Set($0.archived.map(moved))
            $0.names = Dictionary($0.names.map { (moved($0.key), $0.value) }, uniquingKeysWith: { $1 })
        }
    }

    private func change(_ edit: (inout Stored) -> Void) {
        var next = stored
        edit(&next)
        guard next != stored else { return }
        stored = next
        // The demo has no key: its marks last until you quit.
        guard let storageKey else { return }
        defaults.set(try? JSONEncoder().encode(stored), forKey: storageKey)
    }

    // MARK: - The open session

    /// The session open when you last used this gateway here. Its ID names the Bot, and it's kept
    /// under the gateway, so it never opens on another.
    var lastOpen: Contact.ID? {
        get { storageKey.flatMap { defaults.string(forKey: $0 + "-open") } }
        set { if let storageKey { defaults.set(newValue, forKey: storageKey + "-open") } }
    }

    // MARK: - This device

    func load(for gateway: GatewayAddress) {
        let key = "sessionMarks-\(gateway.baseURL.absoluteString)"
        storageKey = key
        stored = defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(Stored.self, from: $0) } ?? Stored()
    }

    /// Forgets everything on signing out.
    func clear() {
        if let storageKey {
            defaults.removeObject(forKey: storageKey)
            defaults.removeObject(forKey: storageKey + "-open")
        }
        unload()
    }

    /// Lets go of this gateway's, which stay on this device for coming back to it.
    func unload() {
        storageKey = nil
        stored = Stored()
    }
}

/// The Sessions list in its parts, each newest first.
public struct SessionSections: Equatable, Sendable {
    /// The open session while a search leaves it out, so it doesn't vanish as you type.
    public var open: SessionRow?
    public var pinned: [SessionRow] = []
    public var recent: [SessionRow] = []
    public var archived: [SessionRow] = []

    /// Matches, without the open session kept above them.
    public var count: Int { pinned.count + recent.count + archived.count }
}

extension AppModel {
    /// The sessions whose name, newest message or Bot has every word of `query`; all without one.
    public func sessionSections(matching query: String = "", open: Contact.ID? = nil) -> SessionSections {
        let words = MessageSearch.fold(query).split(whereSeparator: \.isWhitespace)
        var sections = SessionSections()
        for row in sessionRows {
            if !words.isEmpty {
                let bot = sessionContact(for: row.id)?.name
                let text = MessageSearch.fold(
                    [row.name, row.preview, bot, row.ref.profile].compactMap(\.self).joined(separator: "\n"))
                guard words.allSatisfy({ text.contains($0) }) else {
                    if row.id == open { sections.open = row }
                    continue
                }
            }
            if row.isArchived {
                sections.archived.append(row)
            } else if row.isPinned {
                sections.pinned.append(row)
            } else {
                sections.recent.append(row)
            }
        }
        return sections
    }
}
