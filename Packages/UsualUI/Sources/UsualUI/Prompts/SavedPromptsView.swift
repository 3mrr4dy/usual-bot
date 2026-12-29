#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// Saved Prompts away from a message box, as in the workspace launcher. Choosing one puts it after
    /// what's typed in `chat`; without a chat it's copied, and the page says so.
    public struct SavedPromptsView: View {
        private let model: AppModel
        private let chat: Contact.ID?
        private let close: (() -> Void)?
        @Environment(\.isPresented) private var isPresented
        @Environment(\.dismiss) private var dismiss

        /// - Parameters:
        ///   - chat: whose message box a prompt goes in.
        ///   - close: called once one is chosen, and by Esc. Without it a sheet closes itself, and a
        ///     page stays as it is.
        public init(model: AppModel, chat: Contact.ID? = nil, close: (() -> Void)? = nil) {
            self.model = model
            self.chat = chat
            self.close = close
        }

        public var body: some View {
            if let library = model.savedPrompts {
                SavedPromptsPanel(
                    library: library, draft: chat.map { model.drafts[$0] } ?? "", copies: chat == nil,
                    insert: { choose($0, from: library) }, close: closing
                )
                // Another gateway's start over: a prompt half written for one isn't the other's.
                .id(library.id)
            } else {
                DesktopState(
                    symbol: "bookmark", title: Text("Saved Prompts"),
                    detail: Text("Sign in to a gateway to use its saved prompts."))
            }
        }

        private var closing: (() -> Void)? {
            if let close { return close }
            // Only what was presented: `dismiss` on a window's own page would close the window.
            return isPresented ? { dismiss() } : nil
        }

        /// Whether it went where it was meant to.
        private func choose(_ words: String, from library: SavedPromptLibrary) -> Bool {
            guard model.savedPrompts?.id == library.id else { return false }
            if let chat { return model.addToDraft(words, in: chat) }
            NSPasteboard.general.clearContents()
            return NSPasteboard.general.setString(words, forType: .string)
        }
    }

    /// The editor alone, for keeping words from elsewhere as a prompt: a message, a selection, or what
    /// a Service was given. Nothing is saved until you press Save.
    public struct SavePromptView: View {
        private let model: AppModel
        private let text: String
        private let close: () -> Void
        @State private var library: SavedPromptLibrary?

        public init(model: AppModel, text: String, close: @escaping () -> Void) {
            self.model = model
            self.text = text
            self.close = close
            _library = State(initialValue: model.savedPrompts)
        }

        public var body: some View {
            Group {
                if let library {
                    PromptEditor(library: library, prompt: nil, text: text, done: { _ in close() })
                }
            }
            .zoomedFrame(width: 480)
            .desktopSheet()
            .keepsWindowZoom()
            // It was for the gateway you were on.
            .onChange(of: model.savedPrompts?.id, initial: true) { _, id in
                if id == nil || id != library?.id { close() }
            }
        }
    }

    /// Finds, makes and changes saved prompts, and hands the one you choose to `insert`: ↑ and ↓ go
    /// through them, Return chooses, ⌘E edits. Nothing here sends.
    struct SavedPromptsPanel: View {
        let library: SavedPromptLibrary
        /// What's typed in the message box, to save as a prompt.
        let draft: String
        /// Choosing copies, as there's no message box to put it in.
        var copies = false
        /// Puts the words where they go; `false` when they couldn't.
        let insert: (String) -> Bool
        /// `nil` on a page of its own, which has nothing to close.
        let close: (() -> Void)?

        private enum Page {
            case list
            case editor(SavedPrompt?, text: String)
            case blanks(SavedPrompt)
        }

        @State private var page = Page.list
        @State private var query = ""
        @State private var highlighted: String?
        @State private var problem: String?

        var body: some View {
            Group {
                switch page {
                case .list:
                    PromptList(
                        library: library, draft: draft, copies: copies, query: $query, highlighted: $highlighted,
                        problem: $problem, choose: choose, edit: { page = .editor($0, text: $0.text) },
                        create: { page = .editor(nil, text: $0) }, close: close)
                case .editor(let prompt, let text):
                    PromptEditor(library: library, prompt: prompt, text: text) { saved in
                        if let saved {
                            query = ""
                            highlighted = saved.id
                        }
                        page = .list
                    }
                case .blanks(let prompt):
                    PromptBlanksForm(
                        prompt: prompt, copies: copies, insert: { put($0, of: prompt) }, back: { page = .list })
                }
            }
            .frame(maxWidth: .infinity)
        }

        private func choose(_ prompt: SavedPrompt) {
            if PromptBlanks.names(in: prompt.text).isEmpty {
                put(prompt.text, of: prompt)
            } else {
                page = .blanks(prompt)
            }
        }

        private func put(_ words: String, of prompt: SavedPrompt) {
            guard insert(words) else {
                problem = String(localized: "That chat isn't open any more, so the prompt wasn't added.")
                page = .list
                return
            }
            library.used(prompt.id)
            if copies { announce(String(localized: "Prompt copied")) }
            page = .list
            close?()
        }
    }

    @MainActor private func announce(_ words: String) {
        AccessibilityNotification.Announcement(words).post()
    }

    // MARK: - The list

    private struct PromptList: View {
        let library: SavedPromptLibrary
        let draft: String
        let copies: Bool
        @Binding var query: String
        @Binding var highlighted: String?
        @Binding var problem: String?
        let choose: (SavedPrompt) -> Void
        let edit: (SavedPrompt) -> Void
        let create: (String) -> Void
        let close: (() -> Void)?
        @FocusState private var searches: Bool
        @Zoomed private var listHeight: CGFloat = 400

        private enum Row: Identifiable {
            case prompt(SavedPrompt)
            case saveDraft
            case new

            var id: String {
                switch self {
                case .prompt(let prompt): prompt.id
                case .saveDraft: "save-draft"
                case .new: "new"
                }
            }
        }

        var body: some View {
            let found = SavedPrompt.matching(library.prompts, query)
            let rows = rows(found)
            let current = rows.first { $0.id == highlighted } ?? rows.first
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    search(rows, current: current)
                    if let close {
                        Button("Close", systemImage: "xmark", action: { if !TypingFocus.isComposing { close() } })
                            .labelStyle(.iconOnly)
                            .buttonStyle(DesktopIconButtonStyle(side: 28))
                            .keyboardShortcut(.cancelAction)
                            .tip("Close", shortcut: TipShortcut(verbatim: "Esc"), hint: false)
                    }
                }
                .padding(.leading, 18)
                .padding(.trailing, 12)
                .zoomedFrame(height: 52)
                DesktopRule()
                if let problem {
                    DesktopNotice(text: Text(verbatim: problem)) { self.problem = nil }
                        .padding([.horizontal, .top], 8)
                }
                if found.isEmpty {
                    Text(
                        library.prompts.isEmpty
                            ? LocalizedStringKey(
                                "Save instructions you use often, then insert them here. They stay on this Mac.")
                            : LocalizedStringKey("No saved prompts match. Try other words.")
                    )
                    .desktopType(.detail)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, 18)
                    .padding(.top, 24)
                    .padding(.bottom, 16)
                }
                list(rows, current: current)
            }
            .onAppear { searches = true }
            .onChange(of: query) {
                highlighted = nil
                problem = nil
            }
        }

        private func rows(_ found: [SavedPrompt]) -> [Row] {
            let blank = draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            return found.map(Row.prompt) + (blank ? [] : [.saveDraft]) + [.new]
        }

        private func search(_ rows: [Row], current: Row?) -> some View {
            TextField("Search saved prompts", text: $query)
                .textFieldStyle(.plain)
                .textInputTint()
                .macPlaceholderInk()
                .scaledFont(size: 15)
                .naturalTextDirection()
                .focused($searches)
                // A Return still held from what opened this chooses nothing: only a new press does.
                .onKeyPress(.return, phases: [.down, .repeat]) { press in
                    guard !TypingFocus.isComposing else { return .ignored }
                    if press.phase == .down, let current { run(current) }
                    return .handled
                }
                .onKeyPress(.downArrow) { move(1, in: rows, from: current) }
                .onKeyPress(.upArrow) { move(-1, in: rows, from: current) }
                .onKeyPress(keys: [KeyEquivalent("e")], phases: .down) { press in
                    guard press.modifiers == .command, case .prompt(let prompt) = current else { return .ignored }
                    edit(prompt)
                    return .handled
                }
        }

        private func list(_ rows: [Row], current: Row?) -> some View {
            ScrollViewReader { scroller in
                ScrollView {
                    VStack(spacing: 2) {
                        ForEach(rows) { row in
                            PromptRow(
                                title: title(row), detail: detail(row), icon: icon(row),
                                isHighlighted: row.id == current?.id, hint: hint(row), choose: { run(row) },
                                edit: editing(row)
                            )
                            .id(row.id)
                        }
                    }
                    .padding(8)
                }
                .thinScroller()
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: listHeight)
                .fixedSize(horizontal: false, vertical: true)
                .onChange(of: current?.id) { _, id in if let id { scroller.scrollTo(id) } }
            }
        }

        private func title(_ row: Row) -> String {
            switch row {
            case .prompt(let prompt): prompt.displayTitle
            case .saveDraft: String(localized: "Save Current Message")
            case .new: String(localized: "New Prompt")
            }
        }

        private func detail(_ row: Row) -> String {
            switch row {
            // Without a title the row already starts with the text.
            case .prompt(let prompt): prompt.title.isEmpty ? "" : Self.preview(prompt.text)
            case .saveDraft: Self.preview(draft)
            case .new: ""
            }
        }

        private func icon(_ row: Row) -> String {
            switch row {
            case .prompt: "bookmark"
            case .saveDraft: "square.and.arrow.down"
            case .new: "plus"
            }
        }

        private func hint(_ row: Row) -> LocalizedStringKey {
            guard case .prompt = row else { return "Opens the prompt to name and save" }
            return copies ? "Copies the prompt" : "Puts the prompt in your message"
        }

        private func editing(_ row: Row) -> (() -> Void)? {
            guard case .prompt(let prompt) = row else { return nil }
            return { edit(prompt) }
        }

        /// One line's worth, so a long prompt isn't laid out whole for its row.
        private static func preview(_ text: String) -> String {
            text.prefix(200).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        }

        private func run(_ row: Row) {
            switch row {
            case .prompt(let prompt): choose(prompt)
            case .saveDraft: create(draft)
            case .new: create("")
            }
        }

        private func move(_ step: Int, in rows: [Row], from current: Row?) -> KeyPress.Result {
            guard !TypingFocus.isComposing, let at = rows.firstIndex(where: { $0.id == current?.id }) else {
                return .ignored
            }
            highlighted = rows[(at + step + rows.count) % rows.count].id
            return .handled
        }
    }

    private struct PromptRow: View {
        let title: String
        let detail: String
        let icon: String
        let isHighlighted: Bool
        let hint: LocalizedStringKey
        let choose: () -> Void
        let edit: (() -> Void)?
        @State private var isHovered = false
        @Zoomed private var radius: CGFloat = 12

        var body: some View {
            HStack(spacing: 4) {
                Button(action: choose) {
                    HStack(spacing: 12) {
                        Image(systemName: icon)
                            .zoomedFont(size: 15)
                            .foregroundStyle(Theme.secondaryInk)
                            .zoomedFrame(width: 32, height: 32)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: title)
                                .scaledFont(size: 14, weight: .medium)
                                .foregroundStyle(Theme.ink)
                            if !detail.isEmpty {
                                Text(verbatim: detail)
                                    .scaledFont(size: 12.5)
                                    .foregroundStyle(Theme.secondaryInk)
                            }
                        }
                        .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.clickable)
                .accessibilityHint(Text(hint))
                .accessibilityAddTraits(isHighlighted ? .isSelected : [])
                if let edit {
                    Button("Edit", systemImage: "pencil", action: edit)
                        .labelStyle(.iconOnly)
                        .buttonStyle(DesktopIconButtonStyle(side: 28))
                        // Always there for VoiceOver and the keyboard; drawn where you're looking.
                        .opacity(isHighlighted || isHovered ? 1 : 0)
                        .tip("Edit", shortcut: isHighlighted ? TipShortcut("e") : nil, hint: false)
                        .accessibilityLabel(Text("Edit \(title)"))
                }
            }
            .padding(.horizontal, 10)
            .zoomedFrame(height: 50)
            .background(
                isHighlighted ? Theme.selection : Theme.ink.opacity(isHovered ? 0.04 : 0),
                in: RoundedRectangle(cornerRadius: radius)
            )
            .onHover { isHovered = $0 }
        }
    }

    // MARK: - The editor

    /// Writes a new prompt, or changes or deletes one. `done` gets what was saved; `nil` when nothing was.
    struct PromptEditor: View {
        let library: SavedPromptLibrary
        /// The one being changed; `nil` makes a new one.
        let prompt: SavedPrompt?
        private let start: String
        private let done: (SavedPrompt?) -> Void
        @State private var text: String
        @State private var title: String
        @State private var failed = false
        @State private var asksToDiscard = false
        @State private var asksToDelete = false
        @FocusState private var writes: Bool

        init(
            library: SavedPromptLibrary, prompt: SavedPrompt?, text: String, done: @escaping (SavedPrompt?) -> Void
        ) {
            self.library = library
            self.prompt = prompt
            start = text
            self.done = done
            _text = State(initialValue: text)
            _title = State(initialValue: prompt?.title ?? "")
        }

        private var isBlank: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        private var hasChanges: Bool { text != start || title != (prompt?.title ?? "") }

        var body: some View {
            VStack(alignment: .leading, spacing: 14) {
                Text(prompt == nil ? "New Prompt" : "Edit Prompt")
                    .desktopType(.title)
                    .accessibilityAddTraits(.isHeader)
                VStack(alignment: .leading, spacing: 6) {
                    Text("Prompt").desktopType(.label).accessibilityHidden(true)
                    words
                    hint.desktopType(.detail).fixedSize(horizontal: false, vertical: true)
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Name (optional)").desktopType(.label).accessibilityHidden(true)
                    TextField(text: $title, prompt: Text(verbatim: standIn)) { Text("Name (optional)") }
                        .textInputTint()
                        .labelsHidden()
                        .naturalTextDirection()
                        .formField()
                }
                if failed {
                    DesktopNotice(
                        text: Text("Usual Bot couldn't save the prompt. Copy it so it isn't lost, then try again."))
                }
                HStack(spacing: 8) {
                    if prompt != nil {
                        Button("Delete", role: .destructive) { asksToDelete = true }
                            .buttonStyle(DesktopFilledButtonStyle(tone: .soft))
                    }
                    Spacer(minLength: 0)
                    Button("Cancel", action: cancel)
                        .buttonStyle(DesktopFilledButtonStyle(tone: .soft))
                        .keyboardShortcut(.cancelAction)
                    Button("Save", action: save)
                        .buttonStyle(DesktopFilledButtonStyle(tone: .primary))
                        .keyboardShortcut(.return, modifiers: .command)
                        .disabled(isBlank)
                        .tip("Save", shortcut: TipShortcut(verbatim: "⌘↵"), hint: false)
                }
            }
            .padding(20)
            .onAppear { writes = true }
            // Esc asks first, where a sheet would just close.
            .interactiveDismissDisabled(hasChanges)
            .confirmationDialog("Discard your changes?", isPresented: $asksToDiscard, titleVisibility: .visible) {
                Button("Discard", role: .destructive) { done(nil) }
                Button("Keep Editing", role: .cancel) {}
            } message: {
                Text("What you changed in this prompt isn't saved.")
            }
            .confirmationDialog("Delete this prompt?", isPresented: $asksToDelete, titleVisibility: .visible) {
                Button("Delete", role: .destructive, action: delete)
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("It's deleted from this Mac and can't be brought back.")
            }
        }

        private var words: some View {
            let shape = RoundedRectangle(cornerRadius: DesktopFormControls.fieldRadius, style: .continuous)
            return TextEditor(text: $text)
                .textInputTint()
                .scrollContentBackground(.hidden)
                .scaledFont(size: 14)
                .naturalTextDirection()
                .focused($writes)
                .padding(.horizontal, 9)
                .padding(.vertical, 10)
                .zoomedFrame(height: 160)
                .background(DesktopFormControls.field, in: shape)
                .overlay {
                    shape.strokeBorder(DesktopFormControls.fieldEdge, lineWidth: 1)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
                .controlFocusRing(writes, in: shape)
                .accessibilityLabel(Text("Prompt"))
        }

        private var hint: Text {
            let names = PromptBlanks.names(in: text)
            return names.isEmpty
                ? Text("For a part that changes each time, type a name like {{domain}}.")
                : Text("Asks before inserting: \(names.formatted(.list(type: .and)))")
        }

        private var standIn: String {
            let line = SavedPrompt.firstLine(of: text)
            return line.isEmpty ? String(localized: "The first line is used") : String(line.prefix(80))
        }

        private func cancel() {
            // Esc while an input method is composing ends only the composing.
            guard !TypingFocus.isComposing else { return }
            if hasChanges { asksToDiscard = true } else { done(nil) }
        }

        private func save() {
            guard !isBlank, !TypingFocus.isComposing else { return }
            guard let saved = library.save(prompt?.id, title: title, text: text) else {
                failed = true
                return
            }
            announce(String(localized: "Prompt saved"))
            done(saved)
        }

        private func delete() {
            guard let prompt, library.remove(prompt.id) else {
                failed = true
                return
            }
            announce(String(localized: "Prompt deleted"))
            done(nil)
        }
    }

    // MARK: - Filling in

    /// Asks for each part of a prompt that changes, and shows the whole as it will read.
    private struct PromptBlanksForm: View {
        let prompt: SavedPrompt
        let copies: Bool
        let insert: (String) -> Void
        let back: () -> Void
        private let names: [String]
        @State private var values: [String: String] = [:]
        @FocusState private var field: String?
        @Zoomed private var formHeight: CGFloat = 380

        init(prompt: SavedPrompt, copies: Bool, insert: @escaping (String) -> Void, back: @escaping () -> Void) {
            self.prompt = prompt
            self.copies = copies
            self.insert = insert
            self.back = back
            names = PromptBlanks.names(in: prompt.text)
        }

        private func isEmpty(_ name: String) -> Bool {
            (values[name] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }

        private var isReady: Bool { !names.contains(where: isEmpty) }

        var body: some View {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Fill In Prompt").desktopType(.title).accessibilityAddTraits(.isHeader)
                    Text(verbatim: prompt.displayTitle).desktopType(.detail).lineLimit(1)
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(names, id: \.self) { name in blank(name) }
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Preview").desktopType(.label)
                            Text(preview)
                                .desktopType(.body)
                                .naturalTextDirection()
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(12)
                                .desktopLayer(.inset, in: RoundedRectangle(cornerRadius: DesktopTokens.radius))
                        }
                    }
                    // Room for the fields' focus rings, which the scroll view would cut.
                    .padding(3)
                }
                .thinScroller()
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: formHeight)
                .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Button(copies ? "Copy as Written" : "Insert as Written") { insert(prompt.text) }
                        .buttonStyle(DesktopFilledButtonStyle(tone: .soft))
                    Spacer(minLength: 0)
                    Button("Back") { if !TypingFocus.isComposing { back() } }
                        .buttonStyle(DesktopFilledButtonStyle(tone: .soft))
                        .keyboardShortcut(.cancelAction)
                    Button(copies ? "Copy" : "Insert", action: finish)
                        .buttonStyle(DesktopFilledButtonStyle(tone: .primary))
                        .disabled(!isReady)
                }
            }
            .padding(20)
            .onAppear { field = names.first }
        }

        private func blank(_ name: String) -> some View {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: name).desktopType(.label).accessibilityHidden(true)
                TextField(text: Binding(get: { values[name] ?? "" }, set: { values[name] = $0 })) {
                    Text(verbatim: name)
                }
                .textInputTint()
                .labelsHidden()
                .naturalTextDirection()
                .focused($field, equals: name)
                .onKeyPress(.return, phases: [.down, .repeat]) { press in
                    guard !TypingFocus.isComposing else { return .ignored }
                    if press.phase == .down { next(after: name) }
                    return .handled
                }
                .formField()
            }
        }

        /// Return goes to the next empty field, from the start again after the last; with none empty
        /// it puts the prompt in.
        private func next(after name: String) {
            guard let at = names.firstIndex(of: name) else { return }
            let order = names[(at + 1)...] + names[...at]
            if let empty = order.first(where: isEmpty) { field = empty } else { finish() }
        }

        private func finish() {
            guard isReady else { return }
            insert(PromptBlanks.fill(prompt.text, with: values))
        }

        private var preview: AttributedString {
            var whole = AttributedString()
            for part in PromptBlanks.parts(of: prompt.text) {
                switch part {
                case .text(let text): whole += AttributedString(text)
                case .blank(let name, let written):
                    let value = values[name] ?? ""
                    var piece = AttributedString(value.isEmpty ? written : value)
                    piece.backgroundColor = Theme.selection
                    whole += piece
                }
            }
            return whole
        }
    }
#endif
