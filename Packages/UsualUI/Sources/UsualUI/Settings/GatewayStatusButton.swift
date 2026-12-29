import HermesKit
import SwiftUI

#if os(macOS)
    /// Which gateway this is and whether it's reachable, at the start of the Mac sidebar's footer, as
    /// the web app has it: the gateway's initial with its state as a dot, its name, and a line under
    /// it only when there's something to say. A press opens its menu (`FooterMenu`). In the rail it's
    /// the initial alone.
    ///
    /// The row is the button's label, so all of it shows the hand and takes the click.
    struct GatewayStatusButton: View {
        let model: AppModel
        let gateway: GatewayAddress
        var compact = false
        let isOpen: Bool
        let action: () -> Void
        @State private var labelIsCut = false

        /// The row's height, and the rail button's width.
        static let height: CGFloat = 44

        var body: some View {
            Button(action: action) {
                label
            }
            .buttonStyle(DesktopRowButtonStyle(shape: shape, isOpen: isOpen))
            .desktopFocusRing(in: shape)
            // A long address is cut short, and the rail has no name: then the tooltip has all of it.
            // None while the menu is open: the menu shows the same.
            .tip((labelIsCut || compact) && !isOpen ? String("\(name) · \(statusText)") : "", hint: false)
            .accessibilityLabel(Text("Gateway \(name), \(statusText)"))
            .accessibilityValue(value)
            .accessibilityAddTraits(isOpen ? .isSelected : [])
            .accessibilityHint(Text("Shows the gateway, Needs You, the Inbox, Routines and Settings"))
        }

        /// Far past half the rail button's height, so it's a circle at any zoom.
        private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: compact ? 200 : 13) }

        @ViewBuilder private var label: some View {
            if compact {
                disc(size: 35).zoomedFrame(width: Self.height, height: Self.height)
            } else {
                HStack(spacing: 10) {
                    disc(size: 30)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: name)
                            .desktopText(.name)
                            .lineLimit(1)
                            .readsCutShort($labelIsCut)
                            .environment(
                                \.layoutDirection,
                                TextDirection.of(name) == .rightToLeft ? .rightToLeft : .leftToRight)
                        if let subline {
                            // Whole words at any width: a word or two where the sentence is too long.
                            ViewThatFits(in: .horizontal) {
                                sublineText(subline.long)
                                sublineText(subline.short)
                            }
                        }
                    }
                    // Not a `Spacer`: its own gap cut the words short beside the footer's buttons.
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.leading, 6)
                .padding(.trailing, 2)
                .zoomedFrame(height: Self.height)
            }
        }

        private func disc(size: CGFloat) -> some View {
            Text(verbatim: initial)
                .scaledFont(size: size * 0.42, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .zoomedFrame(width: size, height: size)
                .background(Theme.ink.opacity(0.1), in: Circle())
                .overlay(alignment: .bottomTrailing) {
                    DesktopDot(color: link.dotColor, size: 10, edge: Theme.window)
                }
        }

        private var initial: String {
            let first: Character? = name.first(where: \.isLetter) ?? name.first
            return first.map { String($0).uppercased() } ?? ""
        }

        private func sublineText(_ words: String) -> some View {
            Text(verbatim: words)
                .desktopText(.subline, color: link.isOnline ? Theme.ink : nil)
                .lineLimit(1)
        }

        /// Nothing while all is well. Another gateway's news shows here, so it's seen without the menu.
        private var subline: (long: String, short: String)? {
            switch link {
            case .connecting: return (String(localized: "Connecting…"), String(localized: "Connecting…"))
            case .offline: return (String(localized: "Offline, retrying…"), String(localized: "Offline"))
            case .online:
                let other = model.gateways.first { model.gatewaysWithNews.contains($0.id) }
                return other.map { (String(localized: "New on \($0.displayName)"), String(localized: "New")) }
            }
        }

        private var link: AppModel.Link { model.link }
        private var name: String { model.activeGateway?.displayName ?? gateway.displayName }
        private var hasNews: Bool { !model.gatewaysWithNews.isEmpty }
        private var unread: Int { model.inbox.unreadCount }

        private var value: Text {
            var parts: [String] = []
            if unread > 0 { parts.append(String(localized: "\(unread) unread in the Inbox")) }
            if hasNews { parts.append(String(localized: "New notifications on your other gateway")) }
            return Text(verbatim: parts.joined(separator: ", "))
        }

        private var statusText: String { link.statusText }
    }
#endif

extension View {
    /// Asks before signing out: it can't be undone, and the chats come back only from the gateway.
    func signOutConfirmation(
        isPresented: Binding<Bool>, name: String, signOut: @escaping () -> Void
    ) -> some View {
        confirmationDialog(
            "Sign out of \(name)?", isPresented: isPresented, titleVisibility: .visible
        ) {
            Button("Sign Out", role: .destructive, action: signOut)
            #if os(iOS)
                // iOS 26 hides a confirmation dialog's cancel-role button. A plain Cancel stays
                // visible; a tap outside still dismisses.
                Button("Cancel") {}
            #endif
        } message: {
            SignOutNote()
        }
    }
}

/// Another gateway has notifications waiting.
struct NewsDot: View {
    var body: some View {
        Circle()
            .fill(Theme.primary)
            .zoomedFrame(width: 7, height: 7)
            .accessibilityHidden(true)
    }
}

/// What signing out does, under the button and in its confirmation.
struct SignOutNote: View {
    var body: some View {
        Text("Removes this gateway's sign-in and cached chats from this device.")
    }
}

extension AppModel.Link {
    /// What the connection is doing, for the status button and the iPhone settings button.
    var statusText: String {
        switch self {
        case .online(let dialect):
            // The dashboard holds Bot Chats itself, so the gateway can't deliver into them.
            return dialect == .canonical
                ? String(localized: "Connected")
                : String(
                    localized:
                        "Connected to the dashboard, so routines and other Bots can't post. Use the web app instead.")
        case .connecting: return String(localized: "Connecting…")
        case .offline(let reason): return reason
        }
    }

    var dotColor: Color {
        switch self {
        case .online: return Theme.online
        case .connecting: return Theme.needsYouInk
        case .offline: return Theme.danger
        }
    }

    /// The chat list with nothing in it. Offline, the app retries by itself, but say what to
    /// check rather than "Connecting…", which reads as if it's about to work.
    var emptyListText: String {
        switch self {
        case .online: String(localized: "No Bots on this gateway yet.")
        case .connecting: String(localized: "Connecting…")
        case .offline: String(localized: "Can't reach your gateway. Check your connection or Tailscale.")
        }
    }

    /// Offline, the empty list offers to reconnect now instead of waiting for the next retry.
    var offersTryAgain: Bool {
        if case .offline = self { return true }
        return false
    }
}

#Preview("Contacts") {
    ContactsSplitView(contacts: SampleData.contacts()) { _ in EmptyView() }
        .zoomedFrame(width: 1000, height: 640)
}
