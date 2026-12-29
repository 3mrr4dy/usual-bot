import HermesKit

/// What a picture that stands alone shows for its chat: on its rim, beside its name, and whether
/// the name is bold. The rail puts one mark on the rim: needs you, else the count, else working,
/// else marked unread, and so do the Mac's pinned tiles, as on the web. The phone's put the count (or
/// the marked-unread dot) beside the name, so the rim keeps only the status and both show at once.
struct UnreadMarks: Equatable {
    enum Rim: Equatable { case needsYou, count(Int), working, markedUnread }
    enum BesideName: Equatable { case count(Int), dot }

    var rim: Rim?
    var besideName: BesideName?
    var nameIsBold: Bool
}

extension UnreadMarks {
    /// A count in a badge: "99+" past two digits, so a busy chat's badge stays a badge.
    static func shown(_ count: Int) -> String {
        count > 99 ? String(localized: "99+") : count.formatted()
    }

    init(activity: Contact.Activity, unreadCount: Int, isMarkedUnread: Bool, countBesideName: Bool) {
        let unread: BesideName? = unreadCount > 0 ? .count(unreadCount) : isMarkedUnread ? .dot : nil
        nameIsBold = unread != nil
        switch (activity, countBesideName) {
        case (.needsYou, _): rim = .needsYou
        case (.working, true): rim = .working
        case (_, true): rim = nil
        case (_, false) where unreadCount > 0: rim = .count(unreadCount)
        case (.working, false): rim = .working
        case (.idle, false): rim = isMarkedUnread ? .markedUnread : nil
        }
        besideName = countBesideName ? unread : nil
    }

    init(_ contact: Contact, countBesideName: Bool) {
        self.init(
            activity: contact.activity, unreadCount: contact.unreadCount, isMarkedUnread: contact.isMarkedUnread,
            countBesideName: countBesideName)
    }
}
