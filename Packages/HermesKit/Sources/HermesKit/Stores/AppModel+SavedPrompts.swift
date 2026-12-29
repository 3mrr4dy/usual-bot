import Foundation

extension AppModel {
    /// The saved prompts of the gateway in use; `nil` while you're signed out.
    public var savedPrompts: SavedPromptLibrary? {
        guard isSignedIn, let gateway = activeGateway else { return nil }
        var isKept = true
        #if DEBUG
            isKept = !isDemo
        #endif
        SavedPromptShelf.tidy(keeping: Set(gateways.map(\.id)), defaults: defaults)
        return SavedPromptShelf.library(for: gateway.id, defaults: defaults, isKept: isKept)
    }

    /// Deletes a gateway's saved prompts, as you sign out of it. Without this they go the next time
    /// saved prompts are asked for.
    public func forgetSavedPrompts(of gateway: SavedGateway.ID) {
        SavedPromptShelf.forget(gateway, defaults: defaults)
    }

    /// Puts words after what's typed in a chat's or room's message box, and sends nothing. The
    /// quotes among what's typed keep their places. `false` when the gateway in use has no such chat.
    @discardableResult
    public func addToDraft(_ words: String, in id: Contact.ID) -> Bool {
        guard isSignedIn, !words.isEmpty,
            threads[id] != nil || rooms[id] != nil || contacts.contains(where: { $0.id == id })
        else { return false }
        let draft = drafts[id]
        // A quote at the very end isn't in the text, so the words would run on from it.
        let endsInQuote = drafts[quotes: id].contains { ($0.at ?? -1) >= draft.utf16.count }
        drafts[id] =
            endsInQuote ? draft + "\n\n" + words : PromptInsertion(words, into: draft, at: nil).text
        return true
    }
}
