import HermesKit
import SwiftUI

#if os(macOS)
    /// A page's search, which ⌘F goes to. Esc clears it.
    struct ConnectionsSearch: View {
        let title: LocalizedStringKey
        @Binding var text: String
        @FocusState private var isFocused: Bool

        var body: some View {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                TextField(title, text: $text)
                    .textFieldStyle(.plain)
                    .scaledFont(size: 14)
                    .textInputTint()
                    .focused($isFocused)
                    .onKeyPress(.escape) {
                        guard !text.isEmpty else { return .ignored }
                        text = ""
                        return .handled
                    }
                if !text.isEmpty {
                    Button("Clear Search", systemImage: "xmark") {
                        text = ""
                        isFocused = true
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.clickable)
                    .scaledFont(size: 11, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                }
            }
            .padding(.horizontal, 12)
            .zoomedFrame(minHeight: 36)
            .background { SettingsFieldFill(isFocused: isFocused) }
            .background {
                Button("Search") { isFocused = true }
                    .keyboardShortcut("f", modifiers: .command)
                    .hidden()
                    .accessibilityHidden(true)
            }
        }
    }

    /// A row that opens something: a picture, a name, a line under it and a chevron.
    struct ConnectionsLink<Icon: View>: View {
        let title: String
        var detail: String?
        var isProblem = false
        @ViewBuilder let icon: () -> Icon
        let open: () -> Void

        var body: some View {
            Button(action: open) {
                HStack(spacing: 12) {
                    icon().accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: title).desktopType(.body).lineLimit(1)
                        if let detail {
                            Text(verbatim: detail)
                                .scaledFont(size: 12.5)
                                .foregroundStyle(isProblem ? Theme.danger : Theme.secondaryInk)
                                .lineLimit(2)
                        }
                    }
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.forward")
                        .scaledFont(size: 11, weight: .semibold)
                        .foregroundStyle(Theme.secondaryInk)
                        .accessibilityHidden(true)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .accessibilityElement(children: .combine)
        }
    }

    /// The gateway can't be reached: what's here can be read, and nothing changed.
    struct ConnectionsOffline: View {
        @Environment(\.gatewayOnline) private var isOnline

        var body: some View {
            if !isOnline {
                DesktopNotice(
                    text: Text("Hermes is offline. You can look, but changes wait until it’s back."),
                    symbol: "wifi.slash", isProblem: false)
            }
        }
    }

    /// How a connection is doing, for the lists that mix accounts and servers.
    @MainActor
    enum ConnectedAppWords {
        static func detail(_ app: ConnectedApp, in connections: BotConnections) -> String? {
            switch app {
            case .account(let connector):
                ConnectorStatus(connector: connector, list: connections.connectors).words
            case .server(let server):
                [server.location.nilIfEmpty, AppStatus(server: server, list: connections.apps).words]
                    .compactMap { $0 }.joined(separator: " · ")
            }
        }
    }

    extension String {
        fileprivate var nilIfEmpty: String? { isEmpty ? nil : self }
    }

    /// An account's letter, or a server's symbol.
    struct ConnectedAppIcon: View {
        let app: ConnectedApp

        var body: some View {
            switch app {
            case .account(let connector): ServiceTile(name: connector.name)
            case .server(let server):
                ServiceTile(name: server.name, symbol: AppSymbol.name(for: server))
            }
        }
    }
#endif
