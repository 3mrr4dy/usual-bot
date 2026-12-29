import HermesKit
import SwiftUI

/// The Hermes plugins one Bot's profile has. Turning one on lets its code run on the gateway, and
/// off takes its tools away, so each change is asked about first.
struct PluginsView: View {
    let list: InstalledPluginList
    let agentName: String
    var top: AnyView? = nil

    @Environment(\.gatewayOnline) private var isOnline
    @State private var query = ""
    @State private var showsAll = false
    @State private var asked: InstalledPlugin?
    @State private var asks = false
    private static let shownAtFirst = 8

    private var found: [InstalledPlugin] {
        let words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return list.plugins }
        return list.plugins.filter {
            $0.name.localizedStandardContains(words) || ($0.summary?.localizedStandardContains(words) ?? false)
        }
    }

    var body: some View {
        ProfileForm(top: top) {
            Section {
                content
            } header: {
                if list.plugins.isEmpty {
                    ProfileSectionHeader("Hermes plugins")
                } else {
                    ProfileSectionHeader(
                        "Hermes plugins · \(list.plugins.count(where: \.isEnabled)) of \(list.plugins.count) on")
                }
            } footer: {
                Text("Installed on the gateway. These switches are for \(agentName).")
            }
        }
        .task(id: isOnline) { if isOnline { await list.refresh() } }
        .confirmationDialog(
            asked?.isEnabled == true ? "Turn Off \(asked?.name ?? "")?" : "Turn On \(asked?.name ?? "")?",
            isPresented: $asks, titleVisibility: .visible, presenting: asked
        ) { plugin in
            Button(plugin.isEnabled ? "Turn Off" : "Turn On", role: plugin.isEnabled ? .destructive : nil) {
                Task { await list.setEnabled(!plugin.isEnabled, for: plugin) }
            }
        } message: { plugin in
            if plugin.isEnabled {
                Text("\(agentName) loses what this plugin adds. You can turn it on again here.")
            } else {
                Text(
                    """
                    Its code runs on your gateway with Hermes’s permissions, for \(agentName). \
                    Turn on only a plugin you trust.
                    """)
            }
        }
    }

    @ViewBuilder private var content: some View {
        switch list.phase {
        case .loading:
            if isOnline {
                ProfileLoading()
            } else {
                Text("Plugins load when the gateway is back online.").foregroundStyle(Theme.secondaryInk)
            }
        case .failed(let message):
            ProfileFailure(message: message) { await list.refresh() }
        case .ready:
            if list.plugins.isEmpty {
                EmptyNote(symbol: "puzzlepiece.extension", title: "No plugins", detail: "No plugins installed.")
            }
            if list.plugins.count > Self.shownAtFirst {
                VaultTextField(title: "Search plugins", text: $query, isLiteral: true).formRowField()
            }
            let found = found
            let shown = showsAll || !query.isEmpty ? found : Array(found.prefix(Self.shownAtFirst))
            ForEach(shown) { row($0) }
            if !list.plugins.isEmpty, found.isEmpty {
                Text("No plugins match “\(query)”.").foregroundStyle(Theme.secondaryInk)
            }
            if shown.count < found.count {
                Button("Show All \(found.count) Plugins") { showsAll = true }.formRowButton()
            }
            if let notice = list.notice { Text(notice).foregroundStyle(Theme.secondaryInk) }
            if let problem = list.problem {
                ProblemNote(problem)
                Button("Try Again") { Task { await list.refresh() } }
                    .formRowButton()
                    .disabled(!isOnline || list.changing != nil)
            }
        }
    }

    private func row(_ plugin: InstalledPlugin) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(plugin.name).foregroundStyle(Theme.ink).lineLimit(1, accessibility: 3)
                if let summary = plugin.summary {
                    Text(summary).clientFont(.subheadline).foregroundStyle(Theme.secondaryInk).lineLimit(2)
                }
                let facts = facts(plugin)
                if !facts.isEmpty {
                    Text(facts).clientFont(.subheadline).foregroundStyle(Theme.secondaryInk)
                }
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: 8)
            if list.changing == plugin.id {
                ProgressView().controlSize(.small).accessibilityLabel(Text("Changing \(plugin.name)"))
            } else if plugin.canSwitch {
                // Moves once Hermes has confirmed the change.
                Toggle(
                    isOn: Binding(
                        get: { plugin.isEnabled },
                        set: { _ in
                            asked = plugin
                            asks = true
                        })
                ) {
                    Text(plugin.name)
                }
                .labelsHidden()
                .disabled(!isOnline || list.changing != nil)
            } else {
                Text(plugin.isEnabled ? "On" : "Off")
                    .clientFont(.subheadline)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
    }

    private func facts(_ plugin: InstalledPlugin) -> String {
        [
            plugin.version.map { String(localized: "Version \($0)") },
            plugin.isBundled ? String(localized: "Comes with Hermes") : nil,
        ]
        .compactMap { $0 }.joined(separator: " · ")
    }
}
