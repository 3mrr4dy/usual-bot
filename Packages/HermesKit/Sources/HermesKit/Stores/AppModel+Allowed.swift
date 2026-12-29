import Foundation

extension AppModel {
    /// The Always-allow rules of `contact`'s profile. Call `AlwaysAllowList.refresh()` to load them.
    public func allowed(for contact: Contact) -> AlwaysAllowList {
        // A session has its Bot's own: New Session's ID stays the same whichever Bot it's with.
        let contact = owner(of: contact)
        if let list = allowLists[contact.id] { return list }
        let list = AlwaysAllowList(profile: contact.details?.profile ?? contact.id, auth: { [weak self] in self?.auth })
        list.channel = { [weak self] in self?.channel }
        #if DEBUG
            if isDemo { list.showDemo(DemoApprovals.rules[contact.id] ?? []) }
        #endif
        allowLists[contact.id] = list
        return list
    }
}
