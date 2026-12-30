#if os(iOS)
    import HermesKit
    import SwiftUI

    /// The model a new session will run on and how hard it thinks, over the message box. Opens
    /// `PhoneStartModelSheet`.
    struct PhoneStartModelButton: View {
        let settings: StartSettings
        /// The Bot's model as the roster has it, until its catalog is read.
        let saved: String?
        let action: () -> Void
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            Button(action: action) {
                HStack(spacing: 6) {
                    Text(verbatim: name).foregroundStyle(Theme.ink)
                    if let level = settings.reasoning {
                        Text(verbatim: StartLevels.name(of: level, in: settings))
                            .foregroundStyle(Theme.secondaryInk)
                    }
                    Image(systemName: "chevron.up")
                        .scaledFont(size: 10, weight: .semibold)
                        .foregroundStyle(Theme.secondaryInk)
                        .accessibilityHidden(true)
                }
                .scaledFont(size: 14, weight: .medium)
                .lineLimit(1)
                .padding(.horizontal, 14)
                .zoomedFrame(minHeight: 34)
                .background { Color.clear.glassEffect(.regular.interactive(), in: Capsule()) }
                // Drawn small, and as easy to hit as the box's buttons.
                .padding(.vertical, 5)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .opacity(isEnabled ? 1 : 0.5)
            .animation(.smooth(duration: 0.2), value: settings.model)
            .accessibilityLabel(Text("Model: \(name)"))
            .accessibilityValue(Text(verbatim: settings.reasoning.map { StartLevels.name(of: $0, in: settings) } ?? ""))
            .accessibilityHint(Text("Chooses the model and thinking for this session"))
        }

        private var name: String {
            (settings.model?.name ?? saved).map(ModelControls.short) ?? String(localized: "Model")
        }
    }

    /// The model and thinking level for the session about to start: a wheel of the provider's models,
    /// the levels the one chosen takes, and every other model behind More. It changes no defaults.
    struct PhoneStartModelSheet: View {
        let settings: StartSettings
        let botName: String
        @Environment(\.dismiss) private var dismiss

        var body: some View {
            NavigationStack {
                Group {
                    if let model = settings.model {
                        chooser(model)
                    } else if settings.isLoading {
                        ProgressView()
                    } else {
                        ContentUnavailableView {
                            Label("Couldn't load the models", systemImage: "cpu")
                        } description: {
                            Text(verbatim: settings.problem ?? "")
                        } actions: {
                            Button("Try Again") { Task { await settings.load() } }
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .navigationTitle("Model")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button {
                            dismiss()
                        } label: {
                            Image(systemName: "xmark")
                        }
                        .accessibilityLabel(Text("Close"))
                    }
                    if !settings.providers.isEmpty {
                        ToolbarItem(placement: .primaryAction) {
                            NavigationLink("More") { PhoneStartModelList(settings: settings) }
                        }
                    }
                }
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .task { await settings.load() }
        }

        private func chooser(_ model: StartModel) -> some View {
            ScrollView {
                VStack(spacing: 16) {
                    Picker("Model", selection: Binding(get: { model }, set: settings.setModel)) {
                        ForEach(shortlist(model), id: \.self) { model in
                            Text(verbatim: ModelControls.short(model.name)).tag(model)
                        }
                    }
                    .pickerStyle(.wheel)
                    .labelsHidden()
                    .frame(height: 150)
                    .clipped()
                    StartLevels(settings: settings)
                        // Another model's levels are another scale.
                        .id(model)
                    footer
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 24)
            }
            .scrollBounceBehavior(.basedOnSize)
        }

        /// The chosen model's provider. A long catalog keeps to its start: More has them all.
        private func shortlist(_ current: StartModel) -> [StartModel] {
            let names = settings.providers.first { $0.slug == current.provider }?.models ?? []
            let shown = names.prefix(12).map { StartModel(name: $0, provider: current.provider) }
            return shown.contains(current) ? shown : [current] + shown
        }

        private var footer: some View {
            VStack(spacing: 10) {
                if let problem = settings.problem {
                    Text(verbatim: problem).foregroundStyle(Theme.needsYouInk).naturalTextDirection()
                }
                Text("For this session only. \(botName)'s defaults stay as they are.")
                    .foregroundStyle(Theme.secondaryInk)
                if settings.isPicked {
                    Button("Use \(botName)'s Defaults") {
                        withAnimation(.smooth(duration: 0.25)) { settings.reset() }
                    }
                    .buttonStyle(.glass)
                    .transition(.opacity)
                }
            }
            .scaledFont(size: 13)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
        }
    }

    /// The levels a model takes, weakest first, one press each. Nothing is filled until you pick: the
    /// Bot's own level isn't in its catalog, so it reads "Default".
    struct StartLevels: View {
        let settings: StartSettings

        static func name(of level: ReasoningLevel, in settings: StartSettings) -> String {
            settings.label(of: level) ?? ModelControls.name(of: level)
        }

        var body: some View {
            switch settings.thinking {
            case .none: EmptyView()
            case .managed: heading(Text("Managed by provider"), isPicked: false)
            case .fixed(let level): heading(Text(verbatim: Self.name(of: level, in: settings)), isPicked: false)
            case .choice(let levels) where levels.contains(.enabled): toggle(levels)
            case .choice(let levels): scale(levels)
            }
        }

        private func heading(_ value: Text, isPicked: Bool) -> some View {
            HStack {
                Text("Thinking").foregroundStyle(Theme.ink)
                Spacer(minLength: 12)
                value.foregroundStyle(isPicked ? Theme.ink : Theme.secondaryInk)
            }
            .scaledFont(size: 16)
            .lineLimit(1)
            .accessibilityElement(children: .combine)
        }

        /// On or off, and neither until you pick: what the Bot has saved isn't in its catalog.
        private func toggle(_ levels: [ReasoningLevel]) -> some View {
            VStack(spacing: 10) {
                heading(
                    settings.reasoning.map { Text(verbatim: Self.name(of: $0, in: settings)) } ?? Text("Default"),
                    isPicked: settings.reasoning != nil)
                Picker(
                    "Thinking",
                    selection: Binding(
                        get: { settings.reasoning }, set: { if let level = $0 { settings.setReasoning(level) } })
                ) {
                    ForEach(levels, id: \.self) { level in
                        Text(verbatim: Self.name(of: level, in: settings)).tag(Optional(level))
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
            }
        }

        private func scale(_ levels: [ReasoningLevel]) -> some View {
            let picked = settings.reasoning
            let at = picked.flatMap(levels.firstIndex(of:)) ?? -1
            return VStack(spacing: 2) {
                heading(
                    picked.map { Text(verbatim: Self.name(of: $0, in: settings)) } ?? Text("Default"),
                    isPicked: picked != nil)
                HStack(spacing: 4) {
                    ForEach(Array(levels.enumerated()), id: \.element) { index, level in
                        Button {
                            withAnimation(.smooth(duration: 0.2)) { settings.setReasoning(level) }
                        } label: {
                            Capsule()
                                .fill(Theme.ink.opacity(index == at ? 1 : index < at ? 0.4 : 0.12))
                                .frame(height: 8)
                                .frame(maxWidth: .infinity, minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text(verbatim: Self.name(of: level, in: settings)))
                        .accessibilityAddTraits(index == at ? .isSelected : [])
                    }
                }
                HStack {
                    if let lowest = levels.first { Text(verbatim: Self.name(of: lowest, in: settings)) }
                    Spacer(minLength: 12)
                    if let highest = levels.last { Text(verbatim: Self.name(of: highest, in: settings)) }
                }
                .scaledFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
                if picked == nil, let level = settings.recommended {
                    Text("This model's own default is \(Self.name(of: level, in: settings)).")
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                        .padding(.top, 6)
                }
            }
            .sensoryFeedback(.selection, trigger: picked)
        }
    }

    /// Every model the Bot's profile can use, by provider, with a search over all of them.
    private struct PhoneStartModelList: View {
        let settings: StartSettings
        @State private var query = ""
        @Environment(\.dismiss) private var dismiss

        var body: some View {
            let groups = groups
            List {
                ForEach(groups, id: \.provider.id) { group in
                    Section {
                        ForEach(group.models, id: \.self) { row($0) }
                    } header: {
                        Text(verbatim: group.provider.name)
                    }
                }
            }
            .overlay {
                if groups.isEmpty { ContentUnavailableView.search(text: query) }
            }
            .searchable(text: $query, prompt: Text("Search models"))
            .navigationTitle("All Models")
            .navigationBarTitleDisplayMode(.inline)
        }

        private func row(_ model: StartModel) -> some View {
            Button {
                settings.setModel(model)
                dismiss()
            } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: ModelControls.short(model.name)).foregroundStyle(Theme.ink)
                        if model == settings.standard {
                            Text("Default").scaledFont(size: 13).foregroundStyle(Theme.secondaryInk)
                        }
                    }
                    Spacer(minLength: 12)
                    if model == settings.model {
                        Image(systemName: "checkmark").foregroundStyle(Theme.ink).accessibilityHidden(true)
                    }
                }
                .contentShape(Rectangle())
            }
            .accessibilityAddTraits(model == settings.model ? .isSelected : [])
        }

        /// The session's provider first, each narrowed by the search's words.
        private var groups: [(provider: StartProvider, models: [StartModel])] {
            let words = query.lowercased().split(separator: " ").map(String.init)
            let current = settings.model?.provider
            let ordered =
                settings.providers.filter { $0.slug == current } + settings.providers.filter { $0.slug != current }
            return ordered.compactMap { provider in
                let models = provider.models.filter { model in
                    let text = "\(model) \(ModelControls.short(model)) \(provider.name)".lowercased()
                    return words.allSatisfy(text.contains)
                }
                if models.isEmpty { return nil }
                return (provider, models.map { StartModel(name: $0, provider: provider.slug) })
            }
        }
    }
#endif
