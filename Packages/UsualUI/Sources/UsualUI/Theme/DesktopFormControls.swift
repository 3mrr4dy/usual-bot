import SwiftUI

// The app's form controls. On the Mac they're the web app's (`Web/src/components/ui`): its fields,
// switches, checkboxes, sliders, segments and buttons, with its sizes and colours. iPhone keeps the
// system's, so a view can use these on both without asking which it's on.

#if os(macOS)
    enum DesktopFormControls {
        // The web's own names (`styles.css`), for what only its form controls use.
        static let switchOn = DesktopTokens.switchOn
        static let switchOff = DesktopTokens.switchOff
        static let field = DesktopTokens.field
        static let fieldEdge = DesktopTokens.input
        static let dangerFill = DesktopTokens.dangerFill

        static let fieldHeight = DesktopTokens.fieldHeight
        static let fieldRadius = DesktopTokens.radius

        /// More contrast asked for: an edge you can see on what's otherwise a flat fill.
        static func edge(_ contrast: ColorSchemeContrast) -> Color {
            contrast == .increased ? Theme.secondaryInk : .clear
        }
    }

    extension View {
        /// The web's keyboard ring round `shape`, for a control that keeps its own focus.
        func controlFocusRing(_ shown: Bool, in shape: some InsettableShape, color: Color = Theme.newLine)
            -> some View
        {
            modifier(ControlFocusRing(shape: shape, isShown: shown, color: color))
        }

        /// The defaults for a Mac form or sheet: the web's switch, and its button for one that picks
        /// no style. On the form, not the window: a menu's or a toolbar's controls are the system's.
        func desktopFormDefaults() -> some View {
            toggleStyle(.systemSwitch).buttonStyle(.clickable(.bordered))
        }
    }

    private struct ControlFocusRing<Outline: InsettableShape>: ViewModifier {
        let shape: Outline
        let isShown: Bool
        let color: Color
        @Environment(\.colorSchemeContrast) private var contrast

        func body(content: Content) -> some View {
            content.overlay {
                if isShown {
                    shape.inset(by: -3)
                        .strokeBorder(color.opacity(contrast == .increased ? 1 : 0.5), lineWidth: 3)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
        }
    }
#endif

// MARK: - Fields

/// How a field stands. The words for what's wrong go beside it: a red edge alone says nothing to
/// VoiceOver.
enum FormFieldState {
    case normal, invalid
    /// Nothing to type in: selectable text on a quiet fill.
    case readOnly
}

extension View {
    /// A field that stands on its own: `TextField`, `SecureField`, or `Text` for a read-only one.
    /// In a form's row, hide the field's own label and give the row it (`LabeledContent`), or the
    /// box goes round both. The field still needs `textInputTint()`.
    func formField(_ state: FormFieldState = .normal) -> some View {
        modifier(FormField(state: state))
    }
}

private struct FormField: ViewModifier {
    let state: FormFieldState

    #if os(macOS)
        @FocusState private var isFocused: Bool
        @Zoomed private var radius: CGFloat = DesktopFormControls.fieldRadius
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.colorSchemeContrast) private var contrast
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        func body(content: Content) -> some View {
            let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
            content
                .textFieldStyle(.plain)
                .focused($isFocused)
                .scaledFont(size: 14)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .zoomedFrame(minHeight: DesktopFormControls.fieldHeight)
                .background {
                    // The room round the words is the field's too. Behind them, so a click or a drag
                    // in the text is still the text's.
                    shape.fill(state == .readOnly ? Theme.ink.opacity(0.04) : DesktopFormControls.field)
                        .contentShape(shape)
                        .onTapGesture { if state != .readOnly { isFocused = true } }
                }
                .overlay {
                    shape.strokeBorder(edge, lineWidth: 1).allowsHitTesting(false).accessibilityHidden(true)
                }
                .overlay {
                    if isFocused, state != .readOnly {
                        shape.inset(by: -2)
                            .strokeBorder(
                                (state == .invalid ? Theme.danger : Theme.newLine)
                                    .opacity(contrast == .increased ? 1 : 0.35), lineWidth: 2
                            )
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }
                }
                .opacity(isEnabled ? 1 : 0.5)
                .animation(DesktopControls.fade(reduceMotion), value: isFocused)
        }

        private var edge: Color {
            if state == .invalid { return Theme.danger }
            if state == .readOnly { return DesktopFormControls.edge(contrast) }
            if isFocused { return Theme.newLine }
            return contrast == .increased ? Theme.secondaryInk : DesktopFormControls.fieldEdge
        }
    #else
        func body(content: Content) -> some View {
            if state == .readOnly { content } else { content.textFieldStyle(.roundedBorder) }
        }
    #endif
}

// MARK: - Switches and checkboxes

#if os(macOS)
    /// What `.systemSwitch` draws on the Mac: the label where a form puts it, and the web's switch.
    struct DesktopSwitch: View {
        let configuration: ToggleStyleConfiguration
        @Environment(\.labelsVisibility) private var labels

        var body: some View {
            Group {
                if labels == .hidden {
                    SwitchButton(isOn: configuration.$isOn)
                } else {
                    LabeledContent {
                        SwitchButton(isOn: configuration.$isOn)
                    } label: {
                        configuration.label
                    }
                }
            }
            // A real switch to VoiceOver and the rest: its name, its state and its role.
            .accessibilityRepresentation {
                Toggle(isOn: configuration.$isOn) { configuration.label }.toggleStyle(.switch)
            }
        }
    }

    private struct SwitchButton: View {
        @Binding var isOn: Bool
        @FocusState private var isFocused: Bool
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.controlSize) private var controlSize
        @Environment(\.colorSchemeContrast) private var contrast
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            let isSmall = controlSize == .small || controlSize == .mini
            let knob: CGFloat = isSmall ? 16 : 20
            Button {
                isOn.toggle()
            } label: {
                Circle()
                    .fill(.white)
                    .shadow(color: .black.opacity(0.2), radius: 1, y: 1)
                    .zoomedFrame(width: knob, height: knob)
                    .padding(2)
                    // Leading and trailing, so it turns round with the language.
                    .zoomedFrame(width: isSmall ? 32 : 40, height: knob + 4, alignment: isOn ? .trailing : .leading)
                    .background(isOn ? DesktopFormControls.switchOn : DesktopFormControls.switchOff, in: Capsule())
                    .overlay { Capsule().strokeBorder(DesktopFormControls.edge(contrast), lineWidth: 1) }
                    .contentShape(Capsule())
                    .animation(DesktopControls.fade(reduceMotion, 0.15), value: isOn)
            }
            .buttonStyle(.clickable)
            .focused($isFocused)
            .focusEffectDisabled()
            .controlFocusRing(isFocused, in: Capsule())
            .opacity(isEnabled ? 1 : 0.5)
        }
    }

    /// The web's checkbox, its label part of the target.
    struct DesktopCheckboxStyle: ToggleStyle {
        func makeBody(configuration: Configuration) -> some View { Checkbox(configuration: configuration) }

        private struct Checkbox: View {
            let configuration: ToggleStyleConfiguration
            @FocusState private var isFocused: Bool
            @Environment(\.isEnabled) private var isEnabled
            @Environment(\.labelsVisibility) private var labels
            @Environment(\.colorSchemeContrast) private var contrast

            var body: some View {
                Button {
                    configuration.isOn.toggle()
                } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        box
                        if labels != .hidden { configuration.label }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.clickable)
                .focused($isFocused)
                .focusEffectDisabled()
                .opacity(isEnabled ? 1 : 0.5)
                .accessibilityRepresentation {
                    Toggle(isOn: configuration.$isOn) { configuration.label }.toggleStyle(.checkbox)
                }
            }

            private var box: some View {
                let shape = RoundedRectangle(cornerRadius: 5, style: .continuous)
                let isFilled = configuration.isOn || configuration.isMixed
                return ZStack {
                    shape.fill(isFilled ? DesktopFormControls.switchOn : .clear)
                    shape.strokeBorder(
                        isFilled ? .clear : Theme.secondaryInk.opacity(contrast == .increased ? 1 : 0.6), lineWidth: 1)
                    if isFilled {
                        Image(systemName: configuration.isMixed ? "minus" : "checkmark")
                            .zoomedFont(size: 10, weight: .bold)
                            .foregroundStyle(.white)
                    }
                }
                .zoomedFrame(width: 18, height: 18)
                .controlFocusRing(isFocused, in: shape)
                // Its middle on the middle of the label's first line.
                .alignmentGuide(.firstTextBaseline) { $0.height * 0.76 }
            }
        }
    }

    extension ToggleStyle where Self == DesktopCheckboxStyle {
        /// In place of the system's `.checkbox`.
        static var desktopCheckbox: DesktopCheckboxStyle { DesktopCheckboxStyle() }
    }
#endif

// MARK: - Segments

/// One choice of a few, side by side: the web's track with the choice raised on it on the Mac, the
/// system's segments on iPhone. Its segments share its width; `fixedSize()` fits it to their words.
struct SegmentedPicker<Value: Hashable, Segment: View>: View {
    let title: LocalizedStringKey
    @Binding var selection: Value
    let options: [Value]
    @ViewBuilder let segment: (Value) -> Segment

    init(
        _ title: LocalizedStringKey, selection: Binding<Value>, options: [Value],
        @ViewBuilder segment: @escaping (Value) -> Segment
    ) {
        self.title = title
        _selection = selection
        self.options = options
        self.segment = segment
    }

    var body: some View {
        #if os(macOS)
            DesktopSegments(selection: $selection, options: options, segment: segment)
                // A real picker to VoiceOver: its name, each choice and which is chosen.
                .accessibilityRepresentation { system }
        #else
            system
        #endif
    }

    private var system: some View {
        Picker(title, selection: $selection) {
            ForEach(options, id: \.self) { segment($0).tag($0) }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
    }
}

/// The choice an arrow key moves to: `step` along, stopping at the ends.
func segmentAfter<Value: Equatable>(_ selection: Value, by step: Int, in options: [Value]) -> Value {
    guard !options.isEmpty else { return selection }
    guard let index = options.firstIndex(of: selection) else { return options[0] }
    return options[min(max(index + step, 0), options.count - 1)]
}

#if os(macOS)
    private struct DesktopSegments<Value: Hashable, Segment: View>: View {
        @Binding var selection: Value
        let options: [Value]
        let segment: (Value) -> Segment

        @State private var hovered: Value?
        @FocusState private var isFocused: Bool
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.layoutDirection) private var direction
        @Environment(\.colorSchemeContrast) private var contrast

        var body: some View {
            HStack(spacing: 0) {
                ForEach(options, id: \.self) { option in
                    let isOn = option == selection
                    segment(option)
                        .scaledFont(size: 13, weight: .medium)
                        .lineLimit(1)
                        .foregroundStyle(isOn || hovered == option ? Theme.ink : Theme.secondaryInk)
                        .padding(.horizontal, 12)
                        .zoomedFrame(minHeight: DesktopControls.cardButton - 4)
                        .frame(maxWidth: .infinity)
                        .background {
                            if isOn {
                                Capsule().fill(DesktopTokens.segment)
                                    .overlay {
                                        Capsule().strokeBorder(DesktopFormControls.edge(contrast), lineWidth: 1)
                                    }
                                    .shadow(color: .black.opacity(0.12), radius: 1, y: 1)
                            }
                        }
                        .contentShape(Capsule())
                        .onTapGesture { choose(option) }
                        .onHover { over in
                            if over { hovered = option } else if hovered == option { hovered = nil }
                        }
                        .clickable()
                }
            }
            .padding(2)
            .background(Theme.ink.opacity(0.06), in: Capsule())
            .overlay { Capsule().strokeBorder(DesktopFormControls.edge(contrast), lineWidth: 1) }
            .opacity(isEnabled ? 1 : 0.5)
            // One stop for Tab, as a row of radio buttons is; the arrows choose.
            .focusable(interactions: .activate)
            .focused($isFocused)
            .focusEffectDisabled()
            .controlFocusRing(isFocused, in: Capsule())
            .onKeyPress(keys: [.leftArrow, .rightArrow, .home, .end], phases: [.down, .repeat]) { press in
                let forward = direction == .rightToLeft ? -1 : 1
                switch press.key {
                case .leftArrow: choose(segmentAfter(selection, by: -forward, in: options))
                case .rightArrow: choose(segmentAfter(selection, by: forward, in: options))
                case .home: choose(options.first)
                case .end: choose(options.last)
                default: return .ignored
                }
                return .handled
            }
        }

        private func choose(_ option: Value?) {
            if let option, option != selection { selection = option }
        }
    }
#endif
