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
                .containerValue(\.formRowIsField, true)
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

/// A line across, the app's own on the Mac.
struct DesktopRuleLine: View {
    var body: some View {
        #if os(macOS)
            DesktopRule()
        #else
            Divider()
        #endif
    }
}

extension View {
    /// The icon at the end of a section's header, such as New Routine's plus: a round target on the
    /// Mac that doesn't make the header taller.
    @ViewBuilder func headerIconButton() -> some View {
        #if os(macOS)
            labelStyle(.iconOnly)
                .menuStyle(.button)
                .menuIndicator(.hidden)
                .buttonStyle(DesktopIconButtonStyle(side: 28))
                .desktopFocusRing(in: Circle())
                .zoomedPadding(.vertical, -4)
                .zoomedPadding(.trailing, -6)
        #else
            labelStyle(.iconOnly)
                .buttonStyle(.borderless)
                .menuStyle(.button)
                .menuIndicator(.hidden)
                .clickable()
        #endif
    }
}

extension View {
    /// An icon in a row, such as Edit or Remove: a round target with its wash on the Mac.
    @ViewBuilder func rowIconButton() -> some View {
        #if os(macOS)
            labelStyle(.iconOnly)
                .buttonStyle(DesktopIconButtonStyle(side: 28))
                .desktopFocusRing(in: Circle())
        #else
            labelStyle(.iconOnly)
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(.secondary)
        #endif
    }
}

/// The arrow at the end of a row that opens something. It turns with the language.
struct RowChevron: View {
    var body: some View {
        Image(systemName: "chevron.forward")
            #if os(macOS)
                .scaledFont(size: 11.5, weight: .medium)
            #else
                .imageScale(.small)
            #endif
            .foregroundStyle(Theme.secondaryInk)
            .accessibilityHidden(true)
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
                    .scaledFont(size: 12.5, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                control()
            }
            .containerValue(\.formRowIsField, true)
        #else
            control()
        #endif
    }
}
