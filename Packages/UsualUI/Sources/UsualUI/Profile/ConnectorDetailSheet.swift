import HermesKit
import SwiftUI

/// One app's accounts, each renamed or disconnected on its own, and the tools its provider offers.
struct ConnectorDetailSheet: View {
    let list: ConnectorList
    let agentName: String
    private let opened: ConnectorList.Connector

    @Environment(\.dismiss) private var dismiss
    @Environment(\.gatewayOnline) private var isOnline
    @State private var renaming: ConnectorAccount.ID?
    @State private var name = ""
    @State private var removing: ConnectorAccount?
    @State private var asksToRemove = false

    init(list: ConnectorList, connector: ConnectorList.Connector, agentName: String) {
        self.list = list
        self.opened = connector
        self.agentName = agentName
    }

    /// The app as the list has it now.
    private var connector: ConnectorList.Connector {
        list.connectors.first { $0.id == opened.id } ?? opened
    }

    private var isChanging: Bool { list.changing.contains(connector.id) }

    var body: some View {
        SheetForm(
            title: Text(connector.name), action: SheetAction(title: "Done", isDefault: renaming == nil) { dismiss() }
        ) {
            Form {
                Section { header }
                if connector.isYours { accounts }
                if list.messageID == connector.id {
                    if let problem = list.problem { Section { ProblemNote(problem) } }
                    if let notice = list.notice {
                        Section { Text(notice).foregroundStyle(Theme.secondaryInk) }
                    }
                }
                ConnectorToolsSection(list: list, connector: connector, isOnline: isOnline)
            }
        }
        #if os(macOS)
            .sheetFrame(width: 480, height: 560)
        #endif
        // Signing in clears the catalog, so it's read again.
        .task(id: Load(isOnline: isOnline, isMissing: list.catalogs[connector.id] == nil)) {
            guard isOnline, list.catalogs[connector.id] == nil else { return }
            // Its own task: starting it changes what this one waits on, which would cancel it.
            let connector = connector
            await Task { await list.loadTools(of: connector) }.value
        }
        .confirmationDialog(
            "Disconnect \(removing.map { title($0) } ?? "")?", isPresented: $asksToRemove, titleVisibility: .visible,
            presenting: removing
        ) { account in
            Button("Disconnect", role: .destructive) { Task { await list.remove(account, of: connector) } }
        } message: { _ in
            if connector.accounts.count > 1 {
                Text(
                    """
                    This account is removed from your Nous Portal, so every Bot that uses it loses it. \
                    Your other \(connector.name) accounts stay.
                    """)
            } else {
                Text("This account is removed from your Nous Portal, so every Bot that uses it loses it.")
            }
        }
    }

    private struct Load: Equatable {
        let isOnline: Bool
        let isMissing: Bool
    }

    private var header: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                if let summary = connector.summary {
                    Text(summary).foregroundStyle(Theme.ink)
                }
                let status = ConnectorStatus(connector: connector, list: list)
                if let words = status.words, words != connector.summary {
                    Text(words)
                        .clientFont(.subheadline)
                        .foregroundStyle(status.isProblem ? Theme.danger : Theme.secondaryInk)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 8)
            ConnectorAction(connector: connector, list: list)
        }
    }

    // MARK: - Accounts

    private var accounts: some View {
        Section {
            if connector.accounts.isEmpty {
                Text("Hermes didn’t list its accounts, so they can’t be changed one by one here.")
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
                Button("Check Again") { Task { await list.refresh() } }
                    .formRowButton()
                    .disabled(!isOnline)
            }
            ForEach(connector.accounts) { account in
                if renaming == account.id { renameRow(account) } else { row(account) }
            }
        } header: {
            Text("Accounts")
        } footer: {
            Text("Accounts belong to your Nous Portal. Disconnecting one takes it from every Bot that uses it.")
        }
    }

    private func row(_ account: ConnectorAccount) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title(account)).foregroundStyle(Theme.ink).lineLimit(1, accessibility: 3)
                if account.alias != nil, let label = account.label, label != account.alias {
                    Text(label).clientFont(.subheadline).foregroundStyle(Theme.secondaryInk)
                }
                if !account.isActive {
                    Text("Needs signing in again").clientFont(.subheadline).foregroundStyle(Theme.danger)
                }
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: 8)
            Group {
                Button("Rename") {
                    name = account.title ?? ""
                    renaming = account.id
                }
                .accessibilityLabel(Text("Rename \(title(account))"))
                Button("Disconnect") {
                    removing = account
                    asksToRemove = true
                }
                .accessibilityLabel(Text("Disconnect \(title(account))"))
            }
            .buttonStyle(.clickable(.bordered))
            .controlSize(.small)
            .disabled(isChanging || !isOnline)
        }
    }

    private func renameRow(_ account: ConnectorAccount) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            VaultTextField(title: "Account name", text: $name).formRowField().onSubmit { rename(account) }
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                if isChanging { ProgressView().controlSize(.small).accessibilityLabel(Text("Renaming")) }
                Button("Cancel") { renaming = nil }.buttonStyle(.clickable(.bordered))
                Button("Save") { rename(account) }
                    .buttonStyle(.inkProminent)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !isOnline)
            }
            .controlSize(.small)
            .disabled(isChanging)
        }
    }

    /// What you typed stays until Hermes confirms it.
    private func rename(_ account: ConnectorAccount) {
        let wanted = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !wanted.isEmpty, !isChanging, isOnline else { return }
        Task {
            if await list.rename(account, of: connector, to: wanted), renaming == account.id { renaming = nil }
        }
    }

    /// The Portal's ID means nothing to you, so one without a name goes by its place in the list.
    private func title(_ account: ConnectorAccount) -> String {
        if let title = account.title { return title }
        let place = (connector.accounts.firstIndex { $0.id == account.id } ?? 0) + 1
        return String(localized: "Account \(place)")
    }
}

/// What the provider offers, by what it does to your things.
private struct ConnectorToolsSection: View {
    let list: ConnectorList
    let connector: ConnectorList.Connector
    let isOnline: Bool

    @State private var query = ""
    @State private var showsAll = false
    private static let shownAtFirst = 6

    var body: some View {
        Section {
            switch list.catalogs[connector.id] {
            case .loading: RowsLoading()
            case .failed(let message):
                ReloadNote(title: "Couldn’t load its tools", message: message) {
                    await list.loadTools(of: connector, fresh: true)
                }
            case .ready(let tools, let isStale): rows(tools, isStale: isStale)
            case nil:
                Text(isOnline ? "Loading its tools…" : "Its tools load when the gateway is back online.")
                    .foregroundStyle(Theme.secondaryInk)
            }
        } header: {
            Text("Tools")
        } footer: {
            Text("What the provider offers. Each account decides which of them it allows.")
        }
    }

    @ViewBuilder private func rows(_ tools: [ConnectorTool], isStale: Bool) -> some View {
        if isStale {
            HStack {
                Text("This list was saved earlier and may be out of date.").foregroundStyle(Theme.secondaryInk)
                Spacer(minLength: 8)
                Button("Refresh") { Task { await list.loadTools(of: connector, fresh: true) } }
                    .buttonStyle(.clickable(.bordered)).controlSize(.small).disabled(!isOnline)
            }
        }
        if tools.isEmpty { Text("The provider lists no tools.").foregroundStyle(Theme.secondaryInk) }
        if tools.count > Self.shownAtFirst {
            VaultTextField(title: "Search tools", text: $query, isLiteral: true).formRowField()
        }
        let words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let found = tools.filter {
            words.isEmpty || $0.name.localizedStandardContains(words) || $0.id.localizedStandardContains(words)
                || ($0.summary?.localizedStandardContains(words) ?? false)
        }
        let ordered = ConnectorTool.Effect.allCases.flatMap { effect in found.filter { $0.effect == effect } }
        let shown = showsAll || !words.isEmpty ? ordered : Array(ordered.prefix(Self.shownAtFirst))
        ForEach(ConnectorTool.Effect.allCases, id: \.self) { effect in
            let group = shown.filter { $0.effect == effect }
            if !group.isEmpty {
                Text(Self.title(effect))
                    .clientFont(.subheadline)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityAddTraits(.isHeader)
                ForEach(group) { ToolLabel(tool: $0) }
            }
        }
        if !tools.isEmpty, found.isEmpty {
            Text("No tools match “\(words)”.").foregroundStyle(Theme.secondaryInk)
        }
        if shown.count < found.count {
            Button("Show All \(found.count) Tools") { showsAll = true }.formRowButton()
        }
    }

    private static func title(_ effect: ConnectorTool.Effect) -> LocalizedStringKey {
        switch effect {
        case .read: "Reads only"
        case .write: "Can change things"
        case .destructive: "Can delete or overwrite"
        case .unclassified: "Not said what it does"
        }
    }

    private struct ToolLabel: View {
        let tool: ConnectorTool

        var body: some View {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(tool.name).foregroundStyle(Theme.ink)
                    if tool.isDeprecated {
                        Text("Being retired").clientFont(.subheadline).foregroundStyle(Theme.secondaryInk)
                    }
                }
                if let summary = tool.summary {
                    Text(summary).clientFont(.subheadline).foregroundStyle(Theme.secondaryInk).lineLimit(3)
                }
            }
            .accessibilityElement(children: .combine)
        }
    }
}
