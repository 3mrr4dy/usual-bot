import HermesKit
import SwiftUI

#if os(macOS)
    /// One Bot's connections: an overview, its apps, its skills and its plugins.
    struct BotConnectionsView: View {
        let model: AppModel
        let bot: Contact
        let connections: BotConnections
        @Binding var tab: ConnectionsTab
        @Binding var picked: ConnectedApp.ID?

        @State private var isFindingSkills = false
        /// Asked for once the skills sheet has gone, so Ask Hermes's sheet has the window to itself.
        @State private var skillToAdd: HubSkill?

        var body: some View {
            VStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 10) {
                        AgentAvatar(contact: bot, size: 34, showsStatus: false)
                        Text(verbatim: bot.name).desktopType(.title).lineLimit(1).accessibilityAddTraits(.isHeader)
                        Spacer(minLength: 8)
                    }
                    DesktopTabs(title: "Connections", values: ConnectionsTab.allCases, selection: $tab) { $0.title }
                    ConnectionsOffline()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 20)
                .padding(.top, 18)
                .padding(.bottom, 4)
                switch tab {
                case .overview:
                    BotOverviewPage(bot: bot, connections: connections) { tab = $0 }
                case .apps:
                    BotAppsPage(bot: bot, connections: connections, picked: $picked)
                case .skills:
                    SkillsView(list: connections.skills, agentName: bot.name) { isFindingSkills = true }
                case .plugins:
                    PluginsView(list: connections.plugins, agentName: bot.name)
                }
            }
            .task(id: model.isOnline) {
                guard model.isOnline else { return }
                async let apps: Void = connections.refreshApps()
                async let skills: Void = connections.skills.refresh()
                async let plugins: Void = connections.plugins.refresh()
                async let tools: Void = connections.tools.refresh()
                _ = await (apps, skills, plugins, tools)
            }
            .sheet(
                isPresented: $isFindingSkills,
                onDismiss: {
                    guard let skill = skillToAdd else { return }
                    skillToAdd = nil
                    model.askToAdd(skill, to: bot)
                }
            ) {
                SkillHubSheet(
                    hub: connections.hub, agentName: bot.name, installed: Set(connections.skills.skills.map(\.name))
                ) { skillToAdd = $0 }
            }
        }
    }

    /// Counts that open their page, and the tools Hermes reports for the open chat.
    private struct BotOverviewPage: View {
        let bot: Contact
        let connections: BotConnections
        let open: (ConnectionsTab) -> Void

        @Environment(\.gatewayOnline) private var isOnline

        var body: some View {
            Form {
                Section {
                    link("Apps", symbol: "square.grid.2x2", detail: apps, isProblem: hasAppProblem, tab: .apps)
                    link("Connected accounts", symbol: "person.crop.circle", detail: accounts, tab: .apps)
                    link("Skills", symbol: "wand.and.stars", detail: skills, tab: .skills)
                    link("Plugins", symbol: "puzzlepiece.extension", detail: plugins, tab: .plugins)
                }
                Section {
                    tools
                } header: {
                    Text("Tools in the open chat")
                } footer: {
                    Text("What Hermes reports for the chat now. It can look up others when it needs them.")
                }
            }
            .clientForm()
        }

        private func link(
            _ title: String.LocalizationValue, symbol: String, detail: String, isProblem: Bool = false,
            tab: ConnectionsTab
        ) -> some View {
            ConnectionsLink(title: String(localized: title), detail: detail, isProblem: isProblem) {
                Image(systemName: symbol).foregroundStyle(Theme.secondaryInk).zoomedFrame(width: 28, height: 28)
            } open: {
                open(tab)
            }
        }

        private var waiting: String {
            isOnline ? String(localized: "Checking…") : String(localized: "Not checked yet")
        }

        private var hasAppProblem: Bool {
            if case .failed = connections.apps.phase { return true }
            return connections.attentionCount > 0
        }

        private var apps: String {
            switch connections.apps.phase {
            case .loading: return waiting
            case .failed(let message): return message
            case .ready: break
            }
            let on = String(localized: "\(connections.serversOn) of \(connections.apps.servers.count) on")
            let attention = connections.attentionCount
            guard attention > 0 else { return on }
            return "\(on) · \(String(localized: "\(attention) need attention"))"
        }

        private var accounts: String {
            switch connections.connectors.phase {
            case .loading: return waiting
            case .unavailable: return String(localized: "Not offered by this gateway")
            case .failed(let message): return message
            case .ready:
                let names = connections.connectors.connectors.filter(\.isYours).map(\.name)
                return names.isEmpty ? String(localized: "None connected") : names.formatted(.list(type: .and))
            }
        }

        private var skills: String {
            switch connections.skills.phase {
            case .loading: return waiting
            case .failed(let message): return message
            case .ready:
                let all = connections.skills.skills
                return String(localized: "\(all.count(where: \.enabled)) of \(all.count) on")
            }
        }

        private var plugins: String {
            switch connections.plugins.phase {
            case .loading: return waiting
            case .failed(let message): return message
            case .ready:
                let all = connections.plugins.plugins
                return String(localized: "\(all.count(where: \.isEnabled)) of \(all.count) on")
            }
        }

        // MARK: - Tools

        @ViewBuilder private var tools: some View {
            switch connections.tools.phase {
            case .noChat:
                Text("Open a chat with \(bot.name) in the main window to see its tools.").desktopType(.detail)
                checkAgain
            case .loading:
                RowsLoading()
            case .failed:
                ReloadNote(
                    title: "Couldn’t read its tools", message: String(localized: "Tool details are unavailable.")
                ) {
                    await connections.tools.refresh()
                }
            case .ready(let summary):
                LabeledContent("Tools loaded") { Text(summary.count, format: .number) }
                if !summary.toolsets.isEmpty { names("Tool groups", summary.toolsets) }
                if !summary.loaded.isEmpty { names("Loaded now", summary.loaded) }
                if !summary.unavailable.isEmpty { names("Not available", summary.unavailable) }
                if let model = summary.model { LabeledContent("Model") { Text(verbatim: model) } }
                if let approval = summary.approval {
                    LabeledContent("Approvals") { Text(verbatim: approval) }
                }
                checkAgain
            }
        }

        private var checkAgain: some View {
            Button("Check Again") { Task { await connections.tools.refresh() } }
                .formRowButton()
                .disabled(!isOnline)
        }

        private func names(_ title: LocalizedStringKey, _ names: [String]) -> some View {
            DisclosureGroup {
                Text(verbatim: names.joined(separator: ", "))
                    .desktopType(.detail)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 4)
            } label: {
                HStack {
                    Text(title)
                    Spacer(minLength: 8)
                    Text(names.count, format: .number).foregroundStyle(Theme.secondaryInk)
                }
            }
        }
    }
#endif
