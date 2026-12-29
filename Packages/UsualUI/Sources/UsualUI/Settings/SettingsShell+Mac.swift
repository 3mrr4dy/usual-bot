#if os(macOS)
    import SwiftUI

    enum SettingsShellLook {
        static let column: CGFloat = 216
        static let minimum = CGSize(width: 680, height: 460)
        static let ideal = CGSize(width: 900, height: 640)
    }

    /// The Mac's Settings window, laid out as the web's: search and the pages down the leading side,
    /// the page beside them. Typing in search shows what it finds in the page's place.
    struct SettingsShell<Page: View>: View {
        @Binding var page: SettingsPage
        @Binding var target: SettingsTarget?
        let isSignedIn: Bool
        let hasModels: Bool
        let worthDoing: Int
        @ViewBuilder let content: (SettingsPage) -> Page

        @State private var query = ""
        @State private var picked = 0
        @FocusState private var focus: Focus?

        private enum Focus { case search, pages }

        private var isSearching: Bool { !query.trimmingCharacters(in: .whitespaces).isEmpty }

        private var found: [SettingsEntry] {
            SettingsEntry.find(query, isSignedIn: isSignedIn, hasModels: hasModels)
        }

        var body: some View {
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    search
                    ScrollView { pages }
                        .scrollBounceBehavior(.basedOnSize)
                        .scrollIndicators(.never)
                }
                .padding(12)
                .frame(width: SettingsShellLook.column)
                DesktopRule(vertical: true).ignoresSafeArea()
                panel.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .background { Theme.pane.ignoresSafeArea() }
            .frame(
                minWidth: SettingsShellLook.minimum.width, idealWidth: SettingsShellLook.ideal.width,
                maxWidth: .infinity, minHeight: SettingsShellLook.minimum.height,
                idealHeight: SettingsShellLook.ideal.height, maxHeight: .infinity
            )
            // The page's own title is the only one, as on the web; the window keeps its name for
            // the Window menu and VoiceOver.
            .toolbar(removing: .title)
            .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
            .defaultFocus($focus, .pages)
            // A menu item asked for a page: what was typed would hide it.
            .onChange(of: target) { if target != nil { query = "" } }
            .onChange(of: query) { picked = 0 }
        }

        // MARK: - Search

        private var search: some View {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                TextField("Search settings", text: $query)
                    .textFieldStyle(.plain)
                    .scaledFont(size: 14)
                    .textInputTint()
                    .focused($focus, equals: .search)
                    .onSubmit { if found.indices.contains(picked) { open(found[picked]) } }
                    .onKeyPress(.downArrow) { pick(1) }
                    .onKeyPress(.upArrow) { pick(-1) }
                    .onKeyPress(.escape) {
                        guard !query.isEmpty else { return .ignored }
                        query = ""
                        return .handled
                    }
                if !query.isEmpty {
                    Button("Clear search", systemImage: "xmark") {
                        query = ""
                        focus = .search
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.clickable(.plain))
                    .scaledFont(size: 11, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 36)
            .background { SettingsFieldFill(isFocused: focus == .search) }
            .background {
                // ⌘F, as in the app's other windows.
                Button("Search settings") { focus = .search }
                    .keyboardShortcut("f", modifiers: .command)
                    .hidden()
                    .accessibilityHidden(true)
            }
        }

        private func pick(_ step: Int) -> KeyPress.Result {
            let count = found.count
            guard count > 0 else { return .ignored }
            picked = min(max(picked + step, 0), count - 1)
            return .handled
        }

        private func open(_ entry: SettingsEntry) {
            page = entry.page
            target = entry.group.map { SettingsTarget(group: $0) }
            query = ""
            focus = .pages
        }

        // MARK: - Pages

        /// One stop for Tab, as the web's tabs are: the arrows move along them.
        private var pages: some View {
            VStack(alignment: .leading, spacing: 2) {
                caption("This Mac")
                ForEach(SettingsPage.allCases.filter { !$0.isOnGateway }) { row($0) }
                caption("Hermes")
                ForEach(SettingsPage.allCases.filter(\.isOnGateway)) { row($0) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .focusable(interactions: .activate)
            .focused($focus, equals: .pages)
            .focusEffectDisabled()
            .onKeyPress(.downArrow) { move(1) }
            .onKeyPress(.upArrow) { move(-1) }
            .onKeyPress(.home) { show(SettingsPage.allCases.first) }
            .onKeyPress(.end) { show(SettingsPage.allCases.last) }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Settings pages"))
        }

        private func caption(_ words: LocalizedStringKey) -> some View {
            Text(words)
                .desktopText(.caption, color: Theme.secondaryInk)
                .padding(.horizontal, 12)
                .padding(.top, 12)
                .padding(.bottom, 4)
                .accessibilityAddTraits(.isHeader)
        }

        private func row(_ item: SettingsPage) -> some View {
            SettingsPageRow(
                page: item, isOn: item == page && !isSearching, isFocused: focus == .pages && item == page,
                worthDoing: item == .gateway ? worthDoing : 0
            ) {
                show(item)
                focus = .pages
            }
        }

        @discardableResult private func show(_ item: SettingsPage?) -> KeyPress.Result {
            guard let item else { return .ignored }
            query = ""
            target = nil
            page = item
            return .handled
        }

        private func move(_ step: Int) -> KeyPress.Result {
            show(segmentAfter(page, by: step, in: SettingsPage.allCases))
        }

        // MARK: - The page

        @ViewBuilder private var panel: some View {
            if isSearching {
                SettingsResults(entries: found, query: query, picked: picked, open: open)
            } else {
                content(page)
                    .formStyle(SettingsCardsStyle())
                    // Each page starts at its top, with its own state.
                    .id(page)
                    .environment(\.settingsTitle, page.title)
                    .environment(\.settingsTarget, target)
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel(Text(page.title))
            }
        }
    }

    private struct SettingsPageRow: View {
        let page: SettingsPage
        let isOn: Bool
        let isFocused: Bool
        let worthDoing: Int
        let open: () -> Void
        @State private var isHovered = false

        var body: some View {
            Button(action: open) {
                HStack(spacing: 12) {
                    Image(systemName: page.icon)
                        .scaledFont(size: 14)
                        .frame(width: 18)
                        .accessibilityHidden(true)
                    Text(page.title)
                        .scaledFont(size: 14, weight: .medium)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                    if worthDoing > 0 { WorthDoingMark(count: worthDoing) }
                }
                .foregroundStyle(isOn || isHovered ? Theme.ink : Theme.secondaryInk)
                .padding(.horizontal, 12)
                .frame(minHeight: DesktopControls.row)
                .desktopRow(isOn: isOn, isHovered: isHovered)
                .overlay {
                    if isFocused {
                        RoundedRectangle(cornerRadius: DesktopControls.rowRadius)
                            .strokeBorder(Theme.newLine, lineWidth: 2)
                            .accessibilityHidden(true)
                    }
                }
            }
            .buttonStyle(.clickable)
            // The list takes the keyboard for all of them.
            .focusable(false)
            .onHover { isHovered = $0 }
            .accessibilityAddTraits(isOn ? .isSelected : [])
            .testFrame("settings-page-\(page.rawValue)")
        }
    }

    /// What search found, each with the page it's on.
    private struct SettingsResults: View {
        let entries: [SettingsEntry]
        let query: String
        let picked: Int
        let open: (SettingsEntry) -> Void

        var body: some View {
            ScrollViewReader { scroller in
                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        count
                            .desktopText(.caption, color: Theme.secondaryInk)
                            .padding(.horizontal, 12)
                            .padding(.bottom, 8)
                        ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                            SettingsResultRow(entry: entry, isPicked: index == picked) { open(entry) }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(20)
                }
                .thinScroller()
                .onChange(of: picked) {
                    if entries.indices.contains(picked) { scroller.scrollTo(entries[picked].id) }
                }
                .onChange(of: picked) { announcePicked() }
                .onChange(of: entries.count, initial: true) { announceCount() }
            }
        }

        private var count: Text {
            entries.isEmpty
                ? Text("No settings match “\(query)”.") : Text("^[\(entries.count) setting](inflect: true)")
        }

        /// The keyboard stays in the field, so VoiceOver has to be told what's picked and found.
        private func announcePicked() {
            guard entries.indices.contains(picked) else { return }
            AccessibilityNotification.Announcement(String(localized: entries[picked].title)).post()
        }

        private func announceCount() {
            let words =
                entries.isEmpty
                ? String(localized: "No settings match “\(query)”.")
                : String(AttributedString(localized: "^[\(entries.count) setting](inflect: true)").characters)
            AccessibilityNotification.Announcement(words).post()
        }
    }

    private struct SettingsResultRow: View {
        let entry: SettingsEntry
        let isPicked: Bool
        let open: () -> Void
        @State private var isHovered = false

        var body: some View {
            Button(action: open) {
                HStack(spacing: 12) {
                    Image(systemName: entry.page.icon)
                        .scaledFont(size: 14)
                        .foregroundStyle(Theme.secondaryInk)
                        .frame(width: 18)
                        .accessibilityHidden(true)
                    Text(entry.title).scaledFont(size: 13.5, weight: .medium).foregroundStyle(Theme.ink)
                    Spacer(minLength: 8)
                    Text(entry.page.title).scaledFont(size: 12).foregroundStyle(Theme.secondaryInk)
                }
                .lineLimit(1)
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .desktopRow(isOn: isPicked, isHovered: isHovered)
            }
            .buttonStyle(.clickable)
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
            .onHover { isHovered = $0 }
            .accessibilityElement(children: .combine)
        }
    }

    /// Behind search and a menu: the web's field, its edge blue while you type in it.
    struct SettingsFieldFill: View {
        var isFocused = false
        var isHovered = false
        @Environment(\.colorSchemeContrast) private var contrast

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
            shape.fill(isHovered ? Theme.ink.opacity(0.05) : .clear)
                .overlay {
                    shape.strokeBorder(
                        isFocused
                            ? Theme.newLine
                            : contrast == .increased ? Theme.secondaryInk : DesktopFormControls.fieldEdge,
                        lineWidth: isFocused ? 2 : 1)
                }
                .accessibilityHidden(true)
        }
    }
#endif
