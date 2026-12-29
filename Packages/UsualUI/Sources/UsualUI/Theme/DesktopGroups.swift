import SwiftUI

#if os(macOS)
    import SwiftUI

    /// Keeps a section's identity, focus, controls and proxies when new rows arrive.
    struct DesktopGroupedForm: FormStyle {
        var inset: CGFloat = 16

        func makeBody(configuration: Configuration) -> some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(sections: configuration.content) { section in
                        VStack(alignment: .leading, spacing: 7) {
                            if !section.header.isEmpty {
                                section.header
                                    .desktopType(.label).textCase(nil)
                                    .padding(.horizontal, 4)
                            }
                            if !section.content.isEmpty {
                                VStack(alignment: .leading, spacing: 0) {
                                    ForEach(section.content) { row in
                                        if row.id != section.content.first?.id {
                                            DesktopRule().padding(.horizontal, 14)
                                        }
                                        row
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                            .padding(.horizontal, 14)
                                            .padding(.vertical, 11)
                                            .contentShape(Rectangle())
                                    }
                                }
                                .desktopLayer(.inset, in: RoundedRectangle(cornerRadius: DesktopTokens.floatRadius))
                            }
                            if !section.footer.isEmpty {
                                section.footer
                                    .desktopType(.caption).fixedSize(horizontal: false, vertical: true)
                                    .padding(.horizontal, 4)
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(inset)
            }
            .foregroundStyle(Theme.ink)
            .background(DesktopTokens.dialogFloating)
            .scrollBounceBehavior(.basedOnSize)
            .thinScroller()
        }
    }

    /// The same selectable row works in a short sheet and in a resizable window. Fall back to a
    /// menu when even one of the tab names would be truncated.
    struct DesktopTabs<Choice: Hashable>: View {
        let title: LocalizedStringKey
        let values: [Choice]
        @Binding var selection: Choice
        let label: (Choice) -> Text
        @FocusState private var focused: Choice?
        @Environment(\.layoutDirection) private var direction
        @Environment(\.accessibilityReduceMotion) private var reduced
        @Namespace private var indicator

        var body: some View {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 4) {
                    ForEach(values, id: \.self) { value in
                        let chosen = value == selection
                        Button {
                            selection = value
                        } label: {
                            label(value).lineLimit(1).fixedSize()
                                .scaledFont(size: 14, weight: .medium)
                                .foregroundStyle(chosen ? Theme.ink : Theme.secondaryInk)
                                .padding(.horizontal, 12)
                                .zoomedFrame(minHeight: DesktopTokens.tabHeight)
                                .background {
                                    if chosen {
                                        Capsule().fill(Theme.ink.opacity(0.09))
                                            .matchedGeometryEffect(id: "selection", in: indicator)
                                    }
                                }
                                .contentShape(Capsule())
                        }
                        .buttonStyle(.clickable)
                        .hoverHighlight(in: Capsule())
                        .desktopFocusRing(in: Capsule(), inside: true)
                        .focused($focused, equals: value)
                        .accessibilityAddTraits(chosen ? .isSelected : [])
                        .onKeyPress(.leftArrow) { move(from: value, by: direction == .leftToRight ? -1 : 1) }
                        .onKeyPress(.rightArrow) { move(from: value, by: direction == .leftToRight ? 1 : -1) }
                    }
                }
                .fixedSize()
                .animation(reduced ? nil : DesktopMotion.reveal(), value: selection)
                .accessibilityElement(children: .contain)
                .accessibilityLabel(Text(title))

                Picker(title, selection: $selection) {
                    ForEach(values, id: \.self) { choice in label(choice).tag(choice) }
                }
                .labelsHidden().pickerStyle(.menu).accessibilityLabel(Text(title))
            }
        }

        private func move(from item: Choice, by delta: Int) -> KeyPress.Result {
            guard let index = values.firstIndex(of: item), values.count > 1 else { return .ignored }
            let next = values[(index + delta + values.count) % values.count]
            selection = next
            focused = next
            return .handled
        }
    }
#endif

extension View {
    @ViewBuilder func clientForm() -> some View {
        #if os(macOS)
            formStyle(DesktopGroupedForm())
        #else
            formStyle(.grouped)
        #endif
    }
}
