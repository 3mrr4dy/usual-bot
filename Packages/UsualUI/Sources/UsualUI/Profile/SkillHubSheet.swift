import HermesKit
import SwiftUI

/// Hermes's skills hub, to find a skill for one Bot. Add prepares a message to the main Bot for you
/// to read and send: the hub's own install puts a skill in before anyone has seen what it says.
struct SkillHubSheet: View {
    let hub: SkillHub
    let agentName: String
    /// The names of the skills it has.
    let installed: Set<String>
    /// Called with the skill to ask for. The sheet closes itself.
    let add: (HubSkill) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.gatewayOnline) private var isOnline
    @State private var query = ""

    var body: some View {
        SheetForm(title: Text("Find skills"), action: SheetAction(title: "Done", isDefault: false) { dismiss() }) {
            Form {
                Section { VaultTextField(title: "Search the skills hub", text: $query, isLiteral: true) }
                Section {
                    results
                } footer: {
                    Text("Add writes a message to your main Bot. Nothing is added until you send it.")
                }
            }
        }
        #if os(macOS)
            .sheetFrame(width: 520, height: 600)
        #endif
        .task(id: Search(query: query, isOnline: isOnline)) {
            hub.filter(query)
            guard isOnline else { return }
            // Each search asks sites that can be slow, so it waits for a pause in the typing.
            if !query.isEmpty { try? await Task.sleep(for: .milliseconds(450)) }
            guard !Task.isCancelled else { return }
            await hub.look(query)
        }
    }

    private struct Search: Equatable {
        let query: String
        let isOnline: Bool
    }

    @ViewBuilder private var results: some View {
        if !isOnline {
            Text("The skills hub needs the gateway. Reconnect to search it.").foregroundStyle(Theme.secondaryInk)
        }
        ForEach(hub.skills) { row($0) }
        switch hub.phase {
        case .loading: if isOnline { RowsLoading() }
        case .failed(let message):
            ReloadNote(
                title: hub.skills.isEmpty ? "Couldn’t reach the skills hub" : "Some results are missing",
                message: message
            ) { await hub.look(query) }
        case .ready:
            if hub.skills.isEmpty { Text("No skills found.").foregroundStyle(Theme.secondaryInk) }
        }
        if let problem = hub.problem { ProblemNote(problem) }
        if hub.hasMore {
            Button(hub.isLoadingMore ? "Loading…" : "Show More") { Task { await hub.more() } }
                .formRowButton()
                .disabled(hub.isLoadingMore || !isOnline)
        }
    }

    private func row(_ skill: HubSkill) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(skill.name).foregroundStyle(Theme.ink)
                if let summary = skill.summary {
                    Text(summary).clientFont(.subheadline).foregroundStyle(Theme.secondaryInk).lineLimit(3)
                }
                let origin = [skill.source, skill.trust == skill.source ? nil : skill.trust].compactMap { $0 }
                if !origin.isEmpty {
                    Text(origin.joined(separator: " · "))
                        .clientFont(.subheadline).foregroundStyle(Theme.secondaryInk)
                }
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: 8)
            if installed.contains(skill.name) {
                Text("Has it").clientFont(.subheadline).foregroundStyle(Theme.secondaryInk)
                    .accessibilityLabel(Text("\(agentName) has it"))
            } else {
                Button("Add") {
                    add(skill)
                    dismiss()
                }
                .buttonStyle(.clickable(.bordered))
                .controlSize(.small)
                .accessibilityLabel(Text("Add \(skill.name)"))
            }
        }
    }
}
