#if os(macOS)
    import AppKit
    import SwiftUI

    /// A menu written once, as the web's is (`menu.tsx`): the app's own menu, a right-click's and the
    /// one VoiceOver opens are all drawn from the same entries.
    enum DesktopMenuEntry {
        case item(Item)
        case submenu(Submenu)
        case separator
        /// Names the rows under it.
        case heading(String)
        /// Words that do nothing, such as why the rows above are off.
        case note(String)

        struct Item {
            let title: String
            var systemImage: String?
            /// Under the title, in grey.
            var detail: String?
            /// The keys that do the same; the menu only shows them.
            var shortcut: TipShortcut?
            var isChecked = false
            var isDisabled = false
            var isDestructive = false
            /// Its name for tests that lay a menu's items out.
            var testName: String?
            let action: @MainActor () -> Void
        }

        struct Submenu {
            let title: String
            var systemImage: String?
            var isDisabled = false
            let entries: [DesktopMenuEntry]
        }

        static func action(
            _ title: String, systemImage: String? = nil, detail: String? = nil, shortcut: TipShortcut? = nil,
            isChecked: Bool = false, isDisabled: Bool = false, isDestructive: Bool = false, testName: String? = nil,
            action: @escaping @MainActor () -> Void
        ) -> DesktopMenuEntry {
            .item(
                Item(
                    title: title, systemImage: systemImage, detail: detail, shortcut: shortcut, isChecked: isChecked,
                    isDisabled: isDisabled, isDestructive: isDestructive, testName: testName, action: action))
        }

        static func menu(
            _ title: String, systemImage: String? = nil, isDisabled: Bool = false, entries: [DesktopMenuEntry]
        ) -> DesktopMenuEntry {
            .submenu(Submenu(title: title, systemImage: systemImage, isDisabled: isDisabled, entries: entries))
        }

        var isSeparator: Bool { if case .separator = self { true } else { false } }

        /// What typing finds a row by; `nil` for one that can't be chosen.
        var choosable: String? {
            switch self {
            case .item(let item): item.isDisabled ? nil : item.title
            case .submenu(let menu): menu.isDisabled ? nil : menu.title
            case .separator, .heading, .note: nil
            }
        }
    }

    extension [DesktopMenuEntry] {
        /// Without separators at either end or doubled, left by items that didn't apply.
        var tidied: [DesktopMenuEntry] {
            var out: [DesktopMenuEntry] = []
            for entry in self where !(entry.isSeparator && out.last?.isSeparator ?? true) { out.append(entry) }
            if out.last?.isSeparator == true { out.removeLast() }
            return out
        }

        /// Icons only when every row has one: a gap where some do reads as a mistake.
        var showIcons: Bool {
            let icons: [String?] = compactMap { entry -> String?? in
                switch entry {
                case .item(let item): .some(item.systemImage)
                case .submenu(let menu): .some(menu.systemImage)
                case .separator, .heading, .note: nil
                }
            }
            return !icons.isEmpty && !icons.contains(nil)
        }
    }

    // MARK: - The keyboard

    /// What a key does in an open menu.
    enum DesktopMenuKey: Equatable {
        case move(Int), first, last
        case choose, openSubmenu, back, close
        case type(String)
        /// Kept by the menu, and does nothing.
        case nothing

        /// `isTyping`: letters were just typed, so a space is part of a name.
        init(code: UInt16, characters: String, rightToLeft: Bool, isTyping: Bool) {
            switch code {
            case 125: self = .move(1)
            case 126: self = .move(-1)
            case 115, 116: self = .first
            case 119, 121: self = .last
            case 36, 76: self = .choose
            case 53: self = .close
            case 123: self = rightToLeft ? .openSubmenu : .back
            case 124: self = rightToLeft ? .back : .openSubmenu
            case 49: self = isTyping ? .type(" ") : .choose
            default:
                let isText = characters.unicodeScalars.allSatisfy {
                    !CharacterSet.controlCharacters.contains($0) && !(0xF700...0xF8FF).contains($0.value)
                }
                self = isText && !characters.isEmpty ? .type(characters) : .nothing
            }
        }
    }

    /// Which row the keyboard goes to. `titles` has `nil` for the rows that can't be chosen.
    enum DesktopMenuSteps {
        /// The next row that can be chosen, staying at the ends. From nowhere, the first or the last.
        static func move(_ offset: Int, from current: Int?, in titles: [String?]) -> Int? {
            let rows = titles.indices.filter { titles[$0] != nil }
            guard let current else { return offset > 0 ? rows.first : rows.last }
            return (offset > 0 ? rows.first { $0 > current } : rows.last { $0 < current }) ?? current
        }

        /// The row `typed` names: the next one after `current` for one letter, or for the same
        /// letter again, and otherwise the first from `current` on that begins with all of it.
        static func find(_ typed: String, from current: Int?, in titles: [String?]) -> Int? {
            guard let first = typed.first else { return nil }
            let isRepeated = typed.allSatisfy { $0 == first }
            let words = isRepeated ? String(first) : typed
            let start = current.map { isRepeated ? $0 + 1 : $0 } ?? 0
            let order = titles.indices.filter { $0 >= start } + titles.indices.filter { $0 < start }
            return order.first { index in
                titles[index]?.range(of: words, options: [.anchored, .caseInsensitive, .diacriticInsensitive]) != nil
            }
        }
    }

    // MARK: - The system's own menus

    /// The same entries as a system menu's items, for a right-click (`contextMenu`) and for
    /// VoiceOver's actions.
    struct DesktopMenuItems: View {
        let entries: [DesktopMenuEntry]

        init(_ entries: [DesktopMenuEntry]) { self.entries = entries.tidied }

        var body: some View {
            ForEach(entries.indices, id: \.self) { index in row(entries[index]) }
        }

        // `AnyView`: a submenu holds this view again.
        private func row(_ entry: DesktopMenuEntry) -> AnyView {
            switch entry {
            case .item(let item): AnyView(button(item))
            case .submenu(let menu):
                AnyView(
                    Menu {
                        DesktopMenuItems(menu.entries)
                    } label: {
                        words(menu.title, menu.systemImage)
                    }
                    .disabled(menu.isDisabled))
            case .separator: AnyView(Divider())
            case .heading(let title), .note(let title): AnyView(Text(verbatim: title))
            }
        }

        @ViewBuilder private func button(_ item: DesktopMenuEntry.Item) -> some View {
            Group {
                if item.isChecked {
                    Toggle(isOn: Binding(get: { true }, set: { _ in item.action() })) {
                        words(item.title, item.systemImage)
                    }
                } else {
                    Button(role: item.isDestructive ? .destructive : nil, action: item.action) {
                        words(item.title, item.systemImage)
                    }
                }
            }
            .disabled(item.isDisabled)
            .testFrame(item.testName ?? "menuItem")
        }

        @ViewBuilder private func words(_ title: String, _ systemImage: String?) -> some View {
            if let systemImage {
                Label {
                    Text(verbatim: title)
                } icon: {
                    Image(systemName: systemImage)
                }
            } else {
                Text(verbatim: title)
            }
        }
    }

    /// The same entries as an AppKit menu, which VoiceOver reads and moves through as it does any
    /// other: a menu drawn in a window of our own is only something near it on screen.
    @MainActor enum DesktopSystemMenu {
        static func make(_ entries: [DesktopMenuEntry]) -> NSMenu {
            let menu = NSMenu()
            menu.autoenablesItems = false
            for entry in entries.tidied {
                switch entry {
                case .item(let item):
                    let row = Row(item.title, systemImage: item.systemImage, action: item.action)
                    row.isEnabled = !item.isDisabled
                    row.state = item.isChecked ? .on : .off
                    row.subtitle = item.detail
                    menu.addItem(row)
                case .submenu(let submenu):
                    let row = Row(submenu.title, systemImage: submenu.systemImage, action: nil)
                    row.isEnabled = !submenu.isDisabled
                    row.submenu = make(submenu.entries)
                    menu.addItem(row)
                case .separator:
                    menu.addItem(.separator())
                case .heading(let title):
                    menu.addItem(.sectionHeader(title: title))
                case .note(let words):
                    let row = Row(words, systemImage: nil, action: nil)
                    row.isEnabled = false
                    menu.addItem(row)
                }
            }
            return menu
        }

        final class Row: NSMenuItem {
            private let run: (@MainActor () -> Void)?

            init(_ title: String, systemImage: String?, action: (@MainActor () -> Void)?) {
                run = action
                super.init(title: title, action: action == nil ? nil : #selector(choose), keyEquivalent: "")
                target = self
                image = systemImage.flatMap { NSImage(systemSymbolName: $0, accessibilityDescription: nil) }
            }

            @available(*, unavailable)
            required init(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

            // After the menu's own tracking has ended.
            @objc private func choose() {
                guard let run else { return }
                DispatchQueue.main.async { MainActor.assumeIsolated { run() } }
            }
        }
    }
#endif
