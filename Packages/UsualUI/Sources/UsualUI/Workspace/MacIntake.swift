#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// macOS passes a service-specific pasteboard. Do not sample the general pasteboard here.
    @MainActor public final class MacDraftService: NSObject {
        public static let shared = MacDraftService()
        private weak var model: AppModel?
        private var open: OpenWindowAction?

        public func register(model: AppModel, open: OpenWindowAction) {
            self.model = model
            self.open = open
            NSApp.servicesProvider = self
        }

        @objc public func addToUsualBot(_ board: NSPasteboard, userData: String?,
            error: AutoreleasingUnsafeMutablePointer<NSString?>) {
            guard let model, let open, model.activeGateway != nil, model.isSignedIn, !model.lock.isLocked else {
                error.pointee = "Open and unlock Usual Bot, then try again."
                return
            }
            let workspace = DesktopWorkspace.shared
            guard workspace.intake.read(board) else {
                error.pointee = workspace.intake.issue as NSString?
                return
            }
            NSApp.activate()
            workspace.show(.mac, using: open)
        }
    }

    @MainActor @Observable final class MacIntake {
        var text = ""
        var files: [Attachment] = []
        var issue: String?
        private(set) var busy = false
        private var generation = UUID()
        static let maxBytes = 100_000

        func clear() {
            generation = UUID()
            busy = false
            text = ""
            files = []
            issue = nil
        }

        @discardableResult func read(_ board: NSPasteboard) -> Bool {
            guard !busy else { issue = "Wait for your files to finish loading."; return false }
            if board.types?.contains(.fileURL) == true {
                let urls = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
                return add(urls)
            }
            if let string = board.string(forType: .string), !string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                let combined = text.isEmpty ? string : text + "\n\n" + string
                guard combined.utf8.count <= Self.maxBytes else { issue = "Choose a shorter selection."; return false }
                text = combined
                issue = nil
                return true
            }
            if let png = board.data(forType: .png), !png.isEmpty {
                let attachment = Attachment(name: "Clipboard.png", data: png)
                guard files.count < 8, !attachment.isTooLarge, remaining >= png.count else {
                    issue = "This image won't fit. Choose a smaller picture."
                    return false
                }
                files.append(attachment)
                issue = nil
                return true
            }
            issue = "Choose some text, a PNG image or files first."
            return false
        }

        private var remaining: Int { Attachment.fileSizeLimit - files.reduce(0) { $0 + $1.data.count } }

        @discardableResult func add(_ urls: [URL]) -> Bool {
            guard !busy, !urls.isEmpty, urls.count + files.count <= 8 else {
                issue = "Choose up to eight files."
                return false
            }
            busy = true
            issue = nil
            let room = remaining
            let token = generation
            Task {
                let result = await Task.detached(priority: .userInitiated) {
                    Result { try Self.load(urls, room: room) }
                }.value
                guard token == self.generation else { return }
                self.busy = false
                switch result {
                case .success(let added): self.files.append(contentsOf: added)
                case .failure(let error): self.issue = error.localizedDescription
                }
            }
            return true
        }

        private enum FileProblem: LocalizedError {
            case unsupported, tooLarge
            var errorDescription: String? {
                switch self {
                case .unsupported: "Choose regular files. Folders, aliases and links aren’t supported."
                case .tooLarge: "Use up to 50 MB in total and 25 MB per image."
                }
            }
        }

        nonisolated static func load(_ urls: [URL], room: Int) throws -> [Attachment] {
            var bytes = room
            return try urls.map { url in
                guard url.isFileURL else { throw FileProblem.unsupported }
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                let values = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .isAliasFileKey, .fileSizeKey])
                guard values.isRegularFile == true, values.isSymbolicLink != true, values.isAliasFile != true
                else { throw FileProblem.unsupported }
                guard let count = values.fileSize, count <= bytes else { throw FileProblem.tooLarge }
                let file = try FileHandle(forReadingFrom: url)
                defer { try? file.close() }
                let data = try file.read(upToCount: bytes + 1) ?? Data()
                let item = Attachment(name: url.lastPathComponent, data: data)
                guard data.count == count, !item.isTooLarge else { throw FileProblem.tooLarge }
                bytes -= data.count
                return item
            }
        }
    }

    struct MacIntakeView: View {
        let model: AppModel
        let gateway: String
        @Bindable var intake: MacIntake
        let screen: ScreenContext
        let showMain: () -> Void
        @State private var target: String = ""

        var body: some View {
            VStack(alignment: .leading, spacing: 15) {
                Text("From My Mac").desktopType(.title)
                Text("Bring a selection, screenshot or file into a conversation. Nothing is sent until you press Send in the chat.")
                    .desktopType(.body).foregroundStyle(Theme.secondaryInk).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Button("Choose Files", systemImage: "folder") { pick() }
                    Button("Paste", systemImage: "doc.on.clipboard") { intake.read(.general) }
                    Button("Capture Area", systemImage: "viewfinder") { Task { await screen.add(.area) } }
                }.buttonStyle(DesktopPillStyle(tone: .soft)).disabled(intake.busy || screen.status == .grabbing)
                ScrollView {
                    VStack(alignment: .leading, spacing: 10) {
                        ZStack(alignment: .topLeading) {
                            if intake.text.isEmpty {
                                Text("Add a note or paste a selection").foregroundStyle(.secondary)
                                    .padding(.horizontal, 15).padding(.vertical, 10).allowsHitTesting(false)
                            }
                            TextEditor(text: $intake.text).scrollContentBackground(.hidden)
                                .textInputTint().padding(10)
                        }.desktopType(.body).zoomedFrame(height: 148)
                            .desktopLayer(.inset, in: RoundedRectangle(cornerRadius: DesktopTokens.radius))
                        if intake.busy { ProgressView("Reading files…").controlSize(.small) }
                        ScreenContextStatus(screen: screen)
                        if !screen.clips.isEmpty { ScreenClipChips(screen: screen) }
                        ForEach(intake.files) { file in
                            HStack(spacing: 10) {
                                Image(systemName: file.kind == .image ? "photo" : "doc")
                                Text(verbatim: file.name).lineLimit(1).truncationMode(.middle)
                                Spacer()
                                Text(verbatim: ByteCountFormatter.string(fromByteCount: Int64(file.data.count), countStyle: .file))
                                    .desktopType(.caption)
                                Button("Remove \(file.name)", systemImage: "xmark") { intake.files.removeAll { $0.id == file.id } }
                                    .labelStyle(.iconOnly).buttonStyle(DesktopIconButtonStyle(side: 25))
                            }
                        }
                        if let issue = intake.issue { DesktopNotice(text: Text(verbatim: issue)) }
                        Text("In Finder or another app, select files or text and choose Services → Add to Usual Bot Draft.")
                            .desktopType(.caption).foregroundStyle(Theme.secondaryInk)
                    }.padding(2).frame(maxWidth: .infinity, alignment: .leading)
                }.thinScroller()
                Divider()
                HStack {
                    destination
                    Spacer()
                    Button("Clear") { intake.clear(); screen.clear() }.buttonStyle(DesktopPillStyle())
                    Button("Add to Draft") { insert() }
                        .buttonStyle(DesktopFilledButtonStyle(tone: .primary))
                        .disabled(target.isEmpty || intake.busy || screen.status == .grabbing
                            || (intake.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && intake.files.isEmpty && screen.clips.isEmpty))
                }
            }
            .padding(24)
            .task { if model.sessionRows.isEmpty { await model.sessions.refresh() } }
        }

        private var destination: some View {
            let bots = model.contacts.filter { $0.kind == .agent }
            let rows = model.sessionRows.filter { !$0.isArchived }
            return SettingsPicker("Destination", selection: $target) {
                Text("Choose a chat").tag("")
                ForEach(bots) { bot in
                    Text(verbatim: bot.name).tag(bot.id)
                }
                ForEach(rows) { row in
                    Text(verbatim: "\(row.name.prefix(50)) · \(row.ref.profile)").tag(row.id)
                }
            }
            .labelsHidden()
            .accessibilityLabel("Destination")
            .onChange(of: bots.map(\.id) + rows.map(\.id)) { _, ids in
                if !ids.contains(target) { target = "" }
            }
        }

        private func pick() {
            let panel = NSOpenPanel()
            panel.canChooseFiles = true
            panel.canChooseDirectories = false
            panel.allowsMultipleSelection = true
            panel.resolvesAliases = false
            if panel.runModal() == .OK, model.activeGateway?.id == gateway, model.isSignedIn, !model.lock.isLocked { intake.add(panel.urls) }
        }

        private func insert() {
            let content = ScreenContext.message(intake.text, clips: screen.clips)
            guard content.text.utf8.count <= MacIntake.maxBytes else { intake.issue = "Shorten your note."; return }
            guard model.addMacDraft(text: content.text, files: intake.files + content.pictures, to: target, gateway: gateway) else {
                intake.issue = "Check your destination and file sizes. You can add up to eight files, 50 MB in total."
                return
            }
            intake.clear()
            screen.clear()
            showMain()
        }
    }
#endif
