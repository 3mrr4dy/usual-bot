import HermesKit
import SwiftUI

/// The git branches a chat and its helpers work in, above the message box once there's more than
/// one (Hermes 1.0). A tap lists each branch, its repo and who works there. It asks nothing of you,
/// so on the Mac it's a chip, whose list opens over the chat. The folders are on the
/// Hermes machine, so a branch's name can be copied but its folder can't be opened.
struct BranchesBar: View {
    let branches: [ChatBranch]
    @State private var isOpen = false

    #if os(macOS)
        var body: some View {
            Button {
                isOpen.toggle()
            } label: {
                StatusChipLabel(
                    systemImage: "arrow.triangle.branch", title: branches.count == 1 ? "Branch" : "Branches",
                    count: branches.count)
            }
            .buttonStyle(DesktopChipStyle(isOpen: isOpen))
            .desktopFocusRing(in: Capsule())
            .clientPopover(isPresented: $isOpen, arrowEdge: .top) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(branches) { branch in
                            if branch.id != branches.first?.id { Divider() }
                            BranchRow(branch: branch)
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 4)
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: 320)
                .fixedSize(horizontal: false, vertical: true)
                .zoomedFrame(width: 340)
            }
            .tip(isOpen ? "" : branches.compactMap(\.branch).joined(separator: "\n"), hint: false)
            .accessibilityLabel(Text(Self.summary(branches.count)))
            .accessibilityHint(Text("Shows each branch and who works on it"))
        }
    #else
        var body: some View { bar }
    #endif

    private var bar: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button(action: toggle) { line }
                .statusWordsButton()
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isButton)
                .accessibilityAction(.default, toggle)
                .accessibilityLabel(Text(Self.summary(branches.count)))
                .accessibilityValue(Text(isOpen ? "Details shown" : "Details hidden"))
                .accessibilityHint(Text("Shows each branch and who works on it"))
            if isOpen {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(branches) { branch in
                        Divider().padding(.trailing, 6)
                        BranchRow(branch: branch)
                    }
                }
                .padding(.leading, 14)
                .padding(.trailing, 8)
                .padding(.bottom, 8)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .statusSurface()
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Branches"))
    }

    nonisolated static func summary(_ count: Int) -> String {
        String(localized: "\(count) branches")
    }

    /// Who works in it: the chat itself, or each helper by what it was asked.
    nonisolated static func workers(_ branch: ChatBranch) -> String {
        let names = branch.workers.map { worker in
            worker.isChat ? String(localized: "This chat") : worker.goal ?? String(localized: "A helper")
        }
        return names.isEmpty ? String(localized: "This chat") : names.joined(separator: ", ")
    }

    private func toggle() {
        withAnimation(.smooth(duration: 0.2)) { isOpen.toggle() }
    }

    private var line: some View {
        HStack(spacing: 8) {
            StripMark(systemImage: "arrow.triangle.branch")
            StatusWords(lead: Self.summary(branches.count))
            Spacer(minLength: 0)
            StatusChevron(isOpen: isOpen)
        }
        .statusWords()
    }
}

/// One checkout: its branch, its repo and who works there, and Copy Branch Name.
private struct BranchRow: View {
    let branch: ChatBranch
    @State private var copied = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(branch.branch ?? String(localized: "Detached"))
                    .scaledFont(size: 12.5, design: branch.branch == nil ? .default : .monospaced)
                    .foregroundStyle(branch.branch == nil ? Theme.secondaryInk : Theme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(verbatim: "\(branch.repoName) · \(BranchesBar.workers(branch))")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(2)
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: 0)
            if let name = branch.branch {
                Button(copied ? LocalizedStringKey("Copied") : "Copy Branch Name") {
                    Clipboard.copy(name)
                    copied = true
                }
                .statusAction()
                .fixedSize()
                .accessibilityHint(Text("Copies the branch name, to check it out on another computer."))
                .accessibilityLabel(Text("Copy \(name)"))
            }
        }
        .padding(.vertical, 8)
        .padding(.trailing, 6)
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }
}
