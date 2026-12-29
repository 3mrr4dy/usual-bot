import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// `/prompts` and `/saved-prompts`, which open Saved Prompts and never reach the gateway. A Bot's own
/// skill or command of either name keeps it.
enum SavedPromptsCommand {
    static let names = ["/prompts", "/saved-prompts"]

    static func free(beside list: [SlashCommand]) -> [String] {
        let taken = Set(list.map { $0.name.lowercased() })
        return names.filter { !taken.contains($0) }
    }

    /// The one to offer for what's typed after `/`.
    static func offered(for query: String, beside list: [SlashCommand]) -> SlashCommand? {
        let typed = "/" + query.lowercased()
        return free(beside: list).first { $0.hasPrefix(typed) }.map {
            SlashCommand(
                name: $0, description: String(localized: "Choose a saved prompt to put in your message"),
                kind: .command)
        }
    }

    /// The rest of a draft that starts with the command; `nil` when it starts with none.
    static func rest(of draft: String, beside list: [SlashCommand]) -> String? {
        let words = draft.drop(while: \.isWhitespace)
        let name = words.prefix { !$0.isWhitespace }
        guard free(beside: list).contains(name.lowercased()) else { return nil }
        return String(words.dropFirst(name.count).dropFirst())
    }
}

#if os(macOS)
    /// Saved Prompts open over a message box: the text it's for, so it goes nowhere else.
    struct PromptsOpening: Equatable {
        /// The gateway, conversation and edit it was opened in.
        let owner: String
        let text: String
        /// Where the cursor was, in UTF-16; `nil` when the box had none.
        let cursor: Int?
    }

    /// Mac: opens Saved Prompts, beside the box's other buttons.
    struct SavedPromptsButton: View {
        let open: () -> Void

        var body: some View {
            Button(action: open) { ComposerGlyph(systemImage: "bookmark", scale: 13) }
                .composerGlass(bare: true)
                .tip("Saved Prompts", shortcut: SavedPromptsPresenter.shortcut, hint: false)
                .accessibilityLabel(Text("Saved Prompts"))
                .accessibilityHint(Text("Finds a prompt to put in your message"))
                .testFrame("savedPrompts")
        }
    }

    /// The box's ⌃⌘P, and the sheet it, the button and `/prompts` open.
    struct SavedPromptsPresenter: ViewModifier {
        static let shortcut = TipShortcut("p", modifiers: [.control, .command])

        let library: SavedPromptLibrary?
        /// What the box shows (`PromptsOpening.owner`).
        let owner: String
        let takesKey: Bool
        @Binding var isOpen: Bool
        let draft: String
        let open: () -> Void
        let insert: (String) -> Bool
        /// The box shows something else now: Saved Prompts goes, and doesn't come back with it.
        let left: () -> Void
        let closed: () -> Void

        static func isKey(_ event: NSEvent) -> Bool {
            event.modifierFlags.intersection([.command, .control, .option, .shift]) == [.command, .control]
                && event.shortcutCharacters?.lowercased() == "p"
        }

        func body(content: Content) -> some View {
            content
                .onKeyEvents(.keyDown, enabled: takesKey && library != nil) { event in
                    guard Self.isKey(event), !TypingFocus.isComposing else { return false }
                    if !event.isARepeat { open() }
                    return true
                }
                .onChange(of: owner) { left() }
                .sheet(isPresented: $isOpen, onDismiss: closed) {
                    if let library {
                        SavedPromptsPanel(library: library, draft: draft, insert: insert) { isOpen = false }
                            .zoomedFrame(width: 574)
                            .desktopSheet()
                            .keepsWindowZoom()
                    }
                }
        }
    }
#endif
