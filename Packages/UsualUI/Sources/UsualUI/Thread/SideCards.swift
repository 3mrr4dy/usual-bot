import HermesKit
import SwiftUI

#if os(iOS)
    /// A side question (`/btw`) and its answer, above the message box: the agent keeps working and
    /// the answer stays out of the conversation. The ✕ dismisses it. On the Mac the
    /// questions are behind one button in the message box instead (`SideQuestionsButton`).
    struct SideQuestionCard: View {
        let question: SideQuestion
        let dismiss: () -> Void

        var body: some View {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("Side question")
                        .scaledFont(size: 12, weight: .semibold)
                        .foregroundStyle(Theme.secondaryInk)
                    Text(question.question)
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1, accessibility: 3)
                        .truncationMode(.tail)
                    Spacer(minLength: 0)
                    dismissButton
                }
                answer
            }
            .padding(.leading, 14)
            .padding(.trailing, 8)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            // It floats over the transcript, above the message box.
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }

        private var dismissButton: some View {
            Button(action: dismiss) {
                Image(systemName: "xmark")
                    .zoomedFont(size: 10, weight: .semibold)
                    .zoomedFrame(width: 22, height: 22)
                    .contentShape(Rectangle())
                    .touchTarget(width: 22, height: 22)
            }
            .buttonStyle(.clickable(.borderless))
            .foregroundStyle(.secondary)
            .accessibilityLabel(Text("Dismiss the side question"))
            .tip("Dismiss", hint: false)
        }

        @ViewBuilder private var answer: some View {
            switch question.answer {
            case .waiting:
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Thinking on the side…")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                }
            case .answered(let text):
                ScrollView {
                    MarkdownView(text)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .thinScroller()
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: 220)
                .fixedSize(horizontal: false, vertical: true)
            case .failed(let message):
                Text("Couldn't answer: \(message)")
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
    }
#endif

/// The background tasks (`/bg`) still running, as one bar above the message box: the task when
/// there's one, a count and their names when there are more. Each answer joins the chat. On the Mac a
/// click opens each task in full.
struct BackgroundTasksBar: View {
    let tasks: [HermesKit.BackgroundTask]

    #if os(macOS)
        @State private var isOpen = false

        var body: some View {
            Button {
                isOpen.toggle()
            } label: {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small).zoomedFrame(width: 16)
                    StatusWords(lead: lead, detail: tasks.map(\.task).joined(separator: " · "))
                    Spacer(minLength: 0)
                    StatusChevron(isOpen: isOpen)
                }
                .statusWords()
                .accessibilityHidden(true)
            }
            .statusWordsButton()
            .clientPopover(isPresented: $isOpen, arrowEdge: .top) { details }
            .statusSurface()
            // One button, not the spinner inside it.
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { isOpen.toggle() }
            .accessibilityLabel(Text(summary))
            .accessibilityHint(Text("Shows each task in full"))
        }

        private var details: some View {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(tasks.count == 1 ? "Background task" : "Background tasks")
                        .scaledFont(size: 13, weight: .semibold)
                        .foregroundStyle(Theme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text("You can keep chatting. Each answer joins this chat when it's done.")
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                Divider()
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(tasks) { task in
                            if task.id != tasks.first?.id { Divider() }
                            HStack(alignment: .top, spacing: 8) {
                                ProgressView().controlSize(.mini).zoomedFrame(width: 16, height: 16)
                                Text(verbatim: task.task)
                                    .scaledFont(size: 13)
                                    .foregroundStyle(Theme.ink)
                                    .naturalTextDirection()
                                    .textSelection(.enabled)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .padding(.vertical, 10)
                        }
                    }
                    .padding(.horizontal, 14)
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: 320)
                .fixedSize(horizontal: false, vertical: true)
            }
            .zoomedFrame(width: 340)
        }
    #else
        var body: some View {
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                StatusWords(lead: lead, detail: tasks.map(\.task).joined(separator: " · "))
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14)
            .zoomedFrame(minHeight: StatusLook.strip)
            .statusSurface()
            .tip(tasks.map(\.task).joined(separator: "\n"))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(summary))
        }
    #endif

    private var lead: String {
        tasks.count == 1
            ? String(localized: "Background task") : String(localized: "\(tasks.count) background tasks")
    }

    private var summary: String {
        let names = tasks.map(\.task)
        guard names.count > 1 else { return String(localized: "Running in background: \(names.first ?? "")") }
        return String(localized: "\(names.count) tasks running in background: \(names.joined(separator: " · "))")
    }
}
