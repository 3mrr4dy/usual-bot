import HermesKit
import SwiftUI

/// The agent's skills, most used first, each with a switch. Type `/` in the chat to use one.
struct SkillsView: View {
    let list: SkillList
    let agentName: String
    /// The Mac panel's page title, above the page.
    var top: AnyView? = nil
    /// Opens Hermes's skills hub, where the page offers it.
    var findMore: (() -> Void)? = nil

    @State private var query = ""
    @State private var turningOff: Skill?
    @State private var asksToTurnOff = false
    /// Few enough to look through.
    private static let searchesFrom = 8

    private var shown: [Skill] {
        let words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return list.skills }
        return list.skills.filter {
            $0.name.localizedStandardContains(words) || $0.description.localizedStandardContains(words)
        }
    }

    var body: some View {
        ProfileForm(top: top) {
            #if os(macOS)
                // On its own: a field among a card's rows would take the card away.
                if case .ready = list.phase, list.skills.count > Self.searchesFrom {
                    Section {
                        VaultTextField(title: "Search skills", text: $query, isLiteral: true).formRowField()
                    }
                }
            #endif
            Section {
                switch list.phase {
                case .loading:
                    ProfileLoading()
                case .failed(let message):
                    ProfileFailure(message: message) { await list.refresh() }
                case .ready:
                    if list.skills.isEmpty {
                        EmptyNote(symbol: "wand.and.stars", title: "No skills", detail: "No skills yet.")
                    }
                    let shown = shown
                    #if os(macOS)
                        if shown.isEmpty, !list.skills.isEmpty {
                            Text("No skills match “\(query)”.").foregroundStyle(Theme.secondaryInk)
                        }
                        // The Mac's grouped form builds every row as the tab opens, which held a
                        // Bot with a hundred skills up for half a second; this builds the rows in
                        // sight. iPhone's form is already lazy.
                        LazyVStack(alignment: .leading, spacing: 0) {
                            ForEach(shown) { skill in
                                SkillRow(skill: skill, list: list) {
                                    turningOff = skill
                                    asksToTurnOff = true
                                }
                                .padding(.vertical, 8)
                            }
                        }
                    #else
                        ForEach(shown) { skill in
                            SkillRow(skill: skill, list: list)
                        }
                    #endif
                    if let problem = list.problem {
                        ProblemNote(problem)
                    }
                }
            } header: {
                if let findMore {
                    ProfileSectionHeader("Skills") {
                        Button("Find Skills", systemImage: "plus", action: findMore).tip("Find Skills")
                    }
                }
            } footer: {
                Text("Type / in a chat to use one. \(agentName) also uses them on its own.")
            }
        }
        .confirmationDialog(
            "Turn off “\(turningOff?.name ?? "")”?", isPresented: $asksToTurnOff, titleVisibility: .visible,
            presenting: turningOff
        ) { skill in
            Button("Turn Off", role: .destructive) { list.setEnabled(false, for: skill) }
        } message: { _ in
            Text("\(agentName) stops using it. You can turn it on again here.")
        }
        .task(id: list.profile) { await list.refresh() }
    }
}

private struct SkillRow: View {
    let skill: Skill
    let list: SkillList
    /// Asks before turning it off. Without it the switch moves at once.
    var askToTurnOff: (() -> Void)? = nil

    var body: some View {
        #if os(macOS)
            // In the lazy stack, outside the form's rows: laid out as one.
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(skill.name)
                    Text(skill.description).clientFont(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                Toggle(isOn: isOn) { Text(skill.name) }.labelsHidden()
            }
            .accessibilityHint(Text(origin))
        #else
            // The form styles the second line as the row's subtitle.
            Toggle(isOn: isOn) {
                Text(skill.name)
                Text(skill.description).lineLimit(2)
            }
        #endif
    }

    private var isOn: Binding<Bool> {
        Binding(
            get: { skill.enabled },
            set: { enabled in
                if !enabled, let askToTurnOff { askToTurnOff() } else { list.setEnabled(enabled, for: skill) }
            })
    }

    /// Where the skill came from, in words.
    private var origin: String {
        switch skill.provenance {
        case "hub": String(localized: "Installed from the skills hub")
        case "bundled": String(localized: "Comes with Hermes")
        case "external": String(localized: "From a shared skills folder")
        default: String(localized: "Written for this Bot")
        }
    }
}
