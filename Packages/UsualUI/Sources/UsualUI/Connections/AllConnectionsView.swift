import HermesKit
import SwiftUI

#if os(macOS)
    /// Every Bot at a glance, what needs you, and a search through all their connections.
    struct AllConnectionsView: View {
        let store: ConnectionsStore
        /// The gateway's name.
        let gateway: String
        /// Opens a Bot's page, on one of its connections if there's one.
        let open: (Contact, ConnectedApp.ID?) -> Void

        @Environment(\.gatewayOnline) private var isOnline
        @State private var query = ""
        @State private var onlyAttention = false
        @State private var showsAll = false
        private static let shownAtFirst = 8

        private var isSearching: Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

        var body: some View {
            VStack(spacing: 0) {
                header
                content
            }
            .onChange(of: query) { showsAll = false }
        }

        private var header: some View {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Connections").desktopType(.title).accessibilityAddTraits(.isHeader)
                        if !gateway.isEmpty { Text(verbatim: gateway).desktopType(.detail) }
                    }
                    Spacer(minLength: 8)
                    if store.isLoadingAll {
                        ProgressView().controlSize(.small).accessibilityLabel(Text("Checking every Bot"))
                    }
                    Button("Check Again") { Task { await store.refreshAll() } }
                        .buttonStyle(DesktopPillStyle(tone: .soft))
                        .disabled(!isOnline || store.isLoadingAll)
                }
                ConnectionsSearch(title: "Search every Bot’s connections", text: $query)
                ConnectionsOffline()
            }
            .padding(.horizontal, 20)
            .padding(.top, 18)
            .padding(.bottom, 4)
        }

        private var content: some View {
            let attention = store.attention
            return Form {
                if isSearching {
                    results
                } else {
                    if !attention.isEmpty { banner(attention.count) }
                    if onlyAttention, !attention.isEmpty {
                        Section { ForEach(attention) { row($0) } }
                    } else {
                        bots
                    }
                }
            }
            .clientForm()
            .onChange(of: attention.isEmpty) { if attention.isEmpty { onlyAttention = false } }
        }

        private func banner(_ count: Int) -> some View {
            Section {
                HStack(spacing: 10) {
                    Image(systemName: "exclamationmark.circle")
                        .foregroundStyle(DesktopTokens.needsYouInk)
                        .accessibilityHidden(true)
                    Text(count == 1 ? "1 connection needs attention" : "\(count) connections need attention")
                        .desktopType(.body)
                    Spacer(minLength: 8)
                    Button(onlyAttention ? "Show All Bots" : "Show") { onlyAttention.toggle() }
                        .buttonStyle(DesktopPillStyle(tone: .soft))
                }
            }
        }

        @ViewBuilder private var bots: some View {
            Section {
                if store.bots.isEmpty {
                    EmptyNote(symbol: "person.2", title: "No Bots", detail: "This gateway has no Bots yet.")
                }
                ForEach(store.bots) { bot in
                    let connections = store.connections(for: bot)
                    HStack(spacing: 8) {
                        ConnectionsLink(
                            title: bot.name, detail: summary(connections), isProblem: connections.failure != nil
                        ) {
                            AgentAvatar(contact: bot, size: 30, showsStatus: false)
                        } open: {
                            open(bot, nil)
                        }
                        if connections.failure != nil {
                            Button("Try Again") { Task { await connections.refreshApps() } }
                                .buttonStyle(DesktopPillStyle(tone: .soft))
                                .disabled(!isOnline)
                                .accessibilityLabel(Text("Try \(bot.name) again"))
                        }
                    }
                }
            } header: {
                Text("Bots")
            } footer: {
                Text("Apps and accounts are set for each Bot. An account belongs to your Nous Portal.")
            }
        }

        private func summary(_ connections: BotConnections) -> String {
            if let failure = connections.failure { return failure }
            if connections.isLoading {
                return isOnline ? String(localized: "Checking…") : String(localized: "Not checked yet")
            }
            let apps = String(localized: "\(connections.serversOn) of \(connections.apps.servers.count) apps on")
            guard connections.connectors.phase == .ready else { return apps }
            let count = connections.accountsConnected
            let accounts =
                count == 1
                ? String(localized: "1 account connected") : String(localized: "\(count) accounts connected")
            return "\(apps) · \(accounts)"
        }

        // MARK: - Search

        @ViewBuilder private var results: some View {
            let found = store.matches(query, keywords: ServiceMarks.keywords)
            let shown = showsAll ? found : Array(found.prefix(Self.shownAtFirst))
            let bots = store.bots(matching: query)
            if !found.isEmpty {
                Section("Connections") {
                    ForEach(shown) { row($0) }
                    if shown.count < found.count {
                        Button("Show All \(found.count)") { showsAll = true }.formRowButton()
                    }
                }
            }
            if !bots.isEmpty {
                Section("Bots") {
                    ForEach(bots) { bot in
                        ConnectionsLink(title: bot.name, detail: summary(store.connections(for: bot))) {
                            AgentAvatar(contact: bot, size: 30, showsStatus: false)
                        } open: {
                            open(bot, nil)
                        }
                    }
                }
            }
            if found.isEmpty, bots.isEmpty {
                Section {
                    VStack(spacing: 0) {
                        DesktopState(
                            symbol: "magnifyingglass", title: Text("Nothing matches"),
                            detail: Text("Open a Bot to look through the apps it could add."))
                        Button("Clear Search") { query = "" }.buttonStyle(DesktopPillStyle(tone: .soft))
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            let missing = store.bots.filter { store.connections(for: $0).failure != nil }
            if !missing.isEmpty {
                Section {
                    Text("Not searched: \(missing.map(\.name).formatted(.list(type: .and))). They didn’t load.")
                        .desktopType(.detail)
                }
            }
        }

        private func row(_ match: ConnectionsStore.Match) -> some View {
            let connections = store.connections(for: match.bot)
            return ConnectionsLink(
                title: match.app.title,
                detail: [match.bot.name, ConnectedAppWords.detail(match.app, in: connections)]
                    .compactMap { $0 }.joined(separator: " · "),
                isProblem: connections.needsAttention(match.app)
            ) {
                ConnectedAppIcon(app: match.app)
            } open: {
                open(match.bot, match.app.id)
            }
        }
    }
#endif
