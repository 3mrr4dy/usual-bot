import HermesKit
import SwiftUI

#if os(macOS)
    /// The profile is the default for all its chats. Opting out in one chat
    /// is separate, and is always reversible from that conversation.
    struct CommandApprovalSections: View {
        let list: AlwaysAllowList
        let thread: ChatThread?

        var body: some View {
            if let thread, let id = thread.approvalSessionID {
                ApprovalPicker(
                    title: "This Chat", setting: thread.commandApproval,
                    choices: [.inherit, .bypass],
                    note: list.commandApproval.mode == .never
                        ? "The profile is set to never ask. Choose Always ask below to restore prompts."
                        : "Only this conversation changes. Requests already waiting still need an answer."
                ) { await thread.chatApproval($0, session: id, list: list) }
                .id(id)
            }
            ApprovalPicker(
                title: "All Chats on This Profile", setting: list.commandApproval,
                choices: [.manual, .smart, .never],
                note: "Saved rules and individual chat overrides still apply. Connecting an account can require separate permission."
            ) { await list.profileApproval($0) }
            .id(list.profile)
        }
    }

    private struct ApprovalPicker: View {
        typealias Mode = CommandApproval.Mode
        let title: LocalizedStringKey
        let setting: CommandApproval
        let choices: [Mode]
        let note: LocalizedStringKey
        let apply: (Mode?) async -> Void
        @State private var confirming: Mode?
        @Environment(\.gatewayOnline) private var online

        var body: some View {
            Section {
                ForEach(choices, id: \.self) { choice in
                    Button {
                        guard choice != setting.mode else { return }
                        if choice == .manual || choice == .inherit {
                            save(choice)
                        } else {
                            confirming = choice
                        }
                    } label: {
                        HStack(alignment: .center, spacing: 10) {
                            Image(systemName: setting.mode == choice ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(setting.mode == choice ? Theme.newLine : Theme.secondaryInk)
                                .scaledFont(size: 17)
                                .accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(choice.title).fontWeight(.medium)
                                Text(choice.detail).clientFont(.subheadline).foregroundStyle(.secondary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            Spacer(minLength: 0)
                        }
                    }
                    .formRowOpens()
                    .accessibilityAddTraits(setting.mode == choice ? .isSelected : [])
                    .disabled(!online || setting.mode == nil || setting.busy || setting.problem != nil)
                }
                if let problem = setting.problem {
                    HStack {
                        Text(problem).clientFont(.subheadline).foregroundStyle(.secondary)
                        Spacer()
                        Button("Try Again") { Task { await apply(nil) } }.disabled(!online || setting.busy)
                    }
                }
            } header: {
                HStack {
                    ProfileSectionHeader(title)
                    if setting.busy {
                        ProgressView().controlSize(.small).accessibilityLabel(Text("Checking command approvals"))
                    }
                }
            } footer: {
                Text(note).fixedSize(horizontal: false, vertical: true)
            }
            .task(id: online) { if online { await apply(nil) } }
            .confirmationDialog(
                "Change Command Approvals?",
                isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
                titleVisibility: .visible, presenting: confirming
            ) { choice in
                Button(choice.title, role: .destructive) { save(choice) }
                Button("Cancel", role: .cancel) {}
            } message: { choice in
                Text(choice.warning)
            }
        }

        private func save(_ choice: Mode) {
            guard online, !setting.busy, setting.problem == nil else { return }
            Task { await apply(choice) }
        }
    }

    private extension CommandApproval.Mode {
        var title: LocalizedStringKey {
            switch self {
            case .inherit: "Ask as usual"
            case .bypass: "Run without asking"
            case .manual: "Always ask"
            case .smart: "Smart"
            case .never: "Never ask"
            }
        }

        var detail: LocalizedStringKey {
            switch self {
            case .inherit: "Follow this profile’s setting."
            case .bypass: "Allow risky commands in this chat only."
            case .manual: "Review each risky command yourself."
            case .smart: "A model reviews commands and asks when unsure."
            case .never: "Run risky commands in every chat on this profile."
            }
        }

        var warning: LocalizedStringKey {
            switch self {
            case .smart: "Hermes may send risky commands to a model and let it approve them for any chat on this profile."
            case .bypass: "This chat could change or delete files without asking you. Use Ask as usual to follow the profile again."
            default: "Every chat on this profile could change or delete files without asking you."
            }
        }
    }

    struct CommandApprovalIndicator: View {
        let thread: ChatThread
        let list: AlwaysAllowList
        let open: () -> Void
        @Environment(\.gatewayOnline) private var online

        var body: some View {
            let chat = thread.commandApproval
            let profile = list.commandApproval
            let unsure = chat.uncertain || profile.uncertain
            Group {
                if unsure || chat.mode == .bypass || profile.mode == .never {
                    Button(action: open) {
                        Image(systemName: "exclamationmark.shield.fill")
                            .scaledFont(size: 14)
                            .foregroundStyle(Theme.needsYouInk)
                            .zoomedFrame(width: 28, height: 28)
                            .background(Theme.needsYouInk.opacity(0.1), in: Circle())
                    }
                    .buttonStyle(.clickable)
                    .desktopFocusRing(in: Circle())
                    .tip(unsure ? "Check command approvals" : "Commands can run without asking", hint: false)
                    .accessibilityLabel(unsure ? "Check command approvals" : "Commands can run without asking")
                }
            }
            .task(id: online ? thread.approvalSessionID : nil) {
                guard online, let id = thread.approvalSessionID else { return }
                await thread.chatApproval(session: id, list: list)
                if !Task.isCancelled { await list.profileApproval() }
            }
        }
    }
#endif
