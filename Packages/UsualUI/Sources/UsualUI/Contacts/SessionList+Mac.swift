#if os(macOS)
    import HermesKit
    import SwiftUI

    /// Bots or Sessions, at the top of the Mac's sidebar: two icons, stacked in the rail.
    struct SidebarModeSwitch: View {
        @Binding var showsSessions: Bool
        let compact: Bool
        var toolbar = false

        var body: some View {
            let layout = compact ? AnyLayout(VStackLayout(spacing: 2)) : AnyLayout(HStackLayout(spacing: 2))
            layout {
                side("Bots", tip: "Bots", systemImage: "person.2", sessions: false)
                side("Sessions", tip: "Sessions", systemImage: "text.bubble", sessions: true)
            }
            .padding(2)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Theme.border))
            .frame(maxWidth: .infinity, alignment: compact ? .center : .leading)
            .padding(.horizontal, compact || toolbar ? 0 : 10)
            .padding(.vertical, toolbar ? 0 : 4)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Sidebar"))
        }

        private func side(
            _ title: LocalizedStringKey, tip: String.LocalizationValue, systemImage: String, sessions: Bool
        ) -> some View {
            let isOn = showsSessions == sessions
            return Button {
                showsSessions = sessions
            } label: {
                Label(title, systemImage: systemImage)
                    .labelStyle(.iconOnly)
                    .scaledFont(size: 13, weight: .medium)
                    .foregroundStyle(isOn ? Theme.ink : Theme.secondaryInk)
                    .frame(width: toolbar ? 28 : 34, height: 24)
                    .background(isOn ? Theme.selection : .clear, in: RoundedRectangle(cornerRadius: 8))
                    .contentShape(RoundedRectangle(cornerRadius: 8))
            }
            .buttonStyle(.clickable)
            .tip(tip, hint: false)
            .accessibilityAddTraits(isOn ? .isSelected : [])
        }
    }

    /// The sidebar in Sessions: every Bot's independent sessions, newest first, under New Session.
    struct SessionListView: View {
        let model: AppModel
        let compact: Bool
        @Binding var selection: Contact.ID?

        @State private var scrollPosition = ScrollPosition()
        @Environment(\.gatewayOnline) private var isOnline

        private var list: SessionList { model.sessions }

        var body: some View {
            let rows = model.sessionRows
            ScrollView {
                LazyVStack(spacing: 4) {
                    newSession
                    ForEach(rows) { row($0) }
                    if !compact { notes(isEmpty: rows.isEmpty) }
                }
                .padding(.horizontal, compact ? 6 : 10)
                .padding(.vertical, 6)
            }
            .scrollPosition($scrollPosition)
            .scrollKnob($scrollPosition, hidden: compact)
            .focusable()
            .focusEffectDisabled()
            .onKeyPress(.downArrow) { moveSelection(by: 1, in: rows) }
            .onKeyPress(.upArrow) { moveSelection(by: -1, in: rows) }
            .background(Theme.window)
            .onAppear { list.isShown = true }
            .onDisappear { list.isShown = false }
            // Again once the gateway is back, or its Bots change. Not the view's own task: going to
            // Bots would cancel the read halfway.
            .onChange(of: readable, initial: true) { _, bots in
                if !bots.isEmpty { Task { await list.refresh() } }
            }
        }

        /// The Bots whose sessions can be read now.
        private var readable: Set<Contact.ID> {
            isOnline ? Set(model.contacts.filter { $0.kind == .agent }.map(\.id)) : []
        }

        private var newSession: some View {
            item(SessionRef.newID) {
                if compact {
                    Image(systemName: "square.and.pencil")
                        .scaledFont(size: 17)
                        .zoomedFrame(width: 44, height: 36)
                } else {
                    Label("New Session", systemImage: "square.and.pencil")
                        .scaledFont(size: 14, weight: .medium)
                        .padding(.vertical, 6)
                }
            }
            .accessibilityLabel(Text("New Session"))
        }

        private func row(_ row: SessionRow) -> some View {
            let contact = model.sessionContact(for: row.id)
            let activity: Contact.Activity =
                contact?.activity == .needsYou ? .needsYou : row.isRunning ? .working : contact?.activity ?? .idle
            let unread = contact?.unreadCount ?? 0
            return item(row.id) {
                if compact, let contact {
                    AgentAvatar(contact: contact.showing(activity), size: 36)
                } else {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: row.name)
                            .scaledFont(size: 14, weight: .medium)
                            .foregroundStyle(Theme.ink)
                            .lineLimit(1)
                        HStack(spacing: 6) {
                            if activity != .idle {
                                Circle()
                                    .fill(activity == .needsYou ? Theme.needsYouInk : Theme.online)
                                    .zoomedFrame(width: 7, height: 7)
                            }
                            Text(verbatim: line(row, bot: contact?.name))
                                .scaledFont(size: 13)
                                .foregroundStyle(Theme.secondaryInk)
                                .lineLimit(1)
                            Spacer(minLength: 0)
                            ContactIndicator(needsYou: false, unreadCount: unread)
                        }
                    }
                    .padding(.vertical, 5)
                }
            }
            .tip(compact ? line(named: row.name, bot: contact?.name) : String(), hint: false)
            .accessibilityLabel(Text(verbatim: "\(row.name), \(line(row, bot: contact?.name))"))
            .accessibilityValue(spoken(activity, unread: unread))
        }

        /// Whose session it is, then its newest message.
        private func line(_ row: SessionRow, bot: String?) -> String {
            [bot, row.preview].compactMap(\.self).joined(separator: " · ")
        }

        private func line(named name: String, bot: String?) -> String {
            [bot, name].compactMap(\.self).joined(separator: ": ")
        }

        private func spoken(_ activity: Contact.Activity, unread: Int) -> Text {
            switch activity {
            case .needsYou: Text("Needs you")
            case .working: Text("Working…")
            case .idle: unread > 0 ? Text("\(unread) unread") : Text(verbatim: "")
            }
        }

        private func item(_ id: Contact.ID, @ViewBuilder label: () -> some View) -> some View {
            let isSelected = selection == id
            return Button {
                selection = id
            } label: {
                label()
                    .frame(maxWidth: .infinity, alignment: compact ? .center : .leading)
                    .padding(.horizontal, compact ? 6 : 10)
                    .padding(.vertical, 4)
                    .background(isSelected ? Theme.selection : .clear, in: RoundedRectangle(cornerRadius: 12))
                    .hoverHighlight(in: RoundedRectangle(cornerRadius: 12))
                    .contentShape(RoundedRectangle(cornerRadius: 12))
            }
            .buttonStyle(OpensOnPress { selection = id })
            .accessibilityAddTraits(isSelected ? .isSelected : [])
        }

        /// Under the list: more to load, what couldn't be read, or why it's empty.
        @ViewBuilder private func notes(isEmpty: Bool) -> some View {
            if let problem = list.problem {
                VStack(alignment: .leading, spacing: 8) {
                    note(Text(verbatim: problem))
                    Button("Try Again") { Task { await list.refresh() } }
                        .buttonStyle(.clickable(.bordered))
                        .padding(.horizontal, 10)
                }
            } else if list.isLoading, isEmpty {
                ProgressView().controlSize(.small).padding(.vertical, 12)
            } else if isEmpty {
                note(
                    list.hasLoaded
                        ? Text("No sessions yet. Your first message in New Session starts one.")
                        : Text("Sessions show here once you're connected."))
            }
            if list.hasMore {
                Button("Show Earlier Sessions") { Task { await list.showMore() } }
                    .buttonStyle(.clickable(.bordered))
                    .disabled(list.isLoading)
                    .padding(.vertical, 6)
            }
        }

        private func note(_ text: Text) -> some View {
            text
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
        }

        private func moveSelection(by offset: Int, in rows: [SessionRow]) -> KeyPress.Result {
            let ids = [SessionRef.newID] + rows.map(\.id)
            let current = ids.firstIndex { $0 == selection } ?? 0
            selection = ids[min(max(current + offset, 0), ids.count - 1)]
            return .handled
        }
    }

    /// Which Bot a new session is with, at the right of New Session's header.
    struct SessionBotMenu: View {
        let model: AppModel

        var body: some View {
            let bots = model.contacts.filter { $0.kind == .agent }.sorted(by: Contact.rosterOrder)
            let chosen = model.newSessionProfile
            if bots.count > 1 {
                Menu {
                    ForEach(bots) { bot in
                        Toggle(
                            bot.name,
                            isOn: Binding(
                                get: { (bot.details?.profile ?? bot.id) == chosen },
                                set: { if $0 { model.chooseSessionBot(bot) } }))
                    }
                } label: {
                    Text("Bot: \(bots.first { ($0.details?.profile ?? $0.id) == chosen }?.name ?? chosen)")
                        .scaledFont(size: 13)
                }
                .fixedSize()
                .clickable()
                .tip("Which Bot this session is with")
                .zoomedFrame(height: ThreadPane.headerHeight)
                .padding(.trailing, ThreadPane.contentMargin)
            }
        }
    }

    extension Contact {
        fileprivate func showing(_ activity: Activity) -> Contact {
            var contact = self
            contact.activity = activity
            return contact
        }
    }
#endif
