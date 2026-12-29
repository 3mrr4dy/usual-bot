#if os(macOS)
    import SwiftUI

    /// The web's select: what's chosen in a field, and the choices in the app's own list, which
    /// grows with the zoom. The system's pop-up menu keeps its size whatever the window's.
    ///
    /// `options` are `Text`s with a `tag`, as a `Picker` takes them. VoiceOver gets that picker.
    struct DesktopSelect<Value: Hashable, Options: View, Name: View>: View {
        @Binding var selection: Value
        let options: Options
        let name: Name
        /// As wide as there's room for, such as under a label of its own.
        var fill = false
        @State private var isOpen = false
        @State private var isHovered = false
        @State private var width: CGFloat = 0
        @Zoomed private var radius: CGFloat = 10
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            Button {
                isOpen = true
            } label: {
                HStack(spacing: 8) {
                    chosen.lineLimit(1).truncationMode(.middle)
                    if fill { Spacer(minLength: 0) }
                    Image(systemName: "chevron.down")
                        .scaledFont(size: 10.5, weight: .medium)
                        .foregroundStyle(Theme.secondaryInk)
                        .accessibilityHidden(true)
                }
                .scaledFont(size: 14)
                .foregroundStyle(Theme.ink)
                .padding(.leading, 12)
                .padding(.trailing, 10)
                .zoomedFrame(minHeight: 36)
                .zoomedFrame(maxWidth: fill ? nil : 260)
                .background { SettingsFieldFill(isFocused: isOpen, isHovered: isHovered && isEnabled) }
                .contentShape(RoundedRectangle(cornerRadius: radius))
            }
            .buttonStyle(.clickable)
            .fixedSize(horizontal: !fill, vertical: true)
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: radius))
            .onKeyPress(.downArrow) { open() }
            .onKeyPress(.upArrow) { open() }
            .opacity(isEnabled ? 1 : 0.5)
            .onHover { isHovered = $0 }
            .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
            .desktopPopover(isPresented: $isOpen, alignment: fill ? .leading : .trailing) {
                DesktopSelectList(selection: $selection, options: options, width: width) { isOpen = false }
            }
            .accessibilityRepresentation {
                Picker(selection: $selection) { options } label: { name }.pickerStyle(.menu)
            }
        }

        private func open() -> KeyPress.Result {
            isOpen = true
            return .handled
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

    /// The choices, with the keyboard while they show: the arrows move, letters go to a name that
    /// starts with them, Return chooses, Esc leaves.
    private struct DesktopSelectList<Value: Hashable, Options: View>: View {
        @Binding var selection: Value
        let options: Options
        /// The field's, which the list is never narrower than.
        let width: CGFloat
        let close: () -> Void
        @State private var highlighted: Value?
        @State private var typing = SelectTyping()
        @Environment(\.locale) private var locale
        @FocusState private var isFocused: Bool
        @Zoomed private var rowRadius: CGFloat = DesktopFloat.rowRadius
        @Environment(\.windowZoom) private var zoom

        /// More than this many scroll, with half of the next showing that there are more.
        private static var shown: Int { 9 }

        var body: some View {
            Group(subviews: options) { all in
                let values = all.filter { !$0.containerValues.selectOptionIsOff }
                    .compactMap { $0.containerValues.tag(for: Value.self) }
                Group {
                    if all.count > Self.shown {
                        ScrollViewReader { scroller in
                            ScrollView { LazyVStack(spacing: 0) { rows(all) }.zoomedPadding(.all, DesktopFloat.padding) }
                                .thinScroller()
                                .frame(
                                    width: max(width, Theme.zoomed(280, for: zoom)),
                                    height: Theme.zoomed((CGFloat(Self.shown) + 0.5) * 34, for: zoom))
                                .onAppear { scroller.scrollTo(selection, anchor: .center) }
                                .onChange(of: highlighted) { if let highlighted { scroller.scrollTo(highlighted) } }
                        }
                    } else {
                        VStack(spacing: 0) { rows(all) }
                            .zoomedPadding(.all, DesktopFloat.padding)
                            .frame(minWidth: max(width, Theme.zoomed(140, for: zoom)))
                            .fixedSize()
                    }
                }
                .focusable()
                .focused($isFocused)
                .focusEffectDisabled()
                .onKeyPress(keys: [.upArrow, .downArrow, .home, .end], phases: [.down, .repeat]) { press in
                    let from = highlighted ?? selection
                    highlighted =
                        switch press.key {
                        case .upArrow: segmentAfter(from, by: -1, in: values)
                        case .downArrow: segmentAfter(from, by: 1, in: values)
                        case .home: values.first
                        default: values.last
                        }
                    return .handled
                }
                .onKeyPress(keys: [.return, .space]) { press in
                    // Part of a name being typed, as in "Follow System".
                    if press.key == .space, typing.isUnderWay(at: .now) {
                        type(" ", in: all)
                    } else {
                        choose(highlighted ?? selection)
                    }
                    return .handled
                }
                .onKeyPress(phases: .down) { press in
                    guard press.modifiers.isDisjoint(with: [.command, .control]),
                        SelectTyping.isName(press.characters)
                    else { return .ignored }
                    type(press.characters, in: all)
                    return .handled
                }
            }
            .onAppear {
                highlighted = selection
                isFocused = true
            }
        }

        /// Only moves the highlight: Return still chooses.
        private func type(_ characters: String, in all: SubviewsCollection) {
            var environment = EnvironmentValues()
            environment.locale = locale
            let named = all.compactMap { option -> (value: Value, name: String)? in
                guard !option.containerValues.selectOptionIsOff,
                    let value = option.containerValues.tag(for: Value.self),
                    let text = option.containerValues.selectOptionText
                else { return nil }
                return (value, text._resolveText(in: environment))
            }
            let from = named.firstIndex { $0.value == highlighted ?? selection }
            if let found = typing.type(characters, at: .now, names: named.map(\.name), from: from) {
                highlighted = named[found].value
            }
        }

        private func rows(_ all: SubviewsCollection) -> some View {
            ForEach(all) { option in
                if let value = option.containerValues.tag(for: Value.self) {
                    let isOff = option.containerValues.selectOptionIsOff
                    HStack(spacing: 12) {
                        option.lineLimit(1).truncationMode(.middle)
                        Spacer(minLength: 0)
                        Image(systemName: "checkmark")
                            .scaledFont(size: 11.5, weight: .semibold)
                            .opacity(value == selection ? 1 : 0)
                            .accessibilityHidden(true)
                    }
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.ink)
                    .padding(.horizontal, 10)
                    .zoomedFrame(minHeight: 34)
                    .background {
                        if value == highlighted, !isOff {
                            RoundedRectangle(cornerRadius: rowRadius)
                                .fill(DesktopFloat.selection)
                        }
                    }
                    .contentShape(Rectangle())
                    .onHover { if $0, !isOff { highlighted = value } }
                    .onTapGesture { choose(value) }
                    .clickable()
                    .disabled(isOff)
                    .opacity(isOff ? 0.5 : 1)
                    .id(value)
                } else {
                    option
                }
            }
        }

        private func choose(_ value: Value) {
            close()
            if value != selection { selection = value }
        }
    }

    /// What's been typed at an open select. A pause starts a new name.
    struct SelectTyping {
        static let pause = Duration.seconds(1)
        private var letters = ""
        private var last: ContinuousClock.Instant?

        /// Not Tab, an arrow or another key that types nothing.
        static func isName(_ characters: String) -> Bool {
            !characters.isEmpty
                && characters.unicodeScalars.allSatisfy {
                    !$0.properties.isWhitespace && $0.properties.generalCategory != .control
                        && $0.properties.generalCategory != .privateUse
                }
        }

        func isUnderWay(at now: ContinuousClock.Instant) -> Bool {
            last.map { now - $0 < Self.pause } ?? false
        }

        /// The place in `names` to go to, or `nil` for none that starts so. Accents, and which alef,
        /// yaa or taa an Arabic name has, don't count. One letter, or the same one again, goes to the
        /// next name with it.
        mutating func type(
            _ characters: String, at now: ContinuousClock.Instant, names: [String], from: Int?
        ) -> Int? {
            if !isUnderWay(at: now) { letters = "" }
            letters += characters
            last = now
            let typed = SettingsSearch.fold(letters)
            guard let first = typed.first else { return nil }
            let names = names.map { SettingsSearch.fold($0) }
            if typed.count > 1, let found = Self.next(typed, in: names, start: from ?? 0) { return found }
            guard typed.allSatisfy({ $0 == first }) else { return nil }
            return Self.next(String(first), in: names, start: from.map { $0 + 1 } ?? 0)
        }

        private static func next(_ prefix: String, in names: [String], start: Int) -> Int? {
            names.indices.lazy.map { (start + $0) % names.count }.first { names[$0].hasPrefix(prefix) }
        }
    }

    extension Text {
        /// SwiftUI's `tag`, which every option has already, and the option's words too: a select's
        /// rows are views by the time it has them, with no words to type to.
        nonisolated func tag<V: Hashable>(_ tag: V) -> some View {
            self.tag(tag, includeOptional: true).containerValue(\.selectOptionText, self)
        }
    }
#endif

import SwiftUI

extension View {
    /// An option that shows but can't be chosen now.
    func selectOptionDisabled(_ isOff: Bool) -> some View {
        #if os(macOS)
            disabled(isOff).containerValue(\.selectOptionIsOff, isOff)
        #else
            disabled(isOff)
        #endif
    }
}

#if os(macOS)
    extension ContainerValues {
        @Entry var selectOptionIsOff = false
        @Entry var selectOptionText: Text?
    }
#endif
