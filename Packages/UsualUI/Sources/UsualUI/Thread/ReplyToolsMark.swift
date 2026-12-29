import HermesKit
import SwiftUI

/// The tools behind a Bot's reply, as a tiny stack of their icons beside its actions and time. A click
/// or a tap opens what they were. It says nothing by itself: a chat with a Bot reads as messages, not
/// as a log.
struct ReplyToolsMark: View {
    let tools: ReplyTools
    @State private var isOpen = false
    @State private var isHovering = false
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.bubblesOnGlass) private var onGlass
    @Zoomed private var overlap: CGFloat = 6

    /// How wide the mark is at actual size, for the room kept beside a bubble.
    static func width(of tools: ReplyTools) -> CGFloat {
        CGFloat(tools.symbols.count) * 13 + 6 + (tools.failed > 0 ? 18 : 0)
    }

    var body: some View {
        Button {
            isOpen = true
        } label: {
            HStack(spacing: -overlap) {
                ForEach(tools.symbols, id: \.self) { icon($0) }
                if tools.failed > 0 {
                    Image(systemName: "exclamationmark.circle")
                        .scaledFont(size: 11, weight: .medium)
                        .foregroundStyle(Theme.danger)
                        .padding(.leading, overlap + 3)
                }
            }
            .opacity(isQuiet ? 0.6 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: isQuiet)
            #if os(iOS)
                // A finger's room, over the bubble's own padding and the gap to what follows.
                .padding(.horizontal, 12)
                .padding(.vertical, 13)
            #endif
            .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        #if os(iOS)
            .padding(.horizontal, -12)
            .padding(.vertical, -13)
        #endif
        .onHover { isHovering = $0 }
        .tip(tools.label, hint: false)
        .accessibilityLabel(Text(verbatim: tools.label))
        .accessibilityHint(Text("Shows the tools used"))
        .clientPopover(isPresented: $isOpen, arrowEdge: .bottom) {
            ReplyToolsList(tools: tools)
                .presentationCompactAdaptation(.popover)
        }
        .testFrame("replyTools")
    }

    /// Something that didn't work shouldn't fade into the background.
    private var isQuiet: Bool { !isHovering && !isOpen && tools.failed == 0 && contrast == .standard }

    private func icon(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .scaledFont(size: 8, weight: .medium)
            .foregroundStyle(Theme.secondaryInk)
            .zoomedFrame(width: 16, height: 16)
            .background(onGlass ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(Theme.selection), in: Circle())
            // Cut out of the one before it.
            .padding(1.5)
            .background(onGlass ? AnyShapeStyle(Color.clear) : AnyShapeStyle(Theme.pane), in: Circle())
    }
}

/// What the mark opens.
private struct ReplyToolsList: View {
    let tools: ReplyTools

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) { ReplyToolsRows(tools: tools) }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize)
        .zoomedFrame(width: tools.entries.isEmpty ? 240 : Self.stepsWidth)
        .frame(maxHeight: 360)
        .fixedSize(horizontal: false, vertical: true)
        // A list that opens in here doesn't scroll the conversation behind it.
        .environment(\.foldReveal, nil)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Tools used for this reply"))
    }

    #if os(macOS)
        private static var stepsWidth: CGFloat { 400 }
    #else
        private static var stepsWidth: CGFloat { 320 }
    #endif
}

/// What a turn did. Simple names each tool and how often it was used, never what it was given or gave
/// back; Advanced lists every step.
struct ReplyToolsRows: View {
    let tools: ReplyTools

    var body: some View {
        if tools.entries.isEmpty {
            ForEach(tools.used) { UsedToolRow(tool: $0) }
        } else {
            ForEach(tools.entries) { entry($0) }
        }
    }

    @ViewBuilder private func entry(_ entry: ReplyTools.Entry) -> some View {
        switch entry {
        case .step(let step): StepRow(step: step).accessibilityElement(children: .combine)
        case .thought(_, let seconds):
            Text("Thought for \(ReplyTimeWords.shown(seconds))")
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityLabel(Text("Thought for \(ReplyTimeWords.spoken(seconds))"))
        case .progress(_, let todos, let helpers): ProgressLines(todos: todos, helpers: helpers)
        }
    }
}

private struct UsedToolRow: View {
    let tool: UsedTool

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: tool.symbol)
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .zoomedFrame(width: 18)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                // What a service was asked to do says how each went.
                counted(
                    tool.label,
                    tool.actions.isEmpty ? UsedTool.note(count: tool.count, failed: tool.failed) : nil,
                    ink: Theme.ink)
                ForEach(tool.actions) { action in
                    counted(action.label, action.note, ink: Theme.secondaryInk)
                }
            }
        }
        .scaledFont(size: 13)
        .accessibilityElement(children: .combine)
    }

    /// One text, so a long name keeps its count beside its last word.
    private func counted(_ label: String, _ note: String?, ink: Color) -> some View {
        let name = Text(verbatim: label).foregroundStyle(ink)
        let count = Text(verbatim: note.map { " · " + $0 } ?? "").foregroundStyle(Theme.secondaryInk)
        return Text("\(name)\(count)").fixedSize(horizontal: false, vertical: true)
    }
}
