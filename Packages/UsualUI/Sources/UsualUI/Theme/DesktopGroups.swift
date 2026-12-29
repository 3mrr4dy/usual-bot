import SwiftUI

#if os(macOS)

    /// Keeps a section's identity, focus, controls and proxies when new rows arrive. Rows sit on a
    /// card; a section of fields has none, as the web's sheets do, so no box is inside a box.
    struct DesktopGroupedForm: FormStyle {
        var inset: CGFloat = 16
        /// Lines between rows. The profile's cards have none.
        var ruled = true
        /// The widest it goes, centred in a wider window.
        var column: CGFloat?
        var backdrop = DesktopTokens.dialogFloating

        func makeBody(configuration: Configuration) -> some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    ForEach(sections: configuration.content) { DesktopFormGroup(section: $0, ruled: ruled) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .zoomedPadding(.all, inset)
                .zoomedFrame(maxWidth: column)
                .frame(maxWidth: .infinity)
            }
            .labeledContentStyle(SettingsRowStyle())
            .environment(\.formRowRoom, DesktopFormRowRoom(height: 40, vertical: ruled ? 10 : 8))
            .foregroundStyle(Theme.ink)
            .background(backdrop)
            .scrollBounceBehavior(.basedOnSize)
            .thinScroller()
        }
    }

    private struct DesktopFormGroup: View {
        let section: SectionConfiguration
        let ruled: Bool
        @Zoomed private var radius: CGFloat = DesktopTokens.floatRadius

        /// The rows stand on the page itself: asked for, or fields, which have boxes of their own.
        private var isBare: Bool {
            if section.containerValues.settingsIsBare { return true }
            let rows = section.content
            if rows.contains(where: { $0.containerValues.settingsIsBare }) { return true }
            return rows.contains { $0.containerValues.formRowIsField }
                && !rows.contains { $0.containerValues.formRowIsFlush }
        }

        var body: some View {
            let bare = isBare
            VStack(alignment: .leading, spacing: 6) {
                if !section.header.isEmpty {
                    section.header
                        .desktopType(.detail).textCase(nil)
                        .zoomedPadding(.horizontal, bare ? 2 : DesktopFormRowRoom.inset)
                }
                if bare {
                    VStack(alignment: .leading, spacing: 14) {
                        ForEach(section.content) { $0.frame(maxWidth: .infinity, alignment: .leading) }
                    }
                    .scaledFont(size: 14)
                } else if !section.content.isEmpty {
                    let card = RoundedRectangle(cornerRadius: radius, style: .continuous)
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(section.content) { row in
                            if ruled, row.id != section.content.first?.id {
                                DesktopRule().zoomedPadding(.horizontal, DesktopFormRowRoom.inset)
                            }
                            DesktopFormRow(row: row)
                        }
                    }
                    .scaledFont(size: 14)
                    .zoomedPadding(.vertical, ruled ? 0 : 4)
                    .clipShape(card)
                    .desktopLayer(.inset, in: card)
                }
                if !section.footer.isEmpty {
                    section.footer
                        .desktopType(.caption).fixedSize(horizontal: false, vertical: true)
                        .zoomedPadding(.horizontal, bare ? 2 : DesktopFormRowRoom.inset)
                }
            }
        }
    }

    // MARK: - Rows

    /// The room a form gives each row on a card. Settings' rows are taller than a panel's.
    struct DesktopFormRowRoom {
        var height: CGFloat = 40
        var vertical: CGFloat = 8
        static let inset: CGFloat = 14
    }

    extension EnvironmentValues {
        @Entry var formRowRoom = DesktopFormRowRoom()
    }

    extension ContainerValues {
        /// The row fills the card from edge to edge and pads itself, so its wash does too.
        @Entry var formRowIsFlush = false
        /// The row is a field in a box of its own.
        @Entry var formRowIsField = false
    }

    /// One row on a card, in the room its form gives.
    struct DesktopFormRow: View {
        let row: Subview

        var body: some View {
            if row.containerValues.formRowIsFlush {
                row.frame(maxWidth: .infinity, alignment: .leading)
            } else {
                row.modifier(FormRowSpace())
            }
        }
    }

    private struct FormRowSpace: ViewModifier {
        var trailing = true
        @Environment(\.formRowRoom) private var room

        func body(content: Content) -> some View {
            content
                .zoomedPadding(.vertical, room.vertical)
                .frame(maxWidth: .infinity, alignment: .leading)
                .zoomedFrame(minHeight: room.height)
                .zoomedPadding(trailing ? .horizontal : .leading, DesktopFormRowRoom.inset)
        }
    }

    /// The wash across a whole row under the pointer, and the fill while what it opens shows.
    private struct FormRowWash: ViewModifier {
        let isOn: Bool
        let isHovered: Bool
        var isPressed = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        func body(content: Content) -> some View {
            content
                .background {
                    ZStack {
                        if isOn {
                            Theme.selection
                        } else if isHovered {
                            WhileActive { Theme.ink.opacity(isPressed ? 0.09 : 0.05) }
                        }
                    }
                    .animation(DesktopControls.fade(reduceMotion), value: isHovered)
                    .animation(DesktopControls.fade(reduceMotion), value: isOn)
                }
                .contentShape(Rectangle())
        }
    }

    /// A form's row that is a button: all of it takes the click.
    private struct DesktopFormRowStyle: ButtonStyle {
        let isOn: Bool
        /// With a switch after it, the row around both draws the wash (`formRowHover`).
        let sharesRow: Bool

        func makeBody(configuration: Configuration) -> some View {
            Row(configuration: configuration, isOn: isOn, sharesRow: sharesRow)
        }

        private struct Row: View {
            let configuration: ButtonStyleConfiguration
            let isOn: Bool
            let sharesRow: Bool
            @State private var isOver = false
            @Environment(\.isEnabled) private var isEnabled

            var body: some View {
                configuration.label
                    .modifier(FormRowSpace(trailing: !sharesRow))
                    .modifier(
                        FormRowWash(
                            isOn: isOn && !sharesRow, isHovered: isOver && isEnabled && !sharesRow,
                            isPressed: configuration.isPressed)
                    )
                    .opacity(isEnabled ? 1 : 0.5)
                    .onHover { isOver = $0 }
                    .clickable()
            }
        }
    }

    private struct FormRowHover: ViewModifier {
        let isOn: Bool
        @State private var isOver = false

        func body(content: Content) -> some View {
            content
                .zoomedPadding(.trailing, DesktopFormRowRoom.inset)
                .modifier(FormRowWash(isOn: isOn, isHovered: isOver))
                .onHover { isOver = $0 }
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
    /// `ruled` and `column` are the Mac's (`DesktopGroupedForm`).
    @ViewBuilder func clientForm(ruled: Bool = true, column: CGFloat? = nil, isPage: Bool = false) -> some View {
        #if os(macOS)
            formStyle(
                DesktopGroupedForm(
                    ruled: ruled, column: column, backdrop: isPage ? Theme.pane : DesktopTokens.dialogFloating))
        #else
            formStyle(.grouped)
        #endif
    }

    /// A button that is a form's whole row. On the Mac the row answers the pointer from edge to
    /// edge, and stays filled while `isOn`.
    @ViewBuilder func formRowOpens(isOn: Bool = false) -> some View {
        #if os(macOS)
            buttonStyle(DesktopFormRowStyle(isOn: isOn, sharesRow: false))
                .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
                .containerValue(\.formRowIsFlush, true)
        #else
            buttonStyle(.clickable)
        #endif
    }

    /// The button in a row that ends with a switch. The row itself wears `formRowHover`.
    @ViewBuilder func formRowPart() -> some View {
        #if os(macOS)
            buttonStyle(DesktopFormRowStyle(isOn: false, sharesRow: true))
                .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
        #else
            buttonStyle(.clickable)
        #endif
    }

    @ViewBuilder func formRowHover(isOn: Bool = false) -> some View {
        #if os(macOS)
            modifier(FormRowHover(isOn: isOn)).containerValue(\.formRowIsFlush, true)
        #else
            self
        #endif
    }

    /// The type of a form's rows and pages. The Mac's sizes are the web's, which its own text styles
    /// (10 pt captions) fall short of, and grow with the zoom. iPhone keeps the text style.
    @ViewBuilder func clientFont(_ style: Font.TextStyle, weight: Font.Weight? = nil) -> some View {
        #if os(macOS)
            scaledFont(size: DesktopTextStyle.size(style), weight: weight ?? (style == .headline ? .semibold : nil))
        #else
            font(weight.map { Font.system(style).weight($0) } ?? .system(style))
        #endif
    }

    /// Points where the two differ: the web's on the Mac, larger on iPhone.
    func clientFont(size mac: CGFloat, phone: CGFloat, weight: Font.Weight? = nil, design: Font.Design? = nil)
        -> some View
    {
        #if os(macOS)
            scaledFont(size: mac, weight: weight, design: design)
        #else
            scaledFont(size: phone, weight: weight, design: design)
        #endif
    }
}

#if os(macOS)
    enum DesktopTextStyle {
        static func size(_ style: Font.TextStyle) -> CGFloat {
            switch style {
            case .largeTitle: 26
            case .title: 22
            case .title2: 20
            case .title3: 17
            case .headline, .body: 14
            case .callout: 13
            case .subheadline: 12.5
            default: 12
            }
        }
    }
#endif
