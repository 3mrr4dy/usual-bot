import HermesKit
import SwiftUI

/// Adds an app: one from Hermes's catalog with the keys it asks for, or one you describe. Hermes
/// 1.0 has no catalog, so there it's Custom alone. Keys and tokens live only in this sheet and go
/// to the gateway when you add; closing clears them.
struct AppAddSheet: View {
    private enum Source: Hashable { case catalog, custom }

    /// Where it opens, when the page behind it knows what you're adding.
    enum Start: Identifiable {
        case entry(MCPCatalogEntry)
        case custom

        var id: String {
            switch self {
            case .entry(let entry): "entry:\(entry.id)"
            case .custom: "custom"
            }
        }
    }

    let list: MCPServerList
    /// Connected accounts' names by slug, which name catalog entries better than their IDs.
    let connectorNames: [String: String]
    /// Called with a new app's name when it wants signing in next.
    let wantsSignIn: (MCPServer.ID) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var source: Source
    @State private var search = ""
    @State private var entry: MCPCatalogEntry?
    @State private var values: [String: String] = [:]
    @State private var draft = MCPServerDraft()
    @State private var isAdding = false
    @State private var allowsUnencrypted = false

    init(
        list: MCPServerList, connectorNames: [String: String] = [:], start: Start? = nil,
        wantsSignIn: @escaping (MCPServer.ID) -> Void
    ) {
        self.list = list
        self.connectorNames = connectorNames
        self.wantsSignIn = wantsSignIn
        switch start {
        case .entry(let picked):
            _source = State(initialValue: .catalog)
            _entry = State(initialValue: picked)
        case .custom:
            _source = State(initialValue: .custom)
            _entry = State(initialValue: nil)
        case nil:
            _source = State(initialValue: .catalog)
            _entry = State(initialValue: nil)
        }
    }

    var body: some View {
        SheetForm(
            title: Text("New App"),
            back: shown == .catalog && entry != nil
                ? SheetBack(label: Text("Back to the catalog")) { pick(nil) } : nil,
            cancel: close,
            action: shown == .custom || entry != nil
                ? SheetAction(title: "Add", isEnabled: canAdd, perform: add) : nil,
            busy: isAdding ? "Adding…" : nil
        ) {
            Form {
                // Shown once Hermes says it has a catalog, so 1.0 never flashes a tab it lacks.
                if list.catalogPhase != .loading && !list.catalogRemoved {
                    Section {
                        SegmentedPicker("Add from", selection: $source, options: [.catalog, .custom]) {
                            $0 == .catalog ? Text("Catalog") : Text("Custom")
                        }
                    }
                }
                switch shown {
                case .catalog:
                    if let entry { entryForm(entry) } else { catalog }
                case .custom: custom
                }
                if list.isUnencrypted && sendsSecret {
                    Section { UnencryptedConsent(isAllowed: $allowsUnencrypted) }
                }
                if let problem = list.problem {
                    Section {
                        ProblemNote(problem)
                    }
                }
            }
        }
        #if os(macOS)
            .sheetFrame(width: 440, height: 540)
        #endif
        .task {
            list.clearMessages()
            await list.loadCatalog()
        }
    }

    /// The tab showing: Custom once Hermes says it has no catalog.
    private var shown: Source { list.catalogRemoved ? .custom : source }

    // MARK: - Catalog

    @ViewBuilder private var catalog: some View {
        Section {
            VaultTextField(title: "Search the catalog", text: $search, isLiteral: true)
        }
        Section {
            switch list.catalogPhase {
            case .loading:
                RowsLoading()
            case .failed(let message):
                #if os(macOS)
                    ReloadNote(title: "Couldn't load the catalog", message: message) { await list.loadCatalog() }
                #else
                    Text("Couldn't load the catalog: \(message)")
                        .foregroundStyle(Theme.danger)
                #endif
            case .ready:
                let shown = list.catalog.filter(matches)
                if shown.isEmpty {
                    Text("Nothing matches. Try Custom.")
                        .foregroundStyle(Theme.secondaryInk)
                }
                ForEach(shown) { entry in
                    CatalogRow(entry: entry, title: entry.title(connectorNames: connectorNames)) { pick(entry) }
                }
            }
        }
    }

    private func matches(_ entry: MCPCatalogEntry) -> Bool {
        let query = search.trimmingCharacters(in: .whitespaces)
        return query.isEmpty || entry.name.localizedCaseInsensitiveContains(query)
            || entry.title(connectorNames: connectorNames).localizedCaseInsensitiveContains(query)
            || entry.description.localizedCaseInsensitiveContains(query)
    }

    @ViewBuilder private func entryForm(_ entry: MCPCatalogEntry) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 4) {
                Text(entry.title(connectorNames: connectorNames))
                    .scaledFont(size: 15, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                Text(entry.description)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let place = entry.url ?? entry.command {
                Text(entry.url != nil ? "Connects to \(place)" : "Runs \(place) on the gateway")
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .textSelection(.enabled)
            }
        } footer: {
            VStack(alignment: .leading, spacing: 6) {
                if entry.usesSignIn { Text("Sign in in your browser after adding it.") }
                if entry.needsInstall { Text("Adding it can take a few minutes.") }
                if entry.installed { Text("Already added. Adding it again replaces its settings.") }
            }
        }
        if !entry.requiredEnv.isEmpty {
            Section {
                ForEach(entry.requiredEnv) { key in
                    VStack(alignment: .leading, spacing: 4) {
                        VaultSecureField(
                            title: LocalizedStringKey(
                                key.required ? key.prompt ?? key.name : "\(key.prompt ?? key.name) (optional)"),
                            text: Binding(get: { values[key.name] ?? "" }, set: { values[key.name] = $0 })
                        )
                        .formRowField()
                        Text(key.name)
                            .scaledFont(size: 11.5, design: .monospaced)
                            .foregroundStyle(Theme.secondaryInk)
                            .accessibilityHidden(true)
                    }
                }
            } header: {
                Text("Keys")
            } footer: {
                Text("Saved on the gateway, not this device.")
            }
        }
    }

    // MARK: - Custom

    @ViewBuilder private var custom: some View {
        Section {
            VaultTextField(title: "Name, like docs", text: $draft.name, isLiteral: true).formRowField()
            FormRowLabel("Kind") {
                SegmentedPicker("Kind", selection: $draft.kind, options: [.web, .program]) {
                    $0 == .web ? Text("Web address") : Text("Program")
                }
            }
            switch draft.kind {
            case .web:
                VaultTextField(title: "Address, like https://example.com/mcp", text: $draft.url, isLiteral: true)
                    .formRowField()
            case .program:
                VaultTextField(title: "Command, like npx", text: $draft.command, isLiteral: true)
                    .formRowField()
                VaultTextField(title: "Arguments, separated by spaces", text: $draft.arguments, isLiteral: true)
                    .formRowField()
            }
        } footer: {
            if draft.kind == .program {
                Text("It runs on the gateway with Hermes's permissions. Add only one you trust.")
            }
        }
        if draft.kind == .web {
            Section {
                FormRowLabel("Sign-in") {
                    SegmentedPicker("Sign-in", selection: $draft.auth, options: [.none, .token, .signIn]) { auth in
                        switch auth {
                        case .none: Text("None")
                        case .token: Text("Token")
                        case .signIn: Text("Provider page")
                        }
                    }
                }
                if draft.auth == .token {
                    VaultSecureField(title: "Token", text: $draft.token).formRowField()
                }
            } footer: {
                switch draft.auth {
                case .token: Text("Saved on the gateway, not this device.")
                case .signIn: Text("Sign in in your browser after adding it.")
                case .none: EmptyView()
                }
            }
        }
    }

    // MARK: - Adding

    /// A token or key would go out with this add.
    private var sendsSecret: Bool {
        switch shown {
        case .custom: draft.hasSecret
        case .catalog: entry != nil && values.values.contains { !$0.isEmpty }
        }
    }

    private var canAdd: Bool {
        guard !isAdding, !list.isUnencrypted || !sendsSecret || allowsUnencrypted else { return false }
        switch shown {
        case .custom:
            return draft.isComplete
        case .catalog:
            guard let entry else { return false }
            return entry.requiredEnv.allSatisfy { !$0.required || !(values[$0.name] ?? "").isEmpty }
        }
    }

    private func pick(_ picked: MCPCatalogEntry?) {
        entry = picked
        values = [:]
        allowsUnencrypted = false
    }

    private func add() {
        guard canAdd else { return }
        isAdding = true
        Task {
            let added: Bool
            var signInNext: MCPServer.ID?
            switch shown {
            case .custom:
                added = await list.add(draft, allowingUnencrypted: allowsUnencrypted)
                if draft.kind == .web, draft.auth == .signIn {
                    signInNext = draft.name.trimmingCharacters(in: .whitespaces)
                }
            case .catalog:
                guard let entry else {
                    isAdding = false
                    return
                }
                added = await list.install(entry, values: values, allowingUnencrypted: allowsUnencrypted)
                if entry.usesSignIn { signInNext = entry.name }
            }
            isAdding = false
            // A failure keeps the form to fix and try again, unless you cancel.
            if added {
                if let signInNext { wantsSignIn(signInNext) }
                close()
            }
        }
    }

    private func close() {
        values = [:]
        draft = MCPServerDraft()
        allowsUnencrypted = false
        dismiss()
    }
}

private struct CatalogRow: View {
    let entry: MCPCatalogEntry
    let title: String
    let pick: () -> Void

    var body: some View {
        Button(action: pick) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .scaledFont(size: 14)
                        .foregroundStyle(Theme.ink)
                    Text(entry.description)
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(2)
                    if let needs {
                        Text(needs)
                            .scaledFont(size: 12)
                            .foregroundStyle(Theme.secondaryInk)
                    }
                }
                Spacer(minLength: 8)
                if entry.installed {
                    Text("Added")
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                }
                Image(systemName: "chevron.right")
                    .scaledFont(size: 11, weight: .semibold)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        // A row that opens the entry, as a list's navigation row: no button chrome.
        .buttonStyle(.clickable)
        .accessibilityElement(children: .combine)
    }

    /// What it asks of you before it works.
    private var needs: String? {
        if !entry.requiredEnv.isEmpty { return String(localized: "Needs a key") }
        if entry.usesSignIn { return String(localized: "Needs sign-in") }
        return nil
    }
}
