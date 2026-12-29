#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    // MARK: - Which are open

    /// The sessions open as tabs in the main window, by ID, as on the web (`sessionTabs.ts`). A tab is
    /// only a way back to a session: closing one touches no session, draft or reply. This device
    /// remembers their IDs for each gateway (`SessionMarks.openTabs`) until you sign out of it.
    @MainActor @Observable final class SessionTabs {
        /// In order. One shows only while the gateway lists its session.
        private(set) var ids: [Contact.ID] = []
        /// New Session is a tab beside the others, rather than in place of the one you were in.
        private(set) var isBlank = false
        /// The tabs you were in, the latest last.
        @ObservationIgnored private var visited: [Contact.ID] = []
        static let most = 20

        /// The tabs to show, of the sessions listed now.
        func open(listed: Set<Contact.ID>) -> [Contact.ID] { ids.filter(listed.contains) }

        /// The tabs open last time, before any you opened since.
        func restore(_ saved: [Contact.ID]) {
            var known = Set(ids)
            let old = saved.filter { SessionRef(id: $0) != nil && known.insert($0).inserted }
            ids = Array(old.suffix(max(0, Self.most - ids.count))) + ids
        }

        /// A tab of its own for `id`, after the one you're in.
        func add(_ id: Contact.ID) {
            guard SessionRef(id: id) != nil, !ids.contains(id) else { return }
            let at = visited.last.flatMap { ids.firstIndex(of: $0) }.map { $0 + 1 } ?? ids.count
            ids.insert(id, at: at)
            // Past the most, the tab you haven't been in for longest goes.
            if ids.count > Self.most {
                let oldest = ids.first { $0 != id && !visited.contains($0) } ?? visited.first { $0 != id }
                if let oldest { forget(oldest) }
            }
        }

        /// The next New Session gets a tab. Asked again there, nothing changes: there's only ever one.
        func addBlank() { isBlank = true }

        /// `id` is the session on screen: its own tab if it has one, else in place of the one you were
        /// in, or beside it from a blank tab. `listed`: the sessions the gateway lists now.
        func show(_ id: Contact.ID, listed: Set<Contact.ID>) {
            guard id != SessionRef.newID else {
                // Among tabs, New Session is one of them, or none would be the one you're in.
                if open(listed: listed).count > 1 { isBlank = true }
                return
            }
            guard SessionRef(id: id) != nil else { return }
            if !ids.contains(id) {
                if !isBlank, let from = visited.last, let index = ids.firstIndex(of: from) {
                    ids[index] = id
                    visited.removeAll { $0 == from }
                } else {
                    add(id)
                }
            }
            isBlank = false
            visited.removeAll { $0 == id }
            visited.append(id)
        }

        /// Closes `id`, New Session's too, and says where that goes from it: the tab you were in
        /// before, else the one beside it.
        func close(_ id: Contact.ID, listed: Set<Contact.ID>) -> Contact.ID {
            let open = open(listed: listed)
            let next = before(id, in: open)
            if id == SessionRef.newID { isBlank = false } else { forget(id) }
            return next ?? SessionRef.newID
        }

        private func before(_ id: Contact.ID, in open: [Contact.ID]) -> Contact.ID? {
            if let back = visited.last(where: { $0 != id && open.contains($0) }) { return back }
            guard let at = open.firstIndex(of: id) else { return open.first }
            return open.indices.contains(at + 1) ? open[at + 1] : at > 0 ? open[at - 1] : nil
        }

        private func forget(_ id: Contact.ID) {
            ids.removeAll { $0 == id }
            visited.removeAll { $0 == id }
        }
    }

    /// The strip's sizes at a width. No tab gets narrower than `narrowest`; past that the strip
    /// scrolls, and a menu lists them all.
    struct SessionTabFit: Equatable {
        static let narrowest: CGFloat = 116
        static let widest: CGFloat = 220
        static let gap: CGFloat = 4
        /// The margins, and New tab with All tabs beside it.
        static let room: CGFloat = 84

        let tab: CGFloat
        let isCrowded: Bool

        /// `scale`: the window's zoom.
        init(strip: CGFloat, count: Int, scale: CGFloat = 1) {
            let count = CGFloat(max(count, 1))
            let space = strip - Self.room * scale - Self.gap * (count - 1)
            tab = min(max(space / count, Self.narrowest * scale), Self.widest * scale)
            isCrowded = strip > 0 && space / count < Self.narrowest * scale
        }
    }

    // MARK: - Over the conversation

    /// The conversation with its tabs over it, once there's more than one. A view of its own, so a
    /// session that starts working updates the strip and not the whole window. The conversation is
    /// in the same place either way, and keeps its state as the strip comes and goes.
    struct SessionTabbedPane<Detail: View>: View {
        let model: AppModel?
        let tabs: SessionTabs
        /// The sidebar is on Sessions: a Bot's chat has no tabs.
        let isShown: Bool
        let select: (Contact.ID) -> Void
        let detail: Detail
        @State private var host = SessionActions.Host()

        var body: some View {
            let items = self.items
            VStack(spacing: 0) {
                if let model, !items.isEmpty {
                    SessionTabStrip(
                        items: items, current: model.sessions.selectedID, select: select,
                        close: { close($0, in: model) },
                        new: {
                            tabs.addBlank()
                            select(SessionRef.newID)
                        })
                }
                detail.environment(\.sessionActions, model.map { SessionActions(model: $0, host: host) })
            }
            .sessionSheets($host.sheet, model: model) { id in
                tabs.add(id)
                select(id)
            }
            // Before the first save, which would forget them.
            .onChange(of: model?.activeGateway?.id, initial: true) {
                if let model { tabs.restore(model.sessionMarks.openTabs) }
            }
            .onChange(of: tabs.ids) { _, ids in model?.sessionMarks.openTabs = ids }
            // The remembered tabs show once their sessions are listed: the one open is among them.
            .onChange(of: model?.sessions.hasLoaded) { _, loaded in
                if loaded == true, let model {
                    tabs.show(model.sessions.selectedID, listed: Self.listed(model))
                }
            }
            // Archiving a session closes its tab, as on the web.
            .onChange(of: model?.sessionMarks.archivedIDs ?? []) { old, new in
                guard let model else { return }
                for id in new.subtracting(old) where tabs.ids.contains(id) { close(id, in: model) }
            }
            // The strip is on the line of the window buttons, where the chat's name is without it.
            .ignoresSafeArea(.container, edges: items.isEmpty ? [] : .top)
            .onChange(of: model?.sessions.selectedID, initial: true) { _, id in
                if let model, let id { tabs.show(id, listed: Self.listed(model)) }
            }
        }

        private static func listed(_ model: AppModel) -> Set<Contact.ID> { Set(model.sessions.rows.map(\.id)) }

        private func close(_ id: Contact.ID, in model: AppModel) {
            let wasOpen = id == model.sessions.selectedID
            let next = tabs.close(id, listed: Self.listed(model))
            if wasOpen { select(next) }
        }

        /// None with fewer than two: the chat's own name says which it is.
        private var items: [SessionTabItem] {
            guard isShown, let model, tabs.ids.count + (tabs.isBlank ? 1 : 0) > 1 else { return [] }
            let rows = Dictionary(model.sessionRows.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            var items = tabs.ids.compactMap { id -> SessionTabItem? in
                guard let row = rows[id] else { return nil }
                let contact = model.sessionContact(for: id)
                return SessionTabItem(
                    id: id, title: row.name, bot: contact?.name, needsYou: contact?.activity == .needsYou,
                    isWorking: row.isRunning, hasDraft: !model.drafts[id].isEmpty)
            }
            if tabs.isBlank { items.append(SessionTabItem(id: SessionRef.newID, title: String(localized: "New tab"))) }
            return items.count > 1 ? items : []
        }
    }

    struct SessionTabItem: Identifiable, Equatable {
        let id: Contact.ID
        let title: String
        var bot: String?
        var needsYou = false
        var isWorking = false
        var hasDraft = false

        /// Its Bot, only beside a title that another Bot's tab has too.
        func hint(among items: [SessionTabItem]) -> String? {
            items.contains { $0.title == title && $0.bot != bot } ? bot : nil
        }
    }

    // MARK: - The strip

    private struct SessionTabStrip: View {
        let items: [SessionTabItem]
        let current: Contact.ID
        let select: (Contact.ID) -> Void
        let close: (Contact.ID) -> Void
        let new: () -> Void

        @State private var width: CGFloat = 0
        @FocusState private var focused: Contact.ID?
        /// The focused tab was closed from the keyboard: the one then open takes the focus.
        @State private var returnsFocus = false
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        @Environment(\.layoutDirection) private var direction

        var body: some View {
            let fit = SessionTabFit(
                strip: width, count: items.count, scale: Zoom.factor(dynamicTypeSize))
            HStack(spacing: SessionTabFit.gap) {
                ScrollViewReader { scroller in
                    ScrollView(.horizontal) {
                        HStack(spacing: SessionTabFit.gap) {
                            ForEach(items) { tab($0, width: fit.tab) }
                        }
                    }
                    .scrollIndicators(.never)
                    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                    // No wider than its tabs, so New tab is right after them.
                    .frame(maxWidth: fit.tab * CGFloat(items.count) + SessionTabFit.gap * CGFloat(items.count - 1))
                    .onChange(of: [current] + items.map(\.id), initial: true) { scroller.scrollTo(current) }
                    .onChange(of: items.map(\.id)) {
                        guard returnsFocus else { return }
                        returnsFocus = false
                        focused = current
                    }
                    .onChange(of: fit) { scroller.scrollTo(current) }
                }
                if !items.contains(where: { $0.id == SessionRef.newID }) {
                    Button("New tab", systemImage: "plus", action: new)
                        .buttonStyle(DesktopIconButtonStyle(side: 30))
                        .desktopFocusRing(in: Circle())
                        .tip("New tab", hint: false)
                        .keepsWindowStill()
                }
                Spacer(minLength: 0)
                if fit.isCrowded { allTabs }
            }
            .padding(.horizontal, 8)
            .frame(maxWidth: .infinity)
            .zoomedFrame(height: DesktopTokens.headerHeight)
            .background(Theme.pane)
            .titleBarBackground()
            .overlay(alignment: .bottom) { DesktopRule() }
            .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Session tabs"))
        }

        private func tab(_ item: SessionTabItem, width: CGFloat) -> some View {
            SessionTab(
                item: item, hint: item.hint(among: items), isCurrent: item.id == current,
                isFocused: focused == item.id, open: { select(item.id) }, close: { close(item.id) }
            )
            .focused($focused, equals: item.id)
            .onKeyPress(.leftArrow) { move(from: item.id, by: direction == .rightToLeft ? 1 : -1) }
            .onKeyPress(.rightArrow) { move(from: item.id, by: direction == .rightToLeft ? -1 : 1) }
            .onKeyPress(.home) { focus(items.first?.id) }
            .onKeyPress(.end) { focus(items.last?.id) }
            .onKeyPress(keys: [.delete, .deleteForward]) { _ in
                returnsFocus = true
                close(item.id)
                return .handled
            }
            .frame(width: width)
            .id(item.id)
            .keepsWindowStill()
        }

        private func move(from id: Contact.ID, by step: Int) -> KeyPress.Result {
            focus(ChatOrder.step(from: id, by: step, in: items.map(\.id)))
        }

        private func focus(_ id: Contact.ID?) -> KeyPress.Result {
            focused = id
            return .handled
        }

        private var allTabs: some View {
            DesktopMenuButton(alignment: .end) {
                items.map { item in
                    .action(item.title, detail: item.hint(among: items), isChecked: item.id == current) {
                        select(item.id)
                    }
                }
            } look: { isOpen in
                Image(systemName: "chevron.down")
                    .scaledFont(size: 12, weight: .medium)
                    .foregroundStyle(isOpen ? Theme.ink : Theme.secondaryInk)
                    .zoomedFrame(width: 30, height: 30)
                    .background { if isOpen { Circle().fill(Theme.selection) } }
                    .hoverHighlight(in: Circle())
                    .contentShape(Circle())
            }
            .desktopFocusRing(in: Circle())
            .tip("All tabs", hint: false)
            .accessibilityLabel(Text("All tabs"))
            .keepsWindowStill()
        }
    }

    private struct SessionTab: View {
        let item: SessionTabItem
        let hint: String?
        let isCurrent: Bool
        let isFocused: Bool
        let open: () -> Void
        let close: () -> Void
        @State private var isHovered = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        private static let shape = RoundedRectangle(cornerRadius: DesktopControls.rowRadius)

        var body: some View {
            let showsClose = isCurrent || isHovered || isFocused
            Button(action: open) {
                HStack(spacing: 8) {
                    dot
                    OneLine(item.title)
                        .scaledFont(size: 13)
                    if let hint {
                        Text(verbatim: hint)
                            .scaledFont(size: 11)
                            .foregroundStyle(Theme.secondaryInk)
                            .lineLimit(1)
                    }
                }
                .foregroundStyle(isCurrent || isHovered ? Theme.ink : Theme.secondaryInk)
                .padding(.leading, 12)
                .padding(.trailing, 32)
                .zoomedFrame(height: 32)
                .desktopRow(isOn: isCurrent, isHovered: isHovered)
                .overlay {
                    if isFocused {
                        Self.shape.strokeBorder(Theme.newLine, lineWidth: 2).accessibilityHidden(true)
                    }
                }
            }
            .buttonStyle(OpensOnPress(open: open))
            .focusEffectDisabled()
            .tip([item.title, item.bot].compactMap(\.self).joined(separator: " · "), hint: false)
            .accessibilityLabel(Text(verbatim: [item.title, item.bot].compactMap(\.self).joined(separator: ", ")))
            .accessibilityValue(spoken)
            .accessibilityAddTraits(isCurrent ? .isSelected : [])
            .accessibilityAction(named: Text("Close tab"), close)
            .overlay(alignment: .trailing) {
                Button("Close tab", systemImage: "xmark", action: close)
                    .labelStyle(.iconOnly)
                    .buttonStyle(.clickable)
                    .scaledFont(size: 10, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                    .zoomedFrame(width: 24, height: 24)
                    .contentShape(Circle())
                    .hoverHighlight(in: Circle())
                    .padding(.trailing, 4)
                    .opacity(showsClose ? 1 : 0)
                    .allowsHitTesting(showsClose)
                    .animation(DesktopControls.fade(reduceMotion, 0.15), value: showsClose)
                    // Delete closes from the keyboard, and the tab's own action from VoiceOver.
                    .focusable(false)
                    .accessibilityHidden(true)
            }
            .contextMenu { Button("Close tab", action: close) }
            .onHover { isHovered = $0 }
        }

        @ViewBuilder private var dot: some View {
            if item.needsYou {
                DesktopDot(color: Theme.needsYouInk, size: 7)
            } else if item.isWorking {
                DesktopDot(color: Theme.online, size: 7)
            } else if item.hasDraft, !isCurrent {
                // The open session's own box already shows its draft.
                DesktopDot(color: Theme.ink.opacity(0.35), size: 5)
            }
        }

        private var spoken: Text {
            if item.needsYou { return Text("Needs you") }
            if item.isWorking { return Text("Working…") }
            return item.hasDraft && !isCurrent ? Text("Draft") : Text(verbatim: "")
        }
    }
#endif
