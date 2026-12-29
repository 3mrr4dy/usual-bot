#if os(macOS)
    import HermesKit
    import SwiftUI

    struct MemoryBrowser: View {
        let model: AppModel
        @State private var botID: Contact.ID?

        var body: some View {
            let bots = model.contacts.filter { $0.kind == .agent }
            let bot = bots.first { $0.id == botID } ?? bots.first { $0.isMainBot } ?? bots.first
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Memory").desktopType(.title)
                    Spacer()
                    if let bot {
                        SettingsPicker("Bot", selection: Binding(get: { bot.id }, set: { botID = $0 })) {
                            ForEach(bots) { item in Text(item.name).tag(item.id) }
                        }
                        .labelsHidden().accessibilityLabel(Text("Bot"))
                    }
                }
                if let bot, let access = model.memoryAccess(for: bot) {
                    MemoryListPanel(access: access, name: bot.name)
                        .id([model.activeGateway?.id ?? "", bot.id, access.profile])
                } else {
                    Spacer()
                    DesktopState(symbol: "icloud.slash", title: Text("Memory is unavailable"),
                        detail: Text("Connect to a Bot on your gateway to read its notes."))
                        .frame(maxWidth: .infinity)
                    Spacer()
                }
            }
            .padding(22)
        }
    }

    private struct MemoryListPanel: View {
        let access: MemoryAccess
        let name: String
        @State private var page: MemoryPage?
        @State private var issue: String?
        @State private var query = ""
        @State private var edit: BotMemory?
        @State private var busy = false
        @State private var pending: PendingBotMemory?

        var body: some View {
            HStack {
                TextField("Search memory", text: $query).textInputTint().formField()
                Button("Refresh", systemImage: "arrow.clockwise") { Task { await refresh() } }
                    .labelStyle(.iconOnly).buttonStyle(DesktopIconButtonStyle(side: 34))
                    .disabled(busy).tip("Refresh", hint: false)
            }
            if let issue {
                DesktopNotice(text: Text(verbatim: issue))
            }
            if let page {
                let results = page.entries.filter { $0.matches(query) }
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        if !page.pending.isEmpty {
                            Text("Pending changes").desktopType(.heading)
                            ForEach(page.pending) { change in
                                Button { pending = change } label: {
                                    Label(change.summary ?? "Review a change", systemImage: "clock")
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }.buttonStyle(DesktopPillStyle(tone: .soft))
                            }
                        }
                        if results.isEmpty {
                            DesktopState(symbol: "text.book.closed", title: Text(query.isEmpty ? "No notes yet" : "No matches"),
                                detail: Text(query.isEmpty ? "Notes that Hermes shares for this Bot appear here." : "Try another search."))
                                .frame(maxWidth: .infinity)
                        }
                        ForEach([false, true], id: \.self) { aboutUser in
                            let rows = results.filter { $0.aboutUser == aboutUser }
                            if !rows.isEmpty {
                                Text(aboutUser ? "About you" : "Notes").desktopType(.heading)
                                ForEach(rows) { row in
                                    Button { edit = row } label: {
                                        HStack(spacing: 12) {
                                            Text(verbatim: row.text).lineLimit(4).naturalTextDirection()
                                                .desktopType(.body).frame(maxWidth: .infinity, alignment: .leading)
                                            Image(systemName: "chevron.forward").desktopType(.caption)
                                        }.padding(14).contentShape(Rectangle())
                                    }
                                    .buttonStyle(.clickable)
                                    .desktopLayer(.inset, in: RoundedRectangle(cornerRadius: DesktopTokens.radius))
                                    .hoverHighlight(in: RoundedRectangle(cornerRadius: DesktopTokens.radius))
                                }
                            }
                        }
                        if let note = page.pendingNote { Text(verbatim: note).desktopType(.caption) }
                        if let service = page.service, !service.isEmpty {
                            Text("Memory provider: \(service)").desktopType(.caption)
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading).padding(1)
                }
                .thinScroller()
                .disabled(busy)
            } else if busy {
                DesktopSkeleton().padding(8)
            }
            Spacer(minLength: 0)
            Color.clear.frame(height: 0)
                .task { await refresh() }
                .sheet(item: $edit, onDismiss: { Task { await refresh() } }) { entry in
                    MemoryEditor(access: access, entry: entry, name: name)
                }
                .sheet(item: $pending, onDismiss: { Task { await refresh() } }) { change in
                    MemoryReview(access: access, change: change, name: name)
                }
        }

        private func refresh() async {
            guard !busy else { return }
            busy = true
            defer { busy = false }
            do { page = try await access.load(); issue = nil }
            catch { if !Task.isCancelled { issue = AppModel.describe(error) } }
        }
    }

    private struct MemoryEditor: View {
        let access: MemoryAccess
        let entry: BotMemory
        let name: String
        @Environment(\.dismiss) private var dismiss
        @State private var text = ""
        @State private var initial: String?
        @State private var problem: String?
        @State private var busy = false
        @State private var confirming = false

        var body: some View {
            SheetForm(title: Text("Memory · \(name)"), cancel: { dismiss() },
                action: SheetAction(title: "Save", isEnabled: initial != nil && text != initial && BotMemory.valid(text),
                    perform: { save(text) }), busy: busy ? "Saving…" : nil,
                extra: {
                    Button("Delete", role: .destructive) { confirming = true }
                        .disabled(initial == nil).buttonStyle(.clickable(.bordered))
                }
            ) {
                Form {
                    if let problem { DesktopNotice(text: Text(verbatim: problem)) }
                    if initial != nil {
                        TextEditor(text: $text).textInputTint().desktopType(.body).scrollContentBackground(.hidden)
                            .zoomedFrame(minHeight: 170).formField(BotMemory.valid(text) ? .normal : .invalid)
                        if !BotMemory.valid(text) {
                            Text("Enter a note without a line containing only §.").desktopType(.detail)
                        }
                    } else if problem == nil { DesktopSkeleton(rows: 2, icon: false) }
                }
            }
            .zoomedFrame(width: 490, height: 435)
            .task {
                do { let full = try await access.read(entry); initial = full; text = full }
                catch { problem = error.localizedDescription }
            }
            .confirmationDialog("Delete this note from \(name)?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Delete", role: .destructive) { save(nil) }
            }
        }

        private func save(_ next: String?) {
            guard let initial, !busy else { return }
            busy = true
            Task {
                defer { busy = false }
                do { try await access.save(entry, seen: initial, replacement: next); dismiss() }
                catch { problem = error.localizedDescription }
            }
        }
    }

    private struct MemoryReview: View {
        let access: MemoryAccess
        let change: PendingBotMemory
        let name: String
        @Environment(\.dismiss) private var dismiss
        @State private var busy = false
        @State private var problem: String?
        var body: some View {
            SheetForm(title: Text("Review memory · \(name)"), cancel: { dismiss() },
                action: SheetAction(title: "Approve", isEnabled: change.stale != true, isDefault: false, perform: { respond(true) }),
                busy: busy ? "Saving…" : nil, extra: {
                    Button("Discard", role: .destructive) { respond(false) }.buttonStyle(.clickable(.bordered))
                }
            ) {
                Form {
                    if let issue = problem { DesktopNotice(text: Text(verbatim: issue)) }
                    if let summary = change.summary { Text(verbatim: summary).desktopType(.heading) }
                    if change.stale == true { Text("The note changed since this was proposed.").foregroundStyle(Theme.danger) }
                    ForEach(Array((change.operations ?? []).enumerated()), id: \.offset) { _, operation in
                        if let before = operation.before { Section("Before") { Text(verbatim: before).textSelection(.enabled) } }
                        if let after = operation.after { Section("After") { Text(verbatim: after).textSelection(.enabled) } }
                    }
                }
            }.zoomedFrame(width: 490, height: 410)
        }
        private func respond(_ allow: Bool) {
            guard !busy else { return }
            busy = true
            Task {
                defer { busy = false }
                do { try await access.respond(to: change, allowing: allow); dismiss() }
                catch { problem = error.localizedDescription }
            }
        }
    }
#endif
