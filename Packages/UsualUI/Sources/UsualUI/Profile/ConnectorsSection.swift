import HermesKit
import SwiftUI

/// The apps the agent reaches through your Nous Portal account (Hermes's hosted connectors), on
/// the Apps page under its MCP servers. Shown only when the gateway offers them. The Apps page
/// loads it: a section can be empty, with no view to hang a load on.
struct ConnectorsSection: View {
    let list: ConnectorList
    let agentName: String
    /// Opens an app's accounts and tools. The page shows the sheet: a row can go as the list reloads.
    let open: (ConnectorList.Connector) -> Void
    /// The page has the app's sheet up, which says its messages.
    var isCovered = false

    var body: some View {
        switch list.phase {
        case .loading, .unavailable:
            EmptyView()
        case .failed(let message):
            Section {
                ProfileFailure(message: message) { await list.refresh() }
            } header: {
                ProfileSectionHeader("Connected accounts")
            }
        case .ready:
            Section {
                if list.connectors.isEmpty {
                    Text("No apps to connect yet.").foregroundStyle(.secondary)
                }
                ForEach(list.connectors) { connector in
                    ConnectorRow(connector: connector, list: list) { open(connector) }
                }
                if let notice = list.notice {
                    Text(notice).foregroundStyle(.secondary)
                }
                if let problem = list.problem {
                    ProblemNote(problem, announces: !isCovered)
                }
            } header: {
                ProfileSectionHeader("Connected accounts")
            } footer: {
                Text(
                    "Signed in through your Nous Portal. \(agentName) can also ask to connect one in chat."
                )
            }
        }
    }
}

/// An app and its accounts in one row: its name opens them, and the button connects it.
struct ConnectorRow: View {
    let connector: ConnectorList.Connector
    let list: ConnectorList
    let open: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Button(action: open) {
                HStack(spacing: 12) {
                    ServiceTile(name: connector.name)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(connector.name)
                            .lineLimit(1, accessibility: 3)
                        if let words = status.words {
                            // A problem shows whole: it says what to do next.
                            Text(words)
                                .clientFont(.subheadline)
                                .foregroundStyle(status.isProblem ? Theme.danger : Theme.secondaryInk)
                                .lineLimit(status.isProblem ? nil : 2)
                                .fixedSize(horizontal: false, vertical: status.isProblem)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .accessibilityElement(children: .combine)
            .accessibilityHint(Text("Shows its accounts and tools"))
            ConnectorAction(connector: connector, list: list, manage: open).controlSize(.small)
        }
    }

    private var status: ConnectorStatus { ConnectorStatus(connector: connector, list: list) }
}

/// The first letter of a service's name, where there's no picture of it.
struct ServiceTile: View {
    let name: String
    var symbol: String?
    var side: CGFloat = 28
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: side * 0.26)
        Group {
            #if os(macOS)
                if let image = ServiceMarks.image(name, dark: scheme == .dark) {
                    Image(nsImage: image).resizable().scaledToFit()
                        .zoomedFrame(width: side * 0.55, height: side * 0.55)
                } else { fallback }
            #else
                fallback
            #endif
        }
        .zoomedFrame(width: side, height: side)
        .background(Theme.bubble, in: shape)
        .overlay { shape.strokeBorder(Theme.border, lineWidth: 1) }
        .accessibilityHidden(true)
    }

    @ViewBuilder private var fallback: some View {
        if let symbol {
            Image(systemName: symbol).zoomedFont(size: side * 0.46).foregroundStyle(Theme.secondaryInk)
        } else {
            Text(String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
                .zoomedFont(size: side * 0.42, weight: .semibold)
                .foregroundStyle(Theme.ink)
        }
    }
}

/// Connect, Stop, or Manage for one that's connected.
struct ConnectorAction: View {
    let connector: ConnectorList.Connector
    let list: ConnectorList
    /// `nil` in the app's own sheet.
    var manage: (() -> Void)?

    @Environment(\.gatewayOnline) private var isOnline
    private var page = SignInPage()

    init(connector: ConnectorList.Connector, list: ConnectorList, manage: (() -> Void)? = nil) {
        self.connector = connector
        self.list = list
        self.manage = manage
    }

    var body: some View {
        Group {
            switch list.connecting[connector.id] {
            case .starting, .waiting:
                Button("Stop") { Task { await list.cancelConnecting(connector) } }
                    .buttonStyle(.clickable(.bordered))
                    .accessibilityLabel(Text("Stop connecting \(connector.name)"))
            case .failed, nil:
                if list.changing.contains(connector.id) {
                    ProgressView().accessibilityLabel(Text("Changing \(connector.name)"))
                } else if !connector.isYours {
                    connect("Connect").accessibilityLabel(Text("Connect \(connector.name)"))
                } else if connector.canReconnect {
                    connect("Reconnect").accessibilityLabel(Text("Reconnect \(connector.name)"))
                } else if let manage {
                    Button("Manage", action: manage)
                        .buttonStyle(.clickable(.bordered))
                        .accessibilityLabel(Text("Manage \(connector.name)"))
                }
            }
        }
        .onChange(of: connector.isConnected) { page.close() }
        .onChange(of: list.connecting[connector.id] == nil) { page.close() }
    }

    private func connect(_ title: LocalizedStringKey) -> some View {
        Button(title) { Task { await list.connect(connector) { page.open($0) } } }
            .buttonStyle(.inkProminent)
            .disabled(!isOnline)
    }
}

/// How an app's accounts are doing, in a few words.
@MainActor
struct ConnectorStatus {
    let connector: ConnectorList.Connector
    let list: ConnectorList

    var isProblem: Bool {
        switch list.connecting[connector.id] {
        case .failed: true
        case .starting, .waiting: false
        case nil: connector.needsSignIn || (connector.statusReason != nil && !connector.isConnected)
        }
    }

    var words: String? {
        switch list.connecting[connector.id] {
        case .starting: return String(localized: "Getting the sign-in page…")
        case .waiting: return String(localized: "Waiting for you to finish signing in…")
        case .failed(let reason): return reason
        case nil: break
        }
        let count = connector.accounts.count
        guard connector.isYours else { return connector.statusReason ?? connector.summary }
        guard connector.needsSignIn else {
            return count > 1
                ? String(localized: "Connected · \(count) accounts") : String(localized: "Connected")
        }
        if count > 1, !connector.lapsedAccounts.isEmpty {
            return String(localized: "\(connector.lapsedAccounts.count) of \(count) accounts need signing in again")
        }
        return connector.statusReason ?? String(localized: "Needs signing in again")
    }
}
