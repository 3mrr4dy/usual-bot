#if os(macOS)
    import SwiftUI

    /// A Settings page on the Mac, as the web draws one: its title in a bar that shrinks once you
    /// scroll, then each section's name, its rows on a card, and its note. The sections themselves
    /// are the ones iPhone's grouped form shows.
    struct SettingsCardsStyle: FormStyle {
        func makeBody(configuration: Configuration) -> some View {
            SettingsCards(content: configuration.content)
                .labeledContentStyle(SettingsRowStyle())
                .desktopFormDefaults()
                .progressViewStyle(DesktopProgressStyle())
        }
    }

    enum SettingsLook {
        static let cardRadius: CGFloat = 15
        static let rowHeight: CGFloat = 56
        static let inset: CGFloat = 14
        static let bar: CGFloat = 52

        /// The web's `clamp(16px, 10vw - 62px, 32px)`, from the page's own width.
        static func gutter(page width: CGFloat) -> CGFloat {
            min(max((width + SettingsShellLook.column) * 0.1 - 62, 16), 32)
        }
    }

    private struct SettingsCards<Content: View>: View {
        let content: Content
        @State private var isScrolled = false
        @State private var width: CGFloat = 0
        @AccessibilityFocusState private var found: SettingsGroup?
        @Environment(\.settingsTarget) private var target
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            ScrollViewReader { scroller in
                ScrollView {
                    VStack(alignment: .leading, spacing: 24) {
                        ForEach(sections: content) { section in
                            SettingsCard(section: section, found: $found)
                        }
                    }
                    .frame(maxWidth: 760, alignment: .leading)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, SettingsLook.gutter(page: width))
                    .padding(.top, 16)
                    .padding(.bottom, 32)
                }
                .scrollBounceBehavior(.basedOnSize)
                .thinScroller()
                .onScrollGeometryChange(for: Bool.self) {
                    $0.contentOffset.y + $0.contentInsets.top >= 20
                } action: { _, scrolled in
                    isScrolled = scrolled
                }
                .safeAreaInset(edge: .top, spacing: 0) {
                    SettingsBar(isScrolled: isScrolled, inset: SettingsLook.gutter(page: width) + SettingsLook.inset)
                }
                .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
                .task(id: target) {
                    guard let target else { return }
                    // The page it's on may only now be laying out.
                    try? await Task.sleep(for: .milliseconds(60))
                    guard !Task.isCancelled else { return }
                    withAnimation(DesktopControls.fade(reduceMotion, 0.2)) {
                        scroller.scrollTo(target.group, anchor: .top)
                    }
                    found = target.group
                }
            }
        }
    }

    /// The page's name: large, then small and centred over a hairline once you've scrolled.
    private struct SettingsBar: View {
        let isScrolled: Bool
        let inset: CGFloat
        @Environment(\.settingsTitle) private var title
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            if let title {
                ZStack {
                    Text(title)
                        .scaledFont(size: 22, weight: .semibold)
                        .frame(maxWidth: 760 - SettingsLook.inset * 2, alignment: .leading)
                        .frame(maxWidth: .infinity)
                        .padding(.horizontal, inset)
                        .opacity(isScrolled ? 0 : 1)
                        .accessibilityAddTraits(.isHeader)
                    Text(title)
                        .scaledFont(size: 14, weight: .semibold)
                        .opacity(isScrolled ? 1 : 0)
                        // The large one speaks for both.
                        .accessibilityHidden(true)
                }
                .lineLimit(1)
                .foregroundStyle(Theme.ink)
                .frame(height: SettingsLook.bar)
                .background { Theme.pane.ignoresSafeArea(edges: .top) }
                .overlay(alignment: .bottom) { DesktopRule().opacity(isScrolled ? 1 : 0) }
                .animation(DesktopControls.fade(reduceMotion, 0.15), value: isScrolled)
            }
        }
    }

    private struct SettingsCard: View {
        let section: SectionConfiguration
        let found: AccessibilityFocusState<SettingsGroup?>.Binding

        /// On the section, or, where a view of several gave it to its rows, on the first of them.
        private var group: SettingsGroup? {
            section.containerValues.settingsGroup ?? section.content.first?.containerValues.settingsGroup
        }

        private var isBare: Bool {
            section.containerValues.settingsIsBare
                || section.content.first?.containerValues.settingsIsBare == true
        }

        var body: some View {
            if let group {
                card.id(group).accessibilityFocused(found, equals: group)
            } else {
                card
            }
        }

        private var card: some View {
            VStack(alignment: .leading, spacing: 8) {
                if !section.header.isEmpty {
                    section.header
                        .scaledFont(size: 14, weight: .medium)
                        .foregroundStyle(Theme.ink)
                        .textCase(nil)
                        .padding(.horizontal, SettingsLook.inset)
                        .accessibilityAddTraits(.isHeader)
                }
                if isBare {
                    section.content
                } else if !section.content.isEmpty {
                    rows
                }
                if !section.footer.isEmpty {
                    section.footer
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, SettingsLook.inset)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .contain)
        }

        private var rows: some View {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(section.content) { row in
                    if row.id != section.content.first?.id {
                        DesktopRule().padding(.horizontal, SettingsLook.inset)
                    }
                    row
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity, minHeight: SettingsLook.rowHeight, alignment: .leading)
                        .padding(.horizontal, SettingsLook.inset)
                }
            }
            .scaledFont(size: 14)
            .foregroundStyle(Theme.ink)
            .background { SettingsCardFill() }
        }
    }

    /// The card: a step off the pane in dark mode, an edge in light, where the two are one colour.
    struct SettingsCardFill: View {
        @Environment(\.colorScheme) private var scheme
        @Environment(\.colorSchemeContrast) private var contrast

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: SettingsLook.cardRadius, style: .continuous)
            shape.fill(Theme.surface)
                .overlay {
                    if contrast == .increased {
                        shape.strokeBorder(Theme.secondaryInk, lineWidth: 1)
                    } else if scheme == .light {
                        shape.strokeBorder(Theme.border, lineWidth: 1)
                    }
                }
                .accessibilityHidden(true)
        }
    }
#endif
