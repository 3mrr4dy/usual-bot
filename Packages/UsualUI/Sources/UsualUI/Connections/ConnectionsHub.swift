import HermesKit
import SwiftUI

#if os(macOS)
    /// Every Bot's connections in one place: the accounts and MCP servers each uses, what it could
    /// add, its skills, its plugins and the tools its open chat has. A page of the Workspace window,
    /// which gives it the gateway's pictures and link; it shows Ask Hermes itself, for adding a skill.
    public struct ConnectionsHub: View {
        let model: AppModel

        public init(model: AppModel) {
            self.model = model
        }

        public var body: some View {
            // Another gateway's Bots start afresh.
            ConnectionsPages(model: model)
                .id(model.activeGateway?.id)
                .asksHermes(model: model)
        }
    }

    /// The parts of one Bot's page.
    enum ConnectionsTab: Hashable, CaseIterable {
        case overview, apps, skills, plugins

        var title: Text {
            switch self {
            case .overview: Text("Overview")
            case .apps: Text("Apps")
            case .skills: Text("Skills")
            case .plugins: Text("Plugins")
            }
        }
    }

    private struct ConnectionsPages: View {
        let model: AppModel
        @State private var store: ConnectionsStore
        @State private var botID: Contact.ID?
        @State private var tab = ConnectionsTab.overview
        /// A connection picked under All Bots, for its Bot's page to open.
        @State private var picked: ConnectedApp.ID?

        init(model: AppModel) {
            self.model = model
            _store = State(initialValue: ConnectionsStore(model: model))
        }

        var body: some View {
            // One removed on another device goes back to All Bots.
            let bot = store.bots.first { $0.id == botID }
            HStack(spacing: 0) {
                sidebar(bot).zoomedFrame(width: 200)
                DesktopRule(vertical: true)
                Group {
                    if let bot {
                        BotConnectionsView(
                            model: model, bot: bot, connections: store.connections(for: bot), tab: $tab,
                            picked: $picked
                        )
                        .id(bot.id)
                    } else {
                        AllConnectionsView(store: store, gateway: gateway) { bot, app in
                            picked = app
                            tab = app == nil ? .overview : .apps
                            botID = bot.id
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .task(id: model.isOnline) { if model.isOnline { await store.refreshAll() } }
        }

        private var gateway: String {
            model.activeGateway.map { $0.name ?? $0.address.displayName } ?? ""
        }

        private func sidebar(_ selected: Contact?) -> some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    SidebarRow(title: Text("All Bots"), isOn: selected == nil, count: 0) {
                        Image(systemName: "square.grid.2x2").foregroundStyle(Theme.secondaryInk)
                    } open: {
                        botID = nil
                    }
                    Text("Bots")
                        .desktopType(.caption)
                        .padding(.horizontal, 12)
                        .padding(.top, 12)
                        .padding(.bottom, 4)
                        .accessibilityAddTraits(.isHeader)
                    ForEach(store.bots) { bot in
                        SidebarRow(
                            title: Text(verbatim: bot.name), isOn: bot.id == selected?.id,
                            count: store.connections(for: bot).attentionCount
                        ) {
                            AgentAvatar(contact: bot, size: 22, showsStatus: false)
                        } open: {
                            picked = nil
                            botID = bot.id
                        }
                    }
                }
                .padding(10)
            }
            .thinScroller()
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Bots"))
        }
    }

    private struct SidebarRow<Icon: View>: View {
        let title: Text
        let isOn: Bool
        /// Connections that need you.
        let count: Int
        @ViewBuilder let icon: () -> Icon
        let open: () -> Void
        @State private var isHovered = false

        var body: some View {
            Button(action: open) {
                HStack(spacing: 10) {
                    icon().zoomedFrame(width: 22, height: 22).accessibilityHidden(true)
                    title.scaledFont(size: 14, weight: .medium).foregroundStyle(Theme.ink).lineLimit(1)
                    Spacer(minLength: 0)
                    if count > 0 {
                        Text(count, format: .number)
                            .scaledFont(size: 11.5, weight: .semibold)
                            .foregroundStyle(DesktopTokens.needsYouInk)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1)
                            .background(DesktopTokens.needsYouFill, in: Capsule())
                            .accessibilityLabel(Text("\(count) need attention"))
                    }
                }
                .padding(.horizontal, 10)
                .frame(minHeight: DesktopControls.row)
                .desktopRow(isOn: isOn, isHovered: isHovered)
            }
            .buttonStyle(.clickable)
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
            .onHover { isHovered = $0 }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(isOn ? .isSelected : [])
        }
    }
#endif
