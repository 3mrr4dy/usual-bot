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

/// Every file, image and link from your chats and rooms, newest first: filter by kind and chat,
/// search by name, open or Quick Look each, and Show in Chat jumps to its message. Built from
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

        var body: some View {
            let byID = Dictionary(contacts.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            let listed = held.items.filter { byID[$0.contactID] != nil }
            let shown = listed.filter { item in
                (kind == nil || item.kind == kind) && (chat == nil || item.contactID == chat) && item.matches(query)
            }
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 12) {
                    Text("Library").desktopType(.title).accessibilityAddTraits(.isHeader)
                    Spacer()
                    Button("Done") { dismiss() }
                        .buttonStyle(DesktopFilledButtonStyle(tone: .primary))
                }
                .padding(.horizontal, 20).padding(.vertical, 14)
                TextField("Search names and links", text: $query)
                    .textInputTint()
                    .focused($searching)
                    .formField()
                    .padding(.horizontal, 18)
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
                results(shown, byID: byID, note: note(held, names: byID))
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
            .zoomedFrame(width: 620, height: 600)
            .desktopSheet()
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
            .onDisappear { openTask?.cancel() }
        }

        private func results(_ items: [LibraryItem], byID: [Contact.ID: Contact], note: String?) -> some View {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 2) {
                        if let note, !items.isEmpty {
                            DesktopNotice(text: Text(verbatim: note), symbol: "info.circle", isProblem: false)
                                .padding(.bottom, 8)
                        }
                        ForEach(items) { item in
                            if let contact = byID[item.contactID] {
                                result(item, chat: contact, items: items)
                            }
                        }
                    }
                    .padding(12)
                }
                .thinScroller()
                .focusable()
                .focusEffectDisabled()
                .focused($navigating)
                .onChange(of: anchor) { _, id in
                    if navigating, let id { proxy.scrollTo(id) }
                }
                .onKeyPress(keys: [.upArrow, .downArrow, .home, .end, .return, .space], phases: [.down, .repeat]) {
                    guard navigating, !items.isEmpty else { return .ignored }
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
                        case .upArrow: max(0, (index ?? items.count) - 1)
                        default: min(items.count - 1, (index ?? -1) + 1)
                        }
                    pick(items[next].id, in: items, modifiers: $0.modifiers)
                    return .handled
                }
            }
        }

        private func result(_ item: LibraryItem, chat: Contact, items: [LibraryItem]) -> some View {
            let picked = selection.contains(item.id)
            let shape = RoundedRectangle(cornerRadius: DesktopTokens.radius)
            return LibraryRow(item: item, chat: chat, opening: opening == item.id, roomFile: reading.roomFile)
                .padding(.horizontal, 12).padding(.vertical, 5)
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
            isBuilt = true
        }

        // MARK: - Parts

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
                Picker("Chat", selection: $chat) {
                    Text("All Chats").tag(Contact.ID?.none)
                    ForEach(chats(in: listed)) { contact in
                        Text(contact.name).tag(Contact.ID?.some(contact.id))
                    }
                }
                .pickerStyle(.menu)
                .labelsHidden()
                .fixedSize()
                .accessibilityLabel(Text("Chat"))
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
                    detail: Text("Try another search or choose All Chats."))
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
