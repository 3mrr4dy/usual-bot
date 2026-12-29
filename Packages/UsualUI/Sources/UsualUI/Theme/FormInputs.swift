import SwiftUI

// A form's count, time and short list of choices. On the Mac they're the web's, which grow with the
// zoom; the system's steppers, radio buttons and date pickers keep their size. iPhone has its own.

/// A number to step up and down.
struct CountStepper<Name: View>: View {
    @Binding var value: Int
    let range: ClosedRange<Int>
    @ViewBuilder let name: () -> Name

    var body: some View {
        #if os(macOS)
            LabeledContent {
                HStack(spacing: 0) {
                    step("minus", by: -1)
                    Capsule().fill(DesktopFormControls.fieldEdge).zoomedFrame(width: 1, height: 16)
                    step("plus", by: 1)
                }
                .background(Theme.ink.opacity(0.06), in: Capsule())
            } label: {
                name()
            }
            .accessibilityRepresentation { Stepper(value: $value, in: range, label: name) }
        #else
            Stepper(value: $value, in: range, label: name)
        #endif
    }

    #if os(macOS)
        private func step(_ symbol: String, by amount: Int) -> some View {
            Button {
                value = min(max(value + amount, range.lowerBound), range.upperBound)
            } label: {
                Image(systemName: symbol)
                    .scaledFont(size: 12, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .zoomedFrame(width: 34, height: 30)
                    .contentShape(Capsule())
            }
            .buttonStyle(.clickable)
            .hoverHighlight(in: Capsule())
            .desktopFocusRing(in: Capsule(), inside: true)
            .buttonRepeatBehavior(.enabled)
            .disabled(!range.contains(value + amount))
        }
    #endif
}

/// A few choices, all in view: radio buttons on the Mac. iPhone, which has none, gets a menu.
/// `options` are `Text`s with a `tag`, as a `Picker` takes them.
struct RadioChoices<Value: Hashable, Options: View>: View {
    let title: LocalizedStringKey
    @Binding var selection: Value
    @ViewBuilder let options: () -> Options

    var body: some View {
        #if os(macOS)
            DesktopRadios(selection: $selection, options: options())
                .accessibilityRepresentation { picker.pickerStyle(.radioGroup) }
        #else
            picker.pickerStyle(.menu)
        #endif
    }

    private var picker: some View {
        Picker(title, selection: $selection, content: options)
    }
}

/// A time of day.
struct TimeField: View {
    let title: Text
    @Binding var selection: Date

    var body: some View {
        #if os(macOS)
            LabeledContent {
                DesktopTimeField(selection: $selection, title: title)
            } label: {
                title
            }
        #else
            DatePicker(selection: $selection, displayedComponents: .hourAndMinute) { title }.clickable()
        #endif
    }
}

#if os(macOS)
    import AppKit

    private struct DesktopRadios<Value: Hashable, Options: View>: View {
        @Binding var selection: Value
        let options: Options
        @FocusState private var isFocused: Bool
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            Group(subviews: options) { all in
                let values = all.compactMap { $0.containerValues.tag(for: Value.self) }
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(all) { option in
                        if let value = option.containerValues.tag(for: Value.self) {
                            row(option, value: value)
                        }
                    }
                }
                // One stop for Tab; the arrows choose.
                .focusable(interactions: .activate)
                .focused($isFocused)
                .focusEffectDisabled()
                .onKeyPress(keys: [.upArrow, .downArrow], phases: [.down, .repeat]) { press in
                    selection = segmentAfter(selection, by: press.key == .upArrow ? -1 : 1, in: values)
                    return .handled
                }
            }
            .opacity(isEnabled ? 1 : 0.5)
        }

        private func row(_ option: Subview, value: Value) -> some View {
            let isOn = value == selection
            return Button {
                selection = value
            } label: {
                HStack(spacing: 10) {
                    Circle()
                        .strokeBorder(isOn ? DesktopFormControls.switchOn : Theme.secondaryInk.opacity(0.6), lineWidth: 1)
                        .overlay {
                            if isOn { Circle().fill(DesktopFormControls.switchOn).padding(4) }
                        }
                        .zoomedFrame(width: 16, height: 16)
                        .controlFocusRing(isFocused && isOn, in: Circle())
                    option.scaledFont(size: 14).foregroundStyle(Theme.ink)
                    Spacer(minLength: 0)
                }
                .zoomedFrame(minHeight: 30)
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .focusable(false)
        }
    }

    /// The system's hours and minutes, typed or stepped with the arrows, in the web's box.
    private struct DesktopTimeField: View {
        @Binding var selection: Date
        let title: Text
        @Zoomed private var radius: CGFloat = 10
        @Environment(\.windowZoom) private var zoom
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            TimeDigits(selection: $selection, points: 14 * Zoom.factor(zoom))
                .fixedSize()
                .padding(.horizontal, 12)
                .zoomedFrame(minHeight: 36)
                .background { SettingsFieldFill() }
                .contentShape(RoundedRectangle(cornerRadius: radius))
                .opacity(isEnabled ? 1 : 0.5)
                .accessibilityLabel(title)
        }
    }

    private struct TimeDigits: NSViewRepresentable {
        @Binding var selection: Date
        let points: CGFloat

        func makeCoordinator() -> Coordinator { Coordinator() }

        func makeNSView(context: Context) -> NSDatePicker {
            let picker = NSDatePicker()
            picker.datePickerStyle = .textField
            picker.datePickerElements = .hourMinute
            picker.isBezeled = false
            picker.isBordered = false
            picker.drawsBackground = false
            picker.textColor = .labelColor
            picker.target = context.coordinator
            picker.action = #selector(Coordinator.changed(_:))
            return picker
        }

        func updateNSView(_ picker: NSDatePicker, context: Context) {
            context.coordinator.change = { selection = $0 }
            let font = NSFont.monospacedDigitSystemFont(ofSize: points, weight: .regular)
            if picker.font != font {
                picker.font = font
                picker.invalidateIntrinsicContentSize()
            }
            if picker.dateValue != selection { picker.dateValue = selection }
            picker.isEnabled = context.environment.isEnabled
        }

        @MainActor final class Coordinator: NSObject {
            var change: (Date) -> Void = { _ in }
            @objc func changed(_ picker: NSDatePicker) { change(picker.dateValue) }
        }
    }
#endif
