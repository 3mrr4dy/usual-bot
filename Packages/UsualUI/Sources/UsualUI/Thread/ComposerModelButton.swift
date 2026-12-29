#if os(macOS)
    import HermesKit
    import SwiftUI

    /// Mac: the chat's model in the message box, as quiet text beside the mic. It opens the same
    /// list as the profile's control. Thinking and context stay in the profile.
    struct ComposerModelButton: View {
        let thread: ChatThread
        let model: ChatModel
        let agentName: String
        @State private var isOpen = false
        @State private var isHovered = false
        @Environment(\.composerButtonSize) private var height
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize

        private var name: String { ModelControls.short(model.name) }
        private var unavailable: String? { thread.modelSwitchUnavailable }
        private var lit: Bool { (isHovered || isOpen) && unavailable == nil }

        var body: some View {
            Button {
                isOpen = true
            } label: {
                // A narrow box keeps its room for the text: the symbol stands in for the name.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 4) {
                        UpToWidth(maximum: Theme.zoomed(150, for: dynamicTypeSize)) {
                            Text(verbatim: name).lineLimit(1).truncationMode(.middle)
                        }
                        Image(systemName: "chevron.down").scaledFont(size: 8, weight: .semibold)
                    }
                    .padding(.horizontal, 9)
                    Image(systemName: "cpu").padding(.horizontal, 7)
                }
                .scaledFont(size: 12, weight: .medium)
                .foregroundStyle(lit ? Theme.ink : Theme.secondaryInk)
                .frame(height: height)
                .background(Theme.ink.opacity(lit ? 0.07 : 0), in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.clickable)
            .disabled(unavailable != nil)
            .onHover { isHovered = $0 }
            .modelListPopover(
                isPresented: $isOpen, thread: thread, agentName: agentName, edge: .top, alignment: .trailing)
            .tip(unavailable ?? String(localized: "Model for this chat"), hint: false)
            .accessibilityLabel(Text("Model: \(name)"))
            .accessibilityHint(
                unavailable.map { Text(verbatim: $0) } ?? Text("Shows the models you can switch this chat to"))
            .testFrame("model")
        }
    }

    /// Mac: an open session's model in its header, as on the web (`SessionModel.tsx`). It opens the
    /// model, thinking and context, which change this session alone. How full the context is shows
    /// beside the name only once it matters.
    struct SessionModelButton: View {
        let thread: ChatThread
        let model: ChatModel
        let agentName: String
        @State private var isOpen = false
        @State private var isHovered = false
        /// Its questions are asked outside the popover, which closes as one opens.
        @State private var picking = ModelPicking()
        /// The list of models, over these controls.
        @State private var isListOpen = false
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize

        private var name: String { ModelControls.short(model.name) }
        private var asks: Bool { picking.confirming != nil || picking.problem != nil }

        var body: some View {
            let lit = isHovered || isOpen
            let shape = RoundedRectangle(cornerRadius: Theme.zoomed(10, for: dynamicTypeSize))
            Button {
                isOpen.toggle()
            } label: {
                // In a narrow chat the title keeps its room: the symbol stands in for the name.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) {
                        UpToWidth(maximum: Theme.zoomed(180, for: dynamicTypeSize)) {
                            Text(verbatim: name).lineLimit(1).truncationMode(.middle)
                        }
                        filling
                        Image(systemName: "chevron.up.chevron.down").scaledFont(size: 9, weight: .medium)
                    }
                    HStack(spacing: 4) {
                        Image(systemName: "cpu")
                        filling
                    }
                }
                .scaledFont(size: 13)
                .foregroundStyle(lit ? Theme.ink : Theme.secondaryInk)
                .padding(.horizontal, 10)
                .zoomedFrame(height: 36)
                .background(Theme.ink.opacity(lit ? 0.05 : 0), in: shape)
                .contentShape(shape)
            }
            .buttonStyle(.clickable)
            .keepsWindowStill()
            .onHover { isHovered = $0 }
            .desktopPopover(isPresented: $isOpen, alignment: .trailing) { controls }
            .modelPickingAlerts(picking, thread: thread)
            .onChange(of: asks) { if asks { isOpen = false } }
            .tip("Model, thinking and context for this session", hint: false)
            .accessibilityLabel(Text("Model and context: \(name)"))
            .accessibilityValue(thread.usage?.context.map { Text("Context \($0.percent) percent full") } ?? Text(""))
            .testFrame("sessionModel")
        }

        @ViewBuilder private var filling: some View {
            if let context = thread.usage?.context, ContextGauge.isFilling(context) {
                Text(verbatim: "\(context.percent)%")
                    .monospacedDigit()
                    .foregroundStyle(Theme.needsYouInk)
                    .fixedSize()
            }
        }

        private var controls: some View {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Model")
                    Spacer(minLength: 12)
                    listButton
                }
                if let reason = thread.modelSwitchUnavailable { note(reason) }
                if thread.takesReasoning(model) {
                    ThinkingControl(thread: thread, model: model, agentName: agentName)
                }
                if let usage = thread.usage, let context = usage.context {
                    ContextGauge(thread: thread, usage: usage, context: context)
                }
                note(String(localized: "Changes apply to this session only."))
            }
            .padding(16)
            .zoomedFrame(width: 344)
            .task { await thread.loadModelsAndUsage() }
        }

        private var listButton: some View {
            Button {
                isListOpen = true
            } label: {
                HStack(spacing: 6) {
                    Text(verbatim: name).truncationMode(.middle)
                    Image(systemName: "chevron.up.chevron.down").scaledFont(size: 9, weight: .medium)
                }
            }
            .buttonStyle(DesktopPillStyle(tone: .soft))
            .desktopFocusRing(in: Capsule())
            .disabled(thread.modelSwitchUnavailable != nil)
            .accessibilityLabel(Text("Model: \(name)"))
            .accessibilityHint(Text("Shows the models you can switch this chat to"))
            .desktopPopover(isPresented: $isListOpen, alignment: .trailing) {
                ModelList(thread: thread, agentName: agentName, agentDefault: nil, picking: picking) {
                    isListOpen = false
                }
            }
        }

        private func note(_ words: String) -> some View {
            Text(verbatim: words)
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
#endif
