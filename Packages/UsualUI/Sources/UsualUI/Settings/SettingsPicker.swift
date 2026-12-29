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
                DesktopSelect(selection: $selection, options: options, name: name)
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

extension View {
    /// A text field in a settings row: the web's box on the Mac, bare on iPhone as its form has it.
    @ViewBuilder func settingsField(maxWidth: CGFloat? = nil) -> some View {
        #if os(macOS)
            formField().zoomedFrame(maxWidth: maxWidth)
        #else
            self
        #endif
    }
}
