import SwiftUI

// The Mac's boxed fields and soft buttons (`DesktopFormControls`) for a form's rows. An iPhone form
// boxes its rows itself, so there these change nothing.

extension View {
    /// A text field or editor in a form's row. Its own label is left to VoiceOver: say what it's
    /// for with a prompt, a section header or `FormRowLabel`.
    @ViewBuilder func formRowField(_ state: FormFieldState = .normal) -> some View {
        #if os(macOS)
            // An editor's own background would square off the box.
            scrollContentBackground(.hidden).labelsHidden().formField(state)
        #else
            self
        #endif
    }

    /// A row's own small action, such as Add File: words on iPhone, a soft pill on the Mac.
    @ViewBuilder func formRowButton() -> some View {
        #if os(macOS)
            buttonStyle(.clickable(.bordered))
        #else
            buttonStyle(.clickable(.borderless))
        #endif
    }
}

/// A row's label above its control on the Mac, as on the web. An iPhone row shows only the control.
struct FormRowLabel<Control: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder let control: () -> Control

    init(_ title: LocalizedStringKey, @ViewBuilder control: @escaping () -> Control) {
        self.title = title
        self.control = control
    }

    var body: some View {
        #if os(macOS)
            VStack(alignment: .leading, spacing: 6) {
                // The control has the same name for VoiceOver.
                Text(title)
                    .scaledFont(size: 13, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .accessibilityHidden(true)
                control()
            }
        #else
            control()
        #endif
    }
}
