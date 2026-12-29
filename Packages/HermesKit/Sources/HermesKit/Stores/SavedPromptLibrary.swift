import Foundation
import Observation

/// One gateway's saved prompts, the last used first. They stay on this device, and go when you sign
/// out of the gateway.
@MainActor @Observable
public final class SavedPromptLibrary: Identifiable {
    /// The gateway they're for (`SavedGateway.id`).
    public nonisolated let id: SavedGateway.ID
    public private(set) var prompts: [SavedPrompt] = []

    /// `nil` keeps them only while the app runs, as the demo does.
    @ObservationIgnored private let defaults: UserDefaults?
    /// Signed out: a view still open on it mustn't write them back.
    @ObservationIgnored private var isClosed = false
    @ObservationIgnored private let now: () -> Date

    static let keyPrefix = "savedPrompts-"
    private var key: String { Self.keyPrefix + id }

    init(gateway: SavedGateway.ID, defaults: UserDefaults?, now: @escaping () -> Date = { .now }) {
        id = gateway
        self.defaults = defaults
        self.now = now
        if let data = defaults?.data(forKey: Self.keyPrefix + gateway) {
            prompts = (try? JSONDecoder().decode([SavedPrompt].self, from: data)) ?? []
        }
    }

    /// Saves a new prompt, or changes the one with `id`, and puts it first. `nil` when it couldn't be
    /// kept: what you typed must then stay on screen.
    @discardableResult
    public func save(_ id: SavedPrompt.ID?, title: String, text: String) -> SavedPrompt? {
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let prompt = SavedPrompt(
            id: id ?? UUID().uuidString, title: title.trimmingCharacters(in: .whitespacesAndNewlines), text: text,
            usedAt: now())
        return store([prompt] + prompts.filter { $0.id != prompt.id }) ? prompt : nil
    }

    @discardableResult
    public func remove(_ id: SavedPrompt.ID) -> Bool { store(prompts.filter { $0.id != id }) }

    /// It was just put in a message: it comes first next time.
    public func used(_ id: SavedPrompt.ID) {
        guard var prompt = prompts.first(where: { $0.id == id }) else { return }
        prompt.usedAt = now()
        store([prompt] + prompts.filter { $0.id != id })
    }

    @discardableResult
    private func store(_ next: [SavedPrompt]) -> Bool {
        guard !isClosed else { return false }
        if let defaults {
            guard let data = try? JSONEncoder().encode(next) else { return false }
            defaults.set(data, forKey: key)
        }
        prompts = next
        return true
    }

    fileprivate func close() { isClosed = true }
}

/// The libraries in use, one a gateway, so every window shows the same one.
@MainActor
enum SavedPromptShelf {
    private struct Place: Hashable {
        let defaults: ObjectIdentifier
        let gateway: SavedGateway.ID
        let isKept: Bool
    }

    private struct Shelved {
        /// Held, so its identity in `Place` stays its own.
        let defaults: UserDefaults
        let library: SavedPromptLibrary
    }

    private static var shelf: [Place: Shelved] = [:]
    /// The gateways there were when prompts were last tidied, by where they're kept.
    private static var tidied: [ObjectIdentifier: Set<SavedGateway.ID>] = [:]

    static func library(for gateway: SavedGateway.ID, defaults: UserDefaults, isKept: Bool) -> SavedPromptLibrary {
        let place = Place(defaults: ObjectIdentifier(defaults), gateway: gateway, isKept: isKept)
        if let shelved = shelf[place] { return shelved.library }
        let library = SavedPromptLibrary(gateway: gateway, defaults: isKept ? defaults : nil)
        shelf[place] = Shelved(defaults: defaults, library: library)
        return library
    }

    static func forget(_ gateway: SavedGateway.ID, defaults: UserDefaults) {
        for isKept in [true, false] {
            let place = Place(defaults: ObjectIdentifier(defaults), gateway: gateway, isKept: isKept)
            shelf.removeValue(forKey: place)?.library.close()
        }
        defaults.removeObject(forKey: SavedPromptLibrary.keyPrefix + gateway)
    }

    /// Forgets the prompts of every gateway you're no longer signed in to.
    static func tidy(keeping gateways: Set<SavedGateway.ID>, defaults: UserDefaults) {
        let here = ObjectIdentifier(defaults)
        guard tidied[here] != gateways else { return }
        tidied[here] = gateways
        let prefix = SavedPromptLibrary.keyPrefix
        var known = Set(shelf.keys.filter { $0.defaults == here }.map(\.gateway))
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(prefix) {
            known.insert(String(key.dropFirst(prefix.count)))
        }
        for gone in known.subtracting(gateways) { forget(gone, defaults: defaults) }
    }
}
