#if os(macOS)
    import AppKit
    import SwiftUI

    /// The quotes in the message box's text field on the Mac: puts one in at the cursor, keeps the
    /// cursor off the inside of one, and says where each is, read from AppKit's own layout of the
    /// text, so its pill is where its words are, however they wrap or whichever way they read.
    @MainActor @Observable final class QuoteField {
        /// Where a quote is drawn, in the field's coordinates: a rectangle a line.
        struct Place: Equatable {
            let mark: InlineQuotes.Mark
            let lines: [CGRect]
            /// The speech bubble's room, at the end the quote reads from.
            let bubble: CGRect
        }

        fileprivate(set) var places: [Place] = []
        /// The quote whose card is open, by its place among them.
        var opened: Int?
        /// Where the cursor last was, and in what text: a quote goes there after you've clicked away.
        @ObservationIgnored fileprivate var caret: (text: String, at: Int)?
        @ObservationIgnored fileprivate weak var anchor: QuoteFieldAnchor.AnchorView?

        private var editor: NSTextView? { anchor?.editor }

        /// Puts quotes in at the cursor, as typing would, so ⌘Z takes them back. `quotes` are ones
        /// `QuoteTokens` holds, so the field knows their tokens.
        func insert(_ quotes: [QuotedMessage], in text: Binding<String>, focus: () -> Void) {
            let before = text.wrappedValue
            // Read first: taking the keyboard selects the whole draft.
            let at = caret.flatMap { $0.text == before ? $0.at : nil } ?? before.utf16.count
            focus()
            Task { @MainActor in
                // AppKit puts its editor over the field a turn or more after focus.
                for _ in 0..<12 {
                    if let editor, editor.string == before, !editor.hasMarkedText() {
                        let words = Self.spaced(quotes, in: before, at: at)
                        guard replace(NSRange(location: at, length: 0), with: words) else { break }
                        await settle(at: at + words.utf16.count)
                        return
                    }
                    try? await Task.sleep(for: .milliseconds(15))
                }
                // No editor, as in a window that isn't yours, or typed in meanwhile: at the end then.
                let now = text.wrappedValue
                let place = now == before ? at : now.utf16.count
                text.wrappedValue = (now as NSString).replacingCharacters(
                    in: NSRange(location: place, length: 0), with: Self.spaced(quotes, in: now, at: place))
            }
        }

        /// The quotes' tokens with a space between them and the words either side.
        static func spaced(_ quotes: [QuotedMessage], in text: String, at: Int) -> String {
            let text = text as NSString
            let blank = CharacterSet.whitespacesAndNewlines
            func isBlank(_ index: Int) -> Bool {
                Unicode.Scalar(text.character(at: index)).map(blank.contains) ?? false
            }
            let lead = at == 0 || isBlank(at - 1) ? "" : " "
            let trail = at < text.length && isBlank(at) ? "" : " "
            return lead + quotes.map(InlineQuotes.token).joined(separator: " ") + trail
        }

        /// AppKit can select the whole draft some turns after the field takes the keyboard: the next
        /// letter would then replace it all.
        private func settle(at caret: Int) async {
            for _ in 0..<8 {
                guard let editor, (editor.string as NSString).length >= caret else { return }
                let length = (editor.string as NSString).length
                if length > 0, editor.selectedRange() == NSRange(location: 0, length: length) {
                    editor.setSelectedRange(NSRange(location: caret, length: 0))
                }
                try? await Task.sleep(for: .milliseconds(15))
            }
        }

        /// Changes the field as typing does, a step of its own to undo. `false` when it isn't being typed in.
        private func replace(_ range: NSRange, with words: String) -> Bool {
            guard let editor, NSMaxRange(range) <= (editor.string as NSString).length else { return false }
            editor.breakUndoCoalescing()
            guard editor.shouldChangeText(in: range, replacementString: words) else { return false }
            editor.replaceCharacters(in: range, with: words)
            editor.didChangeText()
            editor.breakUndoCoalescing()
            editor.setSelectedRange(NSRange(location: range.location + words.utf16.count, length: 0))
            return true
        }

        /// Backspace or Delete beside a quote: it's selected, so the key takes all of it, and undo
        /// brings it back whole.
        func selectBeside(forward: Bool) {
            guard let editor, !editor.hasMarkedText(), editor.selectedRange().length == 0 else { return }
            let at = editor.selectedRange().location
            let beside = marks(in: editor).first { (forward ? $0.range.location : NSMaxRange($0.range)) == at }
            if let beside { editor.setSelectedRange(beside.range) }
        }

        /// Opens the card of the quote the cursor is beside, over the space after it too.
        func openAtCaret() -> Bool {
            guard let editor else { return false }
            let at = editor.selectedRange().location
            let index = places.lastIndex { place in
                let range = place.mark.range
                return range.location <= at && at <= NSMaxRange(range) + 1
            }
            guard let index else { return false }
            opened = index
            return true
        }

        /// Takes a quote out, with the space it came with.
        func remove(_ mark: InlineQuotes.Mark, in text: Binding<String>) {
            opened = nil
            let value = text.wrappedValue as NSString
            var range = mark.range
            guard NSMaxRange(range) <= value.length else { return }
            let after = NSRange(location: NSMaxRange(range), length: 1)
            if NSMaxRange(after) <= value.length, value.substring(with: after) == " " {
                range.length += 1
            }
            if editor?.string != text.wrappedValue || !replace(range, with: "") {
                text.wrappedValue = value.replacingCharacters(in: range, with: "")
            }
        }

        fileprivate func marks(in editor: NSTextView) -> [InlineQuotes.Mark] {
            InlineQuotes.marks(in: editor.string, quotes: anchor?.quotes ?? [])
        }
    }

    /// Behind the field, as large as it: finds the field, and its editor while you type in it.
    struct QuoteFieldAnchor: NSViewRepresentable {
        let field: QuoteField
        /// The field's text, so a change measures again.
        let text: String
        let quotes: [QuotedMessage]

        func makeNSView(context: Context) -> AnchorView {
            let view = AnchorView()
            view.field = field
            field.anchor = view
            return view
        }

        func updateNSView(_ view: AnchorView, context: Context) {
            view.quotes = quotes
            view.updateSoon()
        }

        final class AnchorView: NSView {
            weak var field: QuoteField?
            var quotes: [QuotedMessage] = []
            private var responder: NSKeyValueObservation?
            private weak var watched: NSTextView?
            private var last = NSRange()
            private var isSettling = false

            override var isFlipped: Bool { true }

            /// Clicks are the field's.
            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                responder = window?.observe(\.firstResponder) { [weak self] _, _ in
                    // The editor is over the field only once focus has finished moving.
                    Task { @MainActor in self?.update() }
                }
                updateSoon()
            }

            override func setFrameSize(_ size: NSSize) {
                super.setFrameSize(size)
                updateSoon()
            }

            /// The window's one editor, while it's over this field.
            var editor: NSTextView? {
                guard let editor = window?.firstResponder as? NSTextView, editor.isFieldEditor,
                    let clip = editor.superview as? NSClipView,
                    clip.convert(clip.bounds, to: nil).intersects(convert(bounds, to: nil))
                else { return nil }
                return editor
            }

            /// Later: this can run while SwiftUI updates the view, which mustn't change what it watches.
            func updateSoon() {
                Task { @MainActor [weak self] in self?.update() }
            }

            private func update() {
                watch(editor)
                measure()
            }

            private func watch(_ editor: NSTextView?) {
                guard editor !== watched else { return }
                let center = NotificationCenter.default
                // By name: AppKit has observers of its own on a view.
                center.removeObserver(self, name: NSTextView.didChangeSelectionNotification, object: nil)
                center.removeObserver(self, name: NSView.boundsDidChangeNotification, object: nil)
                watched = editor
                guard let editor, let clip = editor.superview as? NSClipView else { return }
                last = editor.selectedRange()
                clip.postsBoundsChangedNotifications = true
                center.addObserver(
                    self, selector: #selector(selectionChanged), name: NSTextView.didChangeSelectionNotification,
                    object: editor)
                center.addObserver(
                    self, selector: #selector(moved), name: NSView.boundsDidChangeNotification, object: clip)
            }

            @objc private func moved(_ notification: Notification) { measure() }

            @objc private func selectionChanged(_ notification: Notification) {
                guard !isSettling, let field, let editor, editor === watched, !editor.hasMarkedText() else { return }
                let now = editor.selectedRange()
                let next = InlineQuotes.offTokens(now, from: last, tokens: field.marks(in: editor).map(\.range))
                last = next
                if next != now {
                    isSettling = true
                    editor.setSelectedRange(next)
                    isSettling = false
                }
                field.caret = (editor.string, NSMaxRange(next))
            }

            private func measure() {
                guard let field else { return }
                let places = quotes.contains(where: \.isPlaced) ? measured() : []
                if field.places != places { field.places = places }
                if let opened = field.opened, !places.indices.contains(opened) { field.opened = nil }
            }

            private func measured() -> [QuoteField.Place] {
                if let editor {
                    // Never `layoutManager` while TextKit 2 is on: that switches it for good.
                    guard let manager = editor.textLayoutManager else { return [] }
                    let origin = editor.textContainerOrigin
                    return places(in: editor.string, manager: manager) {
                        self.convert($0.offsetBy(dx: origin.x, dy: origin.y), from: editor)
                    }
                }
                // Not being typed in, the field draws its own words: laid out again as it does.
                guard let shown = MacTextField.field(over: self), let cell = shown.cell else { return [] }
                let box = cell.drawingRect(forBounds: shown.bounds)
                let content = NSTextContentStorage()
                let manager = NSTextLayoutManager()
                manager.resolvesNaturalAlignmentWithBaseWritingDirection = true
                let container = NSTextContainer(size: CGSize(width: box.width, height: 0))
                // What a field's cell keeps either side of its words.
                container.lineFragmentPadding = 2
                manager.textContainer = container
                content.addTextLayoutManager(manager)
                content.attributedString = shown.attributedStringValue
                return places(in: shown.stringValue, manager: manager) {
                    self.convert($0.offsetBy(dx: box.minX, dy: box.minY), from: shown)
                }
            }

            private func places(
                in text: String, manager: NSTextLayoutManager, convert: (CGRect) -> CGRect
            ) -> [QuoteField.Place] {
                manager.ensureLayout(for: manager.documentRange)
                // Scrolled past the field's edge, it isn't in sight.
                let shown = bounds.insetBy(dx: 0, dy: -2)
                func lines(_ range: NSRange) -> [CGRect] {
                    guard let start = manager.location(manager.documentRange.location, offsetBy: range.location),
                        let end = manager.location(start, offsetBy: range.length),
                        let range = NSTextRange(location: start, end: end)
                    else { return [] }
                    var rects: [CGRect] = []
                    manager.enumerateTextSegments(in: range, type: .standard, options: []) { _, rect, _, _ in
                        if rect.width > 0 { rects.append(convert(rect)) }
                        return true
                    }
                    return rects.filter { shown.contains(CGPoint(x: shown.midX, y: $0.midY)) }
                }
                return InlineQuotes.marks(in: text, quotes: quotes).map { mark in
                    // Past the isolate, which has no width.
                    let slot = NSRange(location: mark.range.location + 1, length: InlineQuotes.slot.utf16.count)
                    return QuoteField.Place(mark: mark, lines: lines(mark.range), bubble: lines(slot).first ?? .zero)
                }
            }
        }
    }

    extension View {
        /// The message box's quotes: their pills over the field's words, and the card a press opens.
        func quotePills(
            _ field: QuoteField, text: Binding<String>, quotes: [QuotedMessage], focus: @escaping () -> Void
        ) -> some View {
            background(
                QuoteFieldAnchor(field: field, text: text.wrappedValue, quotes: quotes).accessibilityHidden(true)
            )
            .overlay(alignment: .topLeading) {
                if !field.places.isEmpty { QuotePills(field: field, text: text, focus: focus) }
            }
        }
    }

    /// Over the words, not behind them: a tint this faint doesn't change their ink, and a pill takes
    /// its own clicks.
    private struct QuotePills: View {
        @Bindable var field: QuoteField
        @Binding var text: String
        let focus: () -> Void

        var body: some View {
            ZStack(alignment: .topLeading) {
                Color.clear.allowsHitTesting(false)
                ForEach(Array(field.places.enumerated()), id: \.offset) { index, place in
                    // A quote is one line; a box narrower than its few words breaks it.
                    ForEach(Array(place.lines.enumerated()), id: \.offset) { line, rect in
                        pill(place, at: index, isFirst: line == 0, rect: rect)
                    }
                }
            }
            // The places count from the left, whichever way the app reads.
            .environment(\.layoutDirection, .leftToRight)
        }

        private func pill(_ place: QuoteField.Place, at index: Int, isFirst: Bool, rect: CGRect) -> some View {
            Button {
                field.opened = index
            } label: {
                Color.clear
                    .overlay(alignment: .topLeading) {
                        if isFirst {
                            Image(systemName: "ellipsis.bubble")
                                .resizable()
                                .scaledToFit()
                                .fontWeight(.regular)
                                .foregroundStyle(Theme.secondaryInk)
                                .frame(width: place.bubble.width * 0.72, height: place.bubble.width * 0.72)
                                .position(x: place.bubble.midX - rect.minX, y: rect.height / 2)
                        }
                    }
            }
            .buttonStyle(QuotePillStyle(isOpen: field.opened == index))
            .pointerStyle(.link)
            .frame(width: rect.width, height: rect.height)
            .clientPopover(isPresented: isOpen(index, isFirst: isFirst), arrowEdge: .top) {
                QuoteCard(quote: place.mark.quote) {
                    field.remove(place.mark, in: $text)
                    focus()
                }
            }
            .accessibilityHidden(!isFirst)
            .accessibilityLabel(Text("Quote from \(place.mark.quote.author)"))
            .accessibilityValue(Text(InlineQuotes.label(of: place.mark.quote)))
            .accessibilityHint(Text("Shows all of it"))
            .offset(x: rect.minX, y: rect.minY)
        }

        private func isOpen(_ index: Int, isFirst: Bool) -> Binding<Bool> {
            Binding(
                get: { isFirst && field.opened == index },
                set: { shows in
                    guard !shows, field.opened == index else { return }
                    field.opened = nil
                    focus()
                })
        }
    }

    /// A soft round tint in the line, a step darker under the pointer and pressed. No edge at rest:
    /// it's part of the sentence, not a card on it.
    private struct QuotePillStyle: ButtonStyle {
        let isOpen: Bool
        @State private var isOver = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        func makeBody(configuration: Configuration) -> some View {
            let tint = isOpen || configuration.isPressed ? 0.13 : isOver ? 0.09 : 0.06
            configuration.label
                .background(Theme.ink.opacity(tint), in: Capsule())
                .overlay { Capsule().strokeBorder(Theme.ink.opacity(isOpen ? 0.14 : 0), lineWidth: 1) }
                .contentShape(Capsule())
                .onHover { isOver = $0 }
                .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: tint)
        }
    }

    /// All of a quote, as it will go.
    private struct QuoteCard: View {
        let quote: QuotedMessage
        let remove: () -> Void
        @State private var height: CGFloat = 0

        var body: some View {
            VStack(alignment: .leading, spacing: 6) {
                ScrollView {
                    Text(quote.lines.joined(separator: "\n"))
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.ink)
                        .textSelection(.enabled)
                        .naturalTextDirection()
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.size.height
                        } action: {
                            height = $0
                        }
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(height: min(height, 240))
                HStack {
                    Text(quote.author)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                    Spacer(minLength: 12)
                    Button("Remove", action: remove)
                        .buttonStyle(.clickable)
                        .foregroundStyle(Theme.ink)
                }
                .scaledFont(size: 12, weight: .medium)
            }
            .padding(14)
            .frame(width: 320)
        }
    }
#endif
