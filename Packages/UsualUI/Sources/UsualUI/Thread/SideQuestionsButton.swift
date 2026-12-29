#if os(macOS)
    import HermesKit
    import SwiftUI

    /// Mac: the chat's side questions (`/btw`), all behind one round button in the message box, there
    /// only while there are any. It spins while one waits, and marks a new answer or a failure until
    /// you've looked. The popover holds each question with its answer, which stay out of the
    /// conversation.
    struct SideQuestionsButton: View {
        let thread: ChatThread
        let chatID: Contact.ID
        @State private var isOpen = false
        @Environment(\.composerButtonSize) private var size

        private var questions: [SideQuestion] { thread.sideQuestions }
        private var unread: [SideQuestion] { SideQuestionsRead.shared.unread(questions, in: chatID) }
        private var isWaiting: Bool { questions.contains { $0.answer == .waiting } }

        var body: some View {
            let unread = unread
            let failed = unread.contains(where: \.hasFailed)
            Button {
                isOpen.toggle()
            } label: {
                ComposerGlyph(systemImage: "bubble.left", scale: 12, spinning: isWaiting)
            }
            .composerGlass()
            .overlay(alignment: .topTrailing) {
                if !unread.isEmpty { mark(failed: failed) }
            }
            .clientPopover(isPresented: $isOpen, arrowEdge: .bottom) {
                SideQuestionsList(thread: thread, chatID: chatID) { isOpen = false }
            }
            .tip(summary, hint: false)
            .accessibilityLabel(Text(verbatim: summary))
            .accessibilityHint(Text("Shows the questions and their answers"))
            .onChange(of: unread.map(\.id)) { old, new in
                guard !isOpen, new.contains(where: { !old.contains($0) }) else { return }
                AccessibilityNotification.Announcement(summary).post()
            }
            .testFrame("sideQuestions")
        }

        @ViewBuilder private func mark(failed: Bool) -> some View {
            Group {
                if failed {
                    Image(systemName: "exclamationmark.circle.fill")
                        .font(.system(size: size * 0.4, weight: .semibold))
                        .foregroundStyle(.white, Theme.danger)
                } else {
                    Circle().fill(Theme.online).frame(width: size * 0.26, height: size * 0.26)
                }
            }
            // Cut out of the button, so it reads over the icon's circle.
            .padding(1.5)
            .background(Theme.surface, in: Circle())
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }

        /// "2 side questions, 1 new answer": the tooltip, and what VoiceOver says.
        private var summary: String {
            let waiting = questions.count { $0.answer == .waiting }
            let failed = questions.count(where: \.hasFailed)
            let new = unread.count { !$0.hasFailed }
            var parts = [
                questions.count == 1
                    ? String(localized: "1 side question") : String(localized: "\(questions.count) side questions")
            ]
            if waiting > 0 { parts.append(String(localized: "\(waiting) waiting")) }
            if new > 0 {
                parts.append(new == 1 ? String(localized: "1 new answer") : String(localized: "\(new) new answers"))
            }
            if failed > 0 { parts.append(String(localized: "\(failed) not answered")) }
            return parts.joined(separator: ", ")
        }
    }

    /// The answers you've looked at, for as long as the app runs, as the questions themselves are.
    /// Outside the button, which goes as you switch chats.
    @MainActor @Observable
    private final class SideQuestionsRead {
        static let shared = SideQuestionsRead()
        private var read: Set<String> = []

        func unread(_ questions: [SideQuestion], in chat: Contact.ID) -> [SideQuestion] {
            questions.filter { $0.answer != .waiting && !read.contains(Self.key($0, chat)) }
        }

        func markRead(_ questions: [SideQuestion], in chat: Contact.ID) {
            let new = unread(questions, in: chat).map { Self.key($0, chat) }
            if !new.isEmpty { read.formUnion(new) }
        }

        private static func key(_ question: SideQuestion, _ chat: Contact.ID) -> String { "\(chat)\n\(question.id)" }
    }

    extension SideQuestion {
        fileprivate var hasFailed: Bool {
            if case .failed = answer { return true }
            return false
        }
    }

    /// The popover: the newest question first, and the arrow keys scroll it.
    private struct SideQuestionsList: View {
        let thread: ChatThread
        let chatID: Contact.ID
        let close: () -> Void
        @State private var position = ScrollPosition(edge: .top)
        /// What of the list shows, for the keys. Not observed: scrolling needn't redraw the answers.
        @State private var seen = Unobserved<CGRect>(.zero)
        @FocusState private var focused: Bool

        private var finished: [SideQuestion] { thread.sideQuestions.filter { $0.answer != .waiting } }

        var body: some View {
            VStack(alignment: .leading, spacing: 0) {
                if thread.sideQuestions.count > 1 {
                    HStack(spacing: 8) {
                        Text("Side questions")
                            .scaledFont(size: 13, weight: .semibold)
                            .foregroundStyle(Theme.ink)
                            .accessibilityAddTraits(.isHeader)
                        Spacer(minLength: 0)
                        if finished.count > 1 {
                            Button("Dismiss All") { dismiss(finished) }
                                .buttonStyle(.clickable(.borderless))
                                .scaledFont(size: 12)
                                .foregroundStyle(Theme.secondaryInk)
                                .accessibilityHint(Text("Those still waiting stay"))
                        }
                    }
                    .padding(.horizontal, 16)
                    .zoomedFrame(minHeight: 40)
                    Divider()
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        let questions = Array(thread.sideQuestions.reversed())
                        ForEach(questions) { question in
                            if question.id != questions.first?.id { Divider().padding(.horizontal, 16) }
                            SideQuestionRow(
                                question: question, askAgain: thread.canSend ? { askAgain(question) } : nil,
                                dismiss: { dismiss([question]) })
                        }
                    }
                }
                .scrollPosition($position)
                .onScrollGeometryChange(for: CGRect.self, of: \.visibleRect) { _, visible in
                    seen.value = visible
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: 400)
                .fixedSize(horizontal: false, vertical: true)
            }
            .zoomedFrame(width: 360)
            .focusable()
            .focusEffectDisabled()
            .focused($focused)
            .onKeyPress(keys: [.upArrow, .downArrow, .pageUp, .pageDown, .home, .end], phases: [.down, .repeat]) {
                scroll($0.key)
            }
            .onKeyPress(.escape) {
                close()
                return .handled
            }
            .onExitCommand(perform: close)
            .onAppear {
                focused = true
                SideQuestionsRead.shared.markRead(thread.sideQuestions, in: chatID)
            }
            // One answered while it's open is seen as it comes.
            .onChange(of: finished.map(\.id)) {
                SideQuestionsRead.shared.markRead(thread.sideQuestions, in: chatID)
            }
        }

        private func scroll(_ key: KeyEquivalent) -> KeyPress.Result {
            let offset = seen.value.minY
            let page = seen.value.height
            switch key {
            case .upArrow: position.scrollTo(y: max(0, offset - 40))
            case .downArrow: position.scrollTo(y: offset + 40)
            case .pageUp: position.scrollTo(y: max(0, offset - page * 0.9))
            case .pageDown: position.scrollTo(y: offset + page * 0.9)
            case .home: position.scrollTo(edge: .top)
            case .end: position.scrollTo(edge: .bottom)
            default: return .ignored
            }
            return .handled
        }

        private func dismiss(_ gone: [SideQuestion]) {
            // Closed first: with none left the button goes, and the popover hangs from it.
            if gone.count == thread.sideQuestions.count { close() }
            for question in gone { thread.dismiss(question) }
        }

        /// The failed one goes only once the question is asked again.
        private func askAgain(_ question: SideQuestion) {
            let count = thread.sideQuestions.count
            thread.askOnTheSide(question.question)
            if thread.sideQuestions.count > count { thread.dismiss(question) }
        }
    }

    private struct SideQuestionRow: View {
        let question: SideQuestion
        /// `nil` while the chat can't send.
        let askAgain: (() -> Void)?
        let dismiss: () -> Void
        @State private var copied = false

        var body: some View {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(verbatim: question.question)
                        .scaledFont(size: 14, weight: .medium)
                        .foregroundStyle(Theme.ink)
                        .naturalTextDirection()
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button(action: dismiss) {
                        Image(systemName: "xmark")
                            .zoomedFont(size: 10, weight: .semibold)
                            .zoomedFrame(width: 28, height: 28)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.clickable(.borderless))
                    .foregroundStyle(Theme.secondaryInk)
                    .tip("Dismiss", hint: false)
                    .accessibilityLabel(Text("Dismiss the side question"))
                }
                switch question.answer {
                case .waiting:
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Thinking on the side…").scaledFont(size: 13).foregroundStyle(Theme.secondaryInk)
                    }
                    .accessibilityElement(children: .combine)
                case .answered(let text):
                    MarkdownView(text).frame(maxWidth: .infinity, alignment: .leading)
                    action(copied ? "Copied" : "Copy") {
                        Clipboard.copy(text)
                        copied = true
                    }
                    .task(id: copied) {
                        guard copied, (try? await Task.sleep(for: .seconds(2))) != nil else { return }
                        copied = false
                    }
                case .failed(let message):
                    Text("Couldn't answer: \(message)")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.danger)
                        .naturalTextDirection()
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    action("Ask Again") { askAgain?() }.disabled(askAgain == nil)
                }
            }
            .padding(.leading, 16)
            .padding(.trailing, 10)
            .padding(.vertical, 12)
            .accessibilityElement(children: .contain)
        }

        private func action(_ title: LocalizedStringKey, perform: @escaping () -> Void) -> some View {
            Button(title, action: perform)
                .buttonStyle(.clickable(.borderless))
                .scaledFont(size: 12, weight: .medium)
                .foregroundStyle(Theme.secondaryInk)
        }
    }
#endif
