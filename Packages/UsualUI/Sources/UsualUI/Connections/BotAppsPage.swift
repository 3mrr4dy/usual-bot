import HermesKit
import SwiftUI

#if os(macOS)
    /// One Bot's accounts and MCP servers, then what it could add, by kind. One search goes through
    /// both.
    struct BotAppsPage: View {
        let bot: Contact
        let connections: BotConnections
        /// A connection to open, picked under All Bots.
        @Binding var picked: ConnectedApp.ID?

        @Environment(\.gatewayOnline) private var isOnline
        @State private var query = ""
        /// One kind of offer alone.
        @State private var kind: AppOfferGroup.ID?
        @State private var expanded: Set<AppOfferGroup.ID> = []
        @State private var server: MCPServer?
        @State private var connector: ConnectorList.Connector?
        @State private var adding: AppAddSheet.Start?
        /// A server just added that wants signing in, opened once the add sheet has gone.
        @State private var openAfterAdding: MCPServer.ID?

        private var apps: MCPServerList { connections.apps }
        private var accounts: ConnectorList { connections.connectors }
        private var isSearching: Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

        var body: some View {
            VStack(spacing: 0) {
                HStack(spacing: 10) {
                    ConnectionsSearch(title: "Search apps", text: $query)
                    Button("Add Your Own App") { adding = .custom }
                        .buttonStyle(DesktopPillStyle(tone: .soft))
                        .disabled(!isOnline || apps.phase != .ready)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 8)
                Form {
                    yours
                    discover
                }
                .clientForm()
                .toggleStyle(.systemSwitch)
            }
            .task(id: isOnline) { if isOnline { await apps.loadCatalog() } }
            .onChange(of: picked, initial: true) { openPicked() }
            .sheet(item: $server) { AppDetailSheet(list: apps, server: $0, agentName: bot.name) }
            .sheet(item: $connector) {
                ConnectorDetailSheet(list: accounts, connector: $0, agentName: bot.name)
            }
            .sheet(item: $adding, onDismiss: openAddedServer) { start in
                AppAddSheet(list: apps, connectorNames: connections.connectorNames, start: start) {
                    openAfterAdding = $0
                }
            }
        }

        private func openPicked() {
            guard let id = picked else { return }
            picked = nil
            guard let app = connections.connected.first(where: { $0.id == id }) else { return }
            open(app)
        }

        private func open(_ app: ConnectedApp) {
            switch app {
            case .account(let account): connector = account
            case .server(let opened): server = opened
            }
        }

        private func openAddedServer() {
            guard let name = openAfterAdding else { return }
            openAfterAdding = nil
            server = apps.servers.first { $0.id == name }
        }

        private var isCovered: Bool { server != nil || connector != nil || adding != nil }

        // MARK: - What it uses

        private var yours: some View {
            Section {
                if apps.needsApply { ApplyNote(list: apps, agentName: bot.name).disabled(!isOnline) }
                if case .failed(let message) = apps.phase {
                    ReloadNote(title: "Couldn’t load its MCP servers", message: message) { await apps.refresh() }
                }
                if case .failed(let message) = accounts.phase {
                    ReloadNote(title: "Couldn’t load its accounts", message: message) {
                        await accounts.refresh()
                    }
                }
                let connected = connections.connected(matching: query, keywords: ServiceMarks.keywords)
                ForEach(connected) { app in
                    switch app {
                    case .account(let account):
                        ConnectorRow(connector: account, list: accounts) { connector = account }
                    case .server(let row):
                        // Its name opens it offline too; the switch is the gateway's.
                        AppRow(server: row, list: apps, canSwitch: isOnline) { server = row }
                    }
                }
                if connections.isLoading, isOnline { RowsLoading() }
                if connected.isEmpty, !connections.isLoading, connections.failure == nil {
                    if isSearching {
                        Text("None of \(bot.name)’s apps match.").desktopType(.detail)
                    } else {
                        EmptyNote(symbol: "square.grid.2x2", title: "No apps", detail: "Connect one below.")
                    }
                }
                ForEach([apps.notice, accounts.notice].compactMap { $0 }, id: \.self) { notice in
                    Text(verbatim: notice).foregroundStyle(Theme.secondaryInk)
                }
                ForEach([apps.problem, accounts.problem].compactMap { $0 }, id: \.self) { problem in
                    ProblemNote(problem, announces: !isCovered)
                }
            } header: {
                Text("\(bot.name)’s apps")
            } footer: {
                if accounts.phase == .unavailable {
                    Text(
                        """
                        Hermes offers no hosted accounts for \(bot.name). They need a Nous Portal sign-in on the \
                        gateway. MCP servers work without one.
                        """)
                } else {
                    Text("MCP servers run on your gateway. Accounts are signed in through your Nous Portal.")
                }
            }
        }

        // MARK: - What it could add

        @ViewBuilder private var discover: some View {
            let groups = BotConnections.groups(connections.offers(matching: query, keywords: ServiceMarks.keywords))
            // A kind picked before the search may have nothing in it now.
            let shown = groups.contains { $0.id == kind } ? groups.filter { $0.id == kind } : groups
            if groups.count > 1 {
                Section {
                    ScrollView(.horizontal) {
                        HStack(spacing: 6) {
                            kindButton(Text("All"), id: nil, isOn: shown.count == groups.count)
                            ForEach(groups) { group in
                                kindButton(
                                    Text(verbatim: group.title), id: group.id,
                                    isOn: shown.count == 1 && shown.first?.id == group.id)
                            }
                        }
                    }
                    .scrollIndicators(.hidden)
                } header: {
                    Text("Discover")
                }
            }
            ForEach(shown) { group in
                let limit = shown.count == 1 ? 8 : 4
                let isWhole = expanded.contains(group.id) || group.offers.count <= limit
                Section {
                    ForEach(isWhole ? group.offers : Array(group.offers.prefix(limit))) { offer($0) }
                    if !isWhole {
                        Button("Show All \(group.offers.count)") { expanded.insert(group.id) }.formRowButton()
                    }
                } header: {
                    // The only kind there is needs no name of its own.
                    if groups.count == 1 { Text("Discover") } else { Text(verbatim: group.title) }
                }
            }
            if case .failed(let message) = apps.catalogPhase {
                Section {
                    ReloadNote(title: "Couldn’t load Hermes’s catalog", message: message) {
                        await apps.loadCatalog()
                    }
                }
            }
            if groups.isEmpty, isSearching {
                Section {
                    VStack(spacing: 0) {
                        DesktopState(
                            symbol: "magnifyingglass", title: Text("Nothing new matches"),
                            detail: Text("You can add an app of your own by its address."))
                        Button("Clear Search") { query = "" }.buttonStyle(DesktopPillStyle(tone: .soft))
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }

        private func kindButton(_ title: Text, id: AppOfferGroup.ID?, isOn: Bool) -> some View {
            Button {
                kind = id
            } label: {
                title.scaledFont(size: 13, weight: .medium)
                    .foregroundStyle(isOn ? Theme.ink : Theme.secondaryInk)
                    .padding(.horizontal, 12)
                    .zoomedFrame(minHeight: 28)
                    .background(isOn ? Theme.ink.opacity(0.09) : .clear, in: Capsule())
                    .contentShape(Capsule())
            }
            .buttonStyle(.clickable)
            .hoverHighlight(in: Capsule())
            .desktopFocusRing(in: Capsule(), inside: true)
            .accessibilityAddTraits(isOn ? .isSelected : [])
        }

        @ViewBuilder private func offer(_ offer: AppOffer) -> some View {
            switch offer {
            case .account(let account):
                ConnectorRow(connector: account, list: accounts) { connector = account }
            case .catalog(let entry, let title):
                HStack(spacing: 12) {
                    ServiceTile(name: title)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: title).lineLimit(1)
                        if let summary = offer.summary {
                            Text(verbatim: summary)
                                .clientFont(.subheadline)
                                .foregroundStyle(Theme.secondaryInk)
                                .lineLimit(2)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    Spacer(minLength: 8)
                    Button("Add") { adding = .entry(entry) }
                        .buttonStyle(.clickable(.bordered))
                        .controlSize(.small)
                        .disabled(!isOnline)
                        .accessibilityLabel(Text("Add \(title)"))
                }
            }
        }
    }
#endif
