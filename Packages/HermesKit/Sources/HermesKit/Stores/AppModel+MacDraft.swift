#if os(macOS)
    import Foundation

    extension AppModel {
        /// A Mac Service never uses the send/queue pathways. Verify the destination again after
        /// file I/O. Session IDs include the profile, but a Bot ID can reappear on another gateway.
        public func addMacDraft(text: String, files: [Attachment], to id: Contact.ID, gateway: String) -> Bool {
            guard isSignedIn, activeGateway?.id == gateway, !lock.isLocked,
                !files.isEmpty || text.nonBlank != nil, files.count <= 8,
                !files.contains(where: \.isTooLarge),
                files.reduce(0, { $0 + $1.data.count }) <= Attachment.fileSizeLimit
            else { return false }
            let contact: Contact?
            if SessionRef.isSession(id) {
                guard sessionRows.contains(where: { $0.id == id && !$0.isArchived }) else { return false }
                contact = sessionContact(for: id)
            } else {
                contact = contacts.first { $0.kind == .agent && $0.id == id }
            }
            guard let contact else { return false }
            if let body = text.nonBlank { appendToDraft(body, in: id) }
            if !files.isEmpty { thread(for: contact).returnedAttachments += files }
            requestedContactID = id
            return true
        }
    }
#endif
