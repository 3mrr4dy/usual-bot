import SwiftUI

/// A slider in steps: the web's on the Mac, the system's on iPhone. `title` is for VoiceOver; the
/// Mac's draws no label.
struct ThemedSlider: View {
    let title: LocalizedStringKey
    @Binding var value: Double
    let range: ClosedRange<Double>
    let step: Double
    /// In place of the switch's blue (the Mac) or the tint around it (iPhone).
    var tint: Color?
    /// Around a drag, as the system's slider calls it. The keyboard and VoiceOver step without one.
    var onEditingChanged: (Bool) -> Void = { _ in }

    var body: some View {
        #if os(macOS)
            DesktopSlider(
                value: $value, scale: SliderScale(range: range, step: step),
                tint: tint ?? DesktopFormControls.switchOn, onEditingChanged: onEditingChanged
            )
            .accessibilityRepresentation { system }
        #else
            if let tint { system.tint(tint) } else { system }
        #endif
    }

    private var system: some View {
        Slider(value: $value, in: range, step: step) { Text(title) } onEditingChanged: { onEditingChanged($0) }
    }
}

/// Where a slider's values are along its track. Apart from the view, so it can be checked.
struct SliderScale: Equatable {
    let range: ClosedRange<Double>
    let step: Double

    private var span: Double { range.upperBound - range.lowerBound }

    /// The nearest step, within the range.
    func snapped(_ value: Double) -> Double {
        let kept = min(max(value, range.lowerBound), range.upperBound)
        guard step > 0 else { return kept }
        let steps = ((kept - range.lowerBound) / step).rounded()
        return min(range.lowerBound + steps * step, range.upperBound)
    }

    func moved(_ value: Double, by steps: Int) -> Double { snapped(value + Double(steps) * step) }

    /// The steps Page Up and Page Down take: a tenth of the range, and one at least.
    var page: Int { step > 0 ? max(1, Int((span / 10 / step).rounded())) : 1 }

    /// The knob's middle from the left edge, the knob staying inside `width`.
    func position(of value: Double, width: CGFloat, knob: CGFloat, rightToLeft: Bool) -> CGFloat {
        let travel = max(width - knob, 0)
        let fraction = span > 0 ? CGFloat((snapped(value) - range.lowerBound) / span) : 0
        return knob / 2 + travel * (rightToLeft ? 1 - fraction : fraction)
    }

    func value(at x: CGFloat, width: CGFloat, knob: CGFloat, rightToLeft: Bool) -> Double {
        let travel = width - knob
        guard travel > 0 else { return range.lowerBound }
        let along = min(max((x - knob / 2) / travel, 0), 1)
        return snapped(range.lowerBound + Double(rightToLeft ? 1 - along : along) * span)
    }
}

#if os(macOS)
    private struct DesktopSlider: View {
        @Binding var value: Double
        let scale: SliderScale
        let tint: Color
        let onEditingChanged: (Bool) -> Void

        @State private var isEditing = false
        /// How far from the knob's middle the drag took hold of it, so it doesn't jump.
        @State private var hold: CGFloat = 0
        /// Goes back by itself when the drag is taken away, with no `onEnded`.
        @GestureState private var isDragging = false
        @FocusState private var isFocused: Bool
        @Environment(\.isEnabled) private var isEnabled
        @Environment(\.controlSize) private var controlSize
        @Environment(\.layoutDirection) private var direction
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        @Environment(\.colorSchemeContrast) private var contrast
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        var body: some View {
            let isSmall = controlSize == .small || controlSize == .mini
            let knob = Theme.zoomed(isSmall ? 16 : 20, for: dynamicTypeSize)
            let line = Theme.zoomed(isSmall ? 4 : 6, for: dynamicTypeSize)
            let rightToLeft = direction == .rightToLeft
            GeometryReader { space in
                let width = space.size.width
                let middle = scale.position(of: value, width: width, knob: knob, rightToLeft: rightToLeft)
                ZStack(alignment: .leading) {
                    Capsule().fill(DesktopFormControls.switchOff)
                        .overlay { Capsule().strokeBorder(DesktopFormControls.edge(contrast), lineWidth: 1) }
                        .frame(height: line)
                    Capsule().fill(tint)
                        .frame(width: max(rightToLeft ? width - middle : middle, 0), height: line)
                        .offset(x: rightToLeft ? middle : 0)
                    Circle()
                        .fill(.white)
                        .overlay {
                            Circle().strokeBorder(
                                contrast == .increased ? Theme.secondaryInk : .black.opacity(0.12), lineWidth: 0.5)
                        }
                        .shadow(color: .black.opacity(0.3), radius: 2, y: 1)
                        .frame(width: knob, height: knob)
                        .controlFocusRing(isFocused, in: Circle())
                        .scaleEffect(isEditing && !reduceMotion ? 1.1 : 1)
                        .animation(DesktopControls.fade(reduceMotion), value: isEditing)
                        .offset(x: middle - knob / 2)
                }
                .frame(width: width, height: knob)
                .contentShape(Rectangle())
                .gesture(drag(width: width, knob: knob, rightToLeft: rightToLeft))
            }
            // Drawn and dragged from the left; `rightToLeft` turns it round itself.
            .environment(\.layoutDirection, .leftToRight)
            .frame(height: knob)
            .opacity(isEnabled ? 1 : 0.5)
            .clickable()
            .focusable(interactions: .activate)
            .focused($isFocused)
            .focusEffectDisabled()
            .onKeyPress(
                keys: [
                    .leftArrow, .rightArrow, .upArrow, .downArrow, .pageUp, .pageDown, .home, .end,
                ], phases: [.down, .repeat]
            ) { press($0.key, rightToLeft: rightToLeft) }
            .onChange(of: isDragging) { _, dragging in if !dragging { endEditing() } }
            .onDisappear(perform: endEditing)
        }

        private func drag(width: CGFloat, knob: CGFloat, rightToLeft: Bool) -> some Gesture {
            DragGesture(minimumDistance: 0)
                .updating($isDragging) { _, dragging, _ in dragging = true }
                .onChanged { drag in
                    var held = hold
                    if !isEditing {
                        let middle = scale.position(of: value, width: width, knob: knob, rightToLeft: rightToLeft)
                        let off = drag.startLocation.x - middle
                        held = abs(off) <= knob / 2 ? off : 0
                        hold = held
                        isEditing = true
                        // Before the first value, which a caller may hold until the drag ends.
                        onEditingChanged(true)
                    }
                    set(scale.value(at: drag.location.x - held, width: width, knob: knob, rightToLeft: rightToLeft))
                }
                .onEnded { _ in endEditing() }
        }

        private func endEditing() {
            guard isEditing else { return }
            isEditing = false
            onEditingChanged(false)
        }

        private func press(_ key: KeyEquivalent, rightToLeft: Bool) -> KeyPress.Result {
            switch key {
            case .upArrow: set(scale.moved(value, by: 1))
            case .downArrow: set(scale.moved(value, by: -1))
            case .rightArrow: set(scale.moved(value, by: rightToLeft ? -1 : 1))
            case .leftArrow: set(scale.moved(value, by: rightToLeft ? 1 : -1))
            case .pageUp: set(scale.moved(value, by: scale.page))
            case .pageDown: set(scale.moved(value, by: -scale.page))
            case .home: set(scale.range.lowerBound)
            case .end: set(scale.range.upperBound)
            default: return .ignored
            }
            return .handled
        }

        private func set(_ new: Double) {
            if new != value { value = new }
        }
    }
#endif
