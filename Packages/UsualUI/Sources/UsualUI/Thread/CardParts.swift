import SwiftUI

/// What the cards in a conversation share: a Bot's question, a sign-in, a secret, an approval, a
/// reply that failed. On the Mac they're drawn as the web's (`cards.css`): a Bot's bubble with its
/// own parts in it. iPhone keeps the system's fields and buttons.
extension View {
    /// A card's heading. On the Mac it's the size of a message, as it's something the Bot says.
    func cardTitle(phoneWeight: Font.Weight = .medium) -> some View {
        modifier(CardTitle(phoneWeight: phoneWeight))
    }

    /// A card's text field: the Mac's quiet capsule, iPhone's rounded border. On the field itself.
    func cardField() -> some View { modifier(CardField()) }

    /// One of several buttons alike, such as each app's Connect: a soft fill, where one filled in
    /// ink would say it's the only one.
    @ViewBuilder func softCardButton() -> some View {
        #if os(macOS)
            buttonStyle(DesktopPillStyle(tone: .soft)).desktopFocusRing(in: Capsule())
        #else
            cardButton()
        #endif
    }
}

private struct CardTitle: ViewModifier {
    let phoneWeight: Font.Weight
    @Environment(\.messageTextSize) private var messageSize

    func body(content: Content) -> some View {
        Group {
            #if os(macOS)
                content.font(.system(size: messageSize, weight: .medium))
            #else
                content.scaledFont(size: 13.5, weight: phoneWeight)
            #endif
        }
        .foregroundStyle(Theme.ink)
    }
}

private struct CardField: ViewModifier {
    @FocusState private var isFocused: Bool

    func body(content: Content) -> some View {
        #if os(macOS)
            // Not a capsule: an answer of several lines keeps the same corners.
            let shape = RoundedRectangle(cornerRadius: 18, style: .continuous)
            content
                .textFieldStyle(.plain)
                .focused($isFocused)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .zoomedFrame(minHeight: 36)
                .background {
                    // The room round the words is the field's too. Behind them, so a click or a
                    // drag in the text is still the text's.
                    shape.fill(Theme.ink.opacity(0.06))
                        .contentShape(shape)
                        .onTapGesture { isFocused = true }
                }
                .overlay {
                    if isFocused {
                        shape.strokeBorder(Theme.newLine, lineWidth: 2)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }
                }
        #else
            content.textFieldStyle(.roundedBorder)
        #endif
    }
}
