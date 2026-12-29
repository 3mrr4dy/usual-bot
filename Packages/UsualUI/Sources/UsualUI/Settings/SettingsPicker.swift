import SwiftUI

/// A setting with a few choices: its name, and what's chosen in a menu at the end. The web's select
/// on the Mac, the system's row on iPhone. `label` can have a second line.
public struct SettingsPicker<Value: Hashable, Options: View, Name: View>: View {
    @Binding private var selection: Value
    private let options: Options
    private let name: Name

    public init(
        selection: Binding<Value>, @ViewBuilder content: () -> Options, @ViewBuilder label: () -> Name
    ) {
        _selection = selection
        options = content()
        name = label()
    }

    public var body: some View {
        #if os(macOS)
            LabeledContent {
                SettingsMenu(selection: $selection, options: options, name: name)
            } label: {
                name
            }
        #else
            Picker(selection: $selection) { options } label: { name }
        #endif
    }
}

extension SettingsPicker where Name == Text {
    public init(
        _ title: LocalizedStringKey, selection: Binding<Value>, @ViewBuilder content: () -> Options
    ) {
        self.init(selection: selection, content: content) { Text(title) }
    }
}

#if os(macOS)
    private struct SettingsMenu<Value: Hashable, Options: View, Name: View>: View {
        @Binding var selection: Value
        let options: Options
        let name: Name
        @State private var isHovered = false
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            Menu {
                Picker(selection: $selection) { options } label: { name }
                    .pickerStyle(.inline)
                    .labelsHidden()
            } label: {
                HStack(spacing: 6) {
                    chosen.lineLimit(1).truncationMode(.middle)
                    Image(systemName: "chevron.down")
                        .scaledFont(size: 10, weight: .medium)
                        .foregroundStyle(Theme.secondaryInk)
                }
                .scaledFont(size: 14)
                .foregroundStyle(Theme.ink)
                .padding(.leading, 12)
                .padding(.trailing, 10)
                .frame(maxWidth: 260, minHeight: 36)
                .background { SettingsFieldFill(isHovered: isHovered && isEnabled) }
                .contentShape(RoundedRectangle(cornerRadius: 10))
            }
            .menuStyle(.button)
            .buttonStyle(.plain)
            .menuIndicator(.hidden)
            .fixedSize()
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: 10))
            .opacity(isEnabled ? 1 : 0.5)
            .onHover { isHovered = $0 }
            .clickable()
            // A real menu to VoiceOver: its name and what's chosen.
            .accessibilityRepresentation {
                Picker(selection: $selection) { options } label: { name }.pickerStyle(.menu)
            }
        }

        /// The chosen option's own words, by its tag.
        private var chosen: some View {
            Group(subviews: options) { all in
                if let option = all.first(where: { $0.containerValues.tag(for: Value.self) == selection }) {
                    option
                } else {
                    // Something saved that's no longer offered.
                    Text("Choose").foregroundStyle(Theme.secondaryInk)
                }
            }
        }
    }
#endif

extension View {
    /// A text field in a settings row: the web's box on the Mac, bare on iPhone as its form has it.
    @ViewBuilder func settingsField(maxWidth: CGFloat? = nil) -> some View {
        #if os(macOS)
            formField().frame(maxWidth: maxWidth)
        #else
            self
        #endif
    }
}
