import HermesKit
import QuickLook
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// How the Library reads the app model.
struct LibraryReading {
    /// Everything, newest first. Costs a pass over every chat, so it's called only when `revision`
    /// moves, never from `body`.
    var contents: () -> LibraryContents
    /// Changes whenever `contents` would; cheap enough for `body`.
    var revision: () -> Int
    /// A room file's bytes, from the gateway.
    var roomFile: @MainActor (LibraryItem) async throws -> Data
    /// One chat's or room's pictures, oldest first, for the picture viewer.
    var pictures: (Contact.ID) -> [LibraryItem] = { _ in [] }
}

/// Every file, image and link from your chats and rooms, newest first under the day it was sent:
/// filter by kind, chat and date, sort by date or name, see images alone as a grid, search by name, open or Quick Look each, and Show in Chat jumps to its message. Built from
/// what this device holds, and says so when that isn't everything.
#if os(macOS)
    struct LibraryView: View {
        let reading: LibraryReading
        /// The listed chats and rooms. Items in others, such as a hidden Bot's, aren't shown.
        let contacts: [Contact]
        let showInChat: (LibraryItem) -> Void

        @Environment(\.dismiss) private var dismiss
        @Environment(\.openURL) private var openURL
        @Environment(\.media) private var store
        @State private var kind: LibraryItem.Kind?
        @State private var chat: Contact.ID?
        @State private var query = ""
        @State private var selection: Set<LibraryItem.ID> = []
        @State private var anchor: LibraryItem.ID?
        @Zoomed private var rowRadius: CGFloat = DesktopTokens.radius
        @FocusState private var searching: Bool
        @FocusState private var navigating: Bool
        /// The local copy Quick Look shows.
        @State private var preview: URL?
        @State private var opening: LibraryItem.ID?
        @State private var openTask: Task<Void, Never>?
        @State private var problem: String?
        /// What the Library holds, built away from `body` each time the chats change (`rebuild`).
        @State private var held = LibraryContents()
        @State private var isBuilt = false
        @State private var order = LibraryOrder()
        /// `held`'s items in `order`, sorted when either changes rather than on every update.
        @State private var sorted: [LibraryItem] = []
        /// Derive the columns from the sheet itself. Measuring a grid of fixed-width tiles
        /// would feed the previous width back into the layout when zooming out.
        private static let sheetWidth: CGFloat = 640
        private var width: CGFloat { Theme.zoomed(Self.sheetWidth, for: zoom) }
        @Environment(\.windowZoom) private var zoom
        @Environment(\.layoutDirection) private var direction

        /// The least a tile is wide, and the gap between tiles.
        private static let tile: CGFloat = 104
        private static let gap: CGFloat = 6
        private static let inset: CGFloat = 12

        private var isGrid: Bool { kind == .image }

        private var gridGap: CGFloat { Theme.zoomedSpace(Self.gap, for: zoom) }
        /// Around a tile, for what marks it as chosen.
        private var tileEdge: CGFloat { Theme.zoomedSpace(3, for: zoom) }
        private var gridRoom: CGFloat { width - 2 * Theme.zoomedSpace(Self.inset, for: zoom) }

        private var columns: Int {
            guard isGrid else { return 1 }
            return max(1, Int((gridRoom + gridGap) / (Theme.zoomed(Self.tile, for: zoom) + gridGap)))
        }

        /// A cell's side: the columns share the width in whole points, so every tile is one size.
        private var cell: CGFloat {
            return max(2 * tileEdge + 1, ((gridRoom - gridGap * CGFloat(columns - 1)) / CGFloat(columns)).rounded(.down))
        }

        var body: some View {
            let byID = Dictionary(contacts.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            let listed = sorted.filter { byID[$0.contactID] != nil }
            let groups = order.groups(
                listed.filter { item in
                    (kind == nil || item.kind == kind) && (chat == nil || item.contactID == chat)
                        && item.matches(query)
                })
            let shown = groups.flatMap(\.items)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 4) {
                    Text("Library").desktopType(.title).accessibilityAddTraits(.isHeader)
                    Spacer()
                    HStack(spacing: 4) {
                        if order.period != .all { periodChip }
                        orderMenu
                    }
                    Button("Close", systemImage: "xmark") { dismiss() }
                        .buttonStyle(DesktopIconButtonStyle(side: 36))
                        .desktopFocusRing(in: Circle())
                        .tip("Close", shortcut: TipShortcut(verbatim: "Esc"), hint: false)
                }
                .padding(.leading, 20).padding(.trailing, 12).padding(.top, 12).padding(.bottom, 8)
                search
                    .padding(.horizontal, 16)
                    .onSubmit {
                        if let first = shown.first { pick(first.id, in: shown) }
                    }
                    .onKeyPress(.downArrow) {
                        guard let first = shown.first else { return .ignored }
                        pick(first.id, in: shown)
                        return .handled
                    }
                filters(listed)
                DesktopRule()
                results(shown, groups: groups, byID: byID, note: note(held, names: byID))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .overlay {
                        if isBuilt {
                            empty(listed: listed, shown: shown)
                        } else {
                            DesktopSkeleton(rows: 6).padding(22).frame(maxHeight: .infinity, alignment: .top)
                        }
                    }
                problemLine
            }
            .quickLookPreview($preview)
            .sheetFrame(width: Self.sheetWidth, height: 680)
            .desktopSheet()
            .keepsWindowZoom()
            .onExitCommand {
                if !query.isEmpty { query = ""; searching = true } else { dismiss() }
            }
            .onKeyPress(keys: ["f"], phases: .down) { press in
                guard press.modifiers == .command else { return .ignored }
                searching = true
                return .handled
            }
            .onChange(of: shown.map(\.id)) { _, ids in
                selection.formIntersection(ids)
                if let anchor, !ids.contains(anchor) { self.anchor = nil }
            }
            .task(id: reading.revision()) { await rebuild() }
            .onChange(of: order) { old, new in
                if (old.sort, old.ascending) != (new.sort, new.ascending) { sorted = new.sorted(held.items) }
            }
            .onAppear { searching = true }
            .onDisappear { openTask?.cancel() }
        }

        private var search: some View {
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass")
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                TextField("Search names and links", text: $query)
                    .textFieldStyle(.plain)
                    .textInputTint()
                    .macPlaceholderInk()
                    .scaledFont(size: 14)
                    .naturalTextDirection()
                    .focused($searching)
            }
            .padding(.horizontal, 14)
            .zoomedFrame(height: 40)
            .background(DesktopFormControls.field, in: Capsule())
            .overlay { Capsule().strokeBorder(DesktopFormControls.fieldEdge).allowsHitTesting(false) }
            .controlFocusRing(searching, in: Capsule())
            .contentShape(Capsule())
            .onTapGesture { searching = true }
        }

        private func results(
            _ items: [LibraryItem], groups: [LibraryOrder.Group], byID: [Contact.ID: Contact], note: String?
        ) -> some View {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(spacing: 8) {
                        if let note, !items.isEmpty {
                            DesktopNotice(text: Text(verbatim: note), symbol: "info.circle", isProblem: false)
                        }
                        if isGrid {
                            LazyVGrid(
                                columns: Array(repeating: GridItem(.fixed(cell), spacing: gridGap), count: columns),
                                alignment: .leading, spacing: gridGap
                            ) { sections(groups, items: items, byID: byID) }
                        } else {
                            LazyVStack(alignment: .leading, spacing: 2) {
                                sections(groups, items: items, byID: byID)
                            }
                        }
                    }
                    .zoomedPadding(.all, Self.inset)
                }
                .thinScroller()
                .focusable()
                .focusEffectDisabled()
                .focused($navigating)
                .onChange(of: anchor) { _, id in
                    if navigating, let id { proxy.scrollTo(id) }
                }
                .onKeyPress(
                    keys: [.upArrow, .downArrow, .leftArrow, .rightArrow, .home, .end, .return, .space],
                    phases: [.down, .repeat]
                ) {
                    guard navigating, !items.isEmpty else { return .ignored }
                    if !isGrid, $0.key == .leftArrow || $0.key == .rightArrow { return .ignored }
                    if $0.key == .return || $0.key == .space {
                        guard let item = single(selection, in: items) else { return .ignored }
                        if $0.key == .return { open(item) } else if item.kind != .link { quickLook(item) }
                        return .handled
                    }
                    let index = items.firstIndex { $0.id == anchor }
                    let next =
                        switch $0.key {
                        case .home: 0
                        case .end: items.count - 1
                        default:
                            if let index {
                                LibraryGrid.index(
                                    from: index, step($0.key), groups: groups.map(\.items.count), columns: columns)
                            } else {
                                $0.key == .upArrow ? items.count - 1 : 0
                            }
                        }
                    pick(items[next].id, in: items, modifiers: $0.modifiers)
                    return .handled
                }
            }
        }

        private func step(_ key: KeyEquivalent) -> LibraryGrid.Step {
            switch key {
            case .upArrow: .up
            case .downArrow: .down
            case .leftArrow: direction == .rightToLeft ? .forward : .back
            default: direction == .rightToLeft ? .back : .forward
            }
        }

        private func sections(
            _ groups: [LibraryOrder.Group], items: [LibraryItem], byID: [Contact.ID: Contact]
        ) -> some View {
            ForEach(groups, id: \.day) { group in
                Section {
                    ForEach(group.items) { item in
                        if let contact = byID[item.contactID] {
                            result(item, chat: contact, items: items)
                        }
                    }
                } header: {
                    if let day = group.day {
                        Text(Self.title(of: day))
                            .scaledFont(size: 13, weight: .medium)
                            .foregroundStyle(Theme.secondaryInk)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, isGrid ? 2 : 12)
                            .padding(.top, 8).padding(.bottom, 4)
                            .accessibilityAddTraits(.isHeader)
                    }
                }
            }
        }

        private static func title(of day: LibraryOrder.Day) -> LocalizedStringKey {
            switch day {
            case .today: "Today"
            case .yesterday: "Yesterday"
            case .lastWeek: "Last 7 Days"
            case .older: "Older"
            }
        }

        /// A row, or a tile among images; both are chosen and opened the same way.
        @ViewBuilder private func look(_ item: LibraryItem, chat: Contact) -> some View {
            if isGrid {
                LibraryTile(
                    item: item, chat: chat, side: cell - 2 * tileEdge, opening: opening == item.id,
                    roomFile: reading.roomFile
                )
                .fixedPadding(.all, tileEdge)
            } else {
                LibraryRow(item: item, chat: chat, opening: opening == item.id, roomFile: reading.roomFile)
                    .padding(.horizontal, 12).padding(.vertical, 5)
            }
        }

        private func result(_ item: LibraryItem, chat: Contact, items: [LibraryItem]) -> some View {
            let picked = selection.contains(item.id)
            let shape = RoundedRectangle(cornerRadius: rowRadius)
            return look(item, chat: chat)
                .background(picked ? DesktopTokens.dialogSelection : .clear, in: shape)
                .hoverHighlight(in: shape)
                .overlay {
                    if navigating && anchor == item.id {
                        shape.strokeBorder(Theme.newLine.opacity(0.68), lineWidth: 1.5).allowsHitTesting(false)
                    }
                }
                .contentShape(shape)
                .onTapGesture(count: 2) { open(item) }
                .simultaneousGesture(TapGesture().onEnded { pick(item.id, in: items, modifiers: currentModifiers()) })
                .contextMenu { actions(for: item) }
                .accessibilityAddTraits(picked ? [.isButton, .isSelected] : .isButton)
                .accessibilityAction { open(item) }
                .accessibilityActions { actions(for: item) }
                .id(item.id)
        }

        private func currentModifiers() -> EventModifiers {
            if NSEvent.modifierFlags.contains(.shift) { return .shift }
            if NSEvent.modifierFlags.contains(.command) { return .command }
            return []
        }

        private func pick(_ id: LibraryItem.ID, in items: [LibraryItem], modifiers: EventModifiers = []) {
            if modifiers.contains(.command) {
                if selection.remove(id) == nil { selection.insert(id) }
            } else if modifiers.contains(.shift), let anchor,
                let first = items.firstIndex(where: { $0.id == anchor }),
                let last = items.firstIndex(where: { $0.id == id })
            {
                selection.formUnion(items[min(first, last)...max(first, last)].map(\.id))
            } else {
                selection = [id]
            }
            anchor = id
            navigating = true
        }

        /// Reads the Library again after the chats changed. A reply arriving changes them many times
        /// a second, so this waits for a pause first; the first read doesn't wait.
        private func rebuild() async {
            if isBuilt {
                guard (try? await Task.sleep(for: .milliseconds(400))) != nil else { return }
            }
            held = reading.contents()
            sorted = order.sorted(held.items)
            isBuilt = true
        }

        // MARK: - Parts

        /// The date range in force, which a click clears.
        private var periodChip: some View {
            Button {
                order.period = .all
            } label: {
                HStack(spacing: 5) {
                    Text(verbatim: Self.name(of: order.period))
                    Image(systemName: "xmark").scaledFont(size: 9, weight: .semibold)
                }
                .scaledFont(size: 12)
                .foregroundStyle(Theme.ink)
                .padding(.horizontal, 10)
                .zoomedFrame(height: 28)
                .background(Theme.selection, in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.clickable)
            .desktopFocusRing(in: Capsule())
            .accessibilityLabel(Text("Clear date filter, \(Self.name(of: order.period))"))
        }

        private var orderMenu: some View {
            let isChanged = order != LibraryOrder()
            return DesktopMenuButton(alignment: .end, entries: orderEntries) { isOpen in
                Image(systemName: "line.3.horizontal.decrease")
                    .scaledFont(size: 15)
                    .foregroundStyle(isOpen || isChanged ? Theme.ink : Theme.secondaryInk)
                    .zoomedFrame(width: 36, height: 36)
                    .background { if isOpen || isChanged { Circle().fill(Theme.selection) } }
                    .hoverHighlight(in: Circle())
                    .contentShape(Circle())
            }
            .desktopFocusRing(in: Circle())
            .tip("Sort and filter", hint: false)
            .accessibilityLabel(Text("Sort and filter"))
            .accessibilityValue(
                Text(verbatim: [Self.name(of: order.sort), orderName, Self.name(of: order.period)]
                    .formatted(.list(type: .and, width: .narrow))))
        }

        private func orderEntries() -> [DesktopMenuEntry] {
            [.heading(String(localized: "Sort by"))]
                + LibraryOrder.Sort.allCases.map { sort in
                    .action(Self.name(of: sort), isChecked: order.sort == sort) { order.sort = sort }
                }
                + [
                    .separator,
                    .action(String(localized: "Ascending"), isChecked: order.ascending) { order.ascending = true },
                    .action(String(localized: "Descending"), isChecked: !order.ascending) { order.ascending = false },
                    .separator, .heading(String(localized: "Date")),
                ]
                + LibraryOrder.Period.allCases.map { period in
                    .action(Self.name(of: period), isChecked: order.period == period) { order.period = period }
                }
        }

        private var orderName: String {
            order.ascending ? String(localized: "Ascending") : String(localized: "Descending")
        }

        private static func name(of sort: LibraryOrder.Sort) -> String {
            switch sort {
            case .date: String(localized: "Date")
            case .name: String(localized: "Name")
            }
        }

        private static func name(of period: LibraryOrder.Period) -> String {
            switch period {
            case .all: String(localized: "All dates")
            case .today: String(localized: "Today")
            case .lastWeek: String(localized: "Last 7 days")
            case .older: String(localized: "Older")
            }
        }

        /// Kind on the left, chat on the right.
        private func filters(_ listed: [LibraryItem]) -> some View {
            HStack(spacing: 12) {
                DesktopTabs(title: "Kind", values: [nil, .image, .file, .link], selection: $kind) { item in
                    switch item {
                    case .none: Text("All")
                    case .image: Text("Images")
                    case .file: Text("Files")
                    case .link: Text("Links")
                    }
                }
                Spacer(minLength: 0)
                DesktopSelect(
                    selection: $chat,
                    options: Group {
                        Text("All Chats").tag(Contact.ID?.none)
                        ForEach(chats(in: listed)) { contact in
                            Text(contact.name).tag(Contact.ID?.some(contact.id))
                        }
                    }, name: Text("Chat"))
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(DesktopTokens.dialogFloating)
        }

        @ViewBuilder private var problemLine: some View {
            if let problem {
                DesktopNotice(text: Text(verbatim: problem), dismiss: { self.problem = nil })
                    .padding(12)
            }
        }

        @ViewBuilder private func empty(listed: [LibraryItem], shown: [LibraryItem]) -> some View {
            if listed.isEmpty {
                DesktopState(
                    symbol: "photo.on.rectangle.angled", title: Text("Nothing here yet"),
                    detail: Text("Files, images and links from chats and rooms show here."))
            } else if shown.isEmpty {
                DesktopState(
                    symbol: "magnifyingglass", title: Text("No matches"),
                    detail: Text("Try another search, chat or date."))
            }
        }

        /// What isn't here: everything older while offline, or the chats not loaded in full.
        private func note(_ contents: LibraryContents, names: [Contact.ID: Contact]) -> String? {
            if contents.isOffline {
                return String(
                    localized:
                        "Offline, so only what's on this device shows."
                )
            }
            let partial = contents.partial.filter { chat == nil || $0 == chat }.compactMap { names[$0]?.name }
            guard !partial.isEmpty else { return nil }
            let list = partial.formatted(.list(type: .and))
            return String(
                localized:
                    "Older files and links in \(list) aren't loaded yet."
            )
        }

        /// The chats and rooms with something in the Library, by name.
        private func chats(in listed: [LibraryItem]) -> [Contact] {
            let ids = Set(listed.map(\.contactID))
            return contacts.filter { ids.contains($0.id) }.sorted {
                $0.name.localizedStandardCompare($1.name) == .orderedAscending
            }
        }

        /// The one item chosen; `nil` for none or several.
        private func single(_ ids: Set<LibraryItem.ID>, in shown: [LibraryItem]) -> LibraryItem? {
            guard ids.count == 1, let id = ids.first else { return nil }
            return shown.first { $0.id == id }
        }

        // MARK: - Actions

        /// The context menu's items, which VoiceOver gets as actions too.
        @ViewBuilder private func actions(for item: LibraryItem) -> some View {
            if case .web(let url) = item.source, item.kind == .link {
                Button("Open Link", systemImage: "safari") { openURL(url) }
                Button("Copy Link", systemImage: "doc.on.doc") { Clipboard.copy(url.absoluteString) }
                ShareLink(item: url)
            } else {
                #if os(macOS)
                    Button("Open", systemImage: "arrow.up.forward.app") { open(item) }
                #endif
                Button("Quick Look", systemImage: "eye") { quickLook(item) }
            }
            Button("Show in Chat", systemImage: "text.bubble") { showInChat(item) }
        }

        /// Double-click on the Mac, tap on iPhone: a link opens in the browser; a file opens in its
        /// app on the Mac, and in Quick Look on iPhone, which has Share and Save to Files.
        private func open(_ item: LibraryItem) {
            if case .web(let url) = item.source, item.kind == .link {
                openURL(url)
                return
            }
            #if os(macOS)
                fetch(item) { _ = NSWorkspace.shared.open($0) }
            #else
                quickLook(item)
            #endif
        }

        private func quickLook(_ item: LibraryItem) {
            fetch(item) { preview = $0 }
        }

        /// Brings the file down to this device, then hands it on. One at a time: another replaces it.
        private func fetch(_ item: LibraryItem, then use: @escaping @MainActor (URL) -> Void) {
            openTask?.cancel()
            problem = nil
            opening = item.id
            openTask = Task {
                do {
                    let url = try await localCopy(of: item)
                    guard !Task.isCancelled else { return }
                    opening = nil
                    use(url)
                } catch is CancellationError {
                    // Another item took its place.
                } catch {
                    guard !Task.isCancelled else { return }
                    opening = nil
                    problem = String(localized: "Couldn't open \(item.title): \(AppModel.describe(error))")
                }
            }
        }

        private func localCopy(of item: LibraryItem) async throws -> URL {
            if item.roomFile != nil {
                guard let file = MediaLoading.temporaryFile(try await reading.roomFile(item), name: item.title) else {
                    throw GatewayError.invalidResponse
                }
                return file
            }
            switch item.source {
            case .gateway(let path):
                guard let store, let profile = item.profile else { throw GatewayError.disconnected }
                return try await store.localFile(at: path, profile: profile)
            case .web(let url):
                let data = try await MediaLoading.data(item.source, store: store, profile: nil)
                let name = url.lastPathComponent.isEmpty ? item.title : url.lastPathComponent
                guard let file = MediaLoading.temporaryFile(data, name: name) else {
                    throw GatewayError.invalidResponse
                }
                return file
            }
        }
    }
#endif
