import SwiftUI

/// A strip above the message box after “Allow in this chat”: what you allowed, so a wider allow
/// isn't forgotten once its card has gone. Clicking it opens What You've Allowed. There's no Turn
/// off: Hermes has no call to take a session approval back (it ends when the chat is compressed or
/// the gateway restarts), so ✕ only hides the line, and that list can bring it back. On the Mac it's
/// a chip, with what you allowed in its tooltip.
struct AllowedInChat: View {
    let commands: [String]
    let hide: () -> Void
    /// Opens What You've Allowed; `nil` where there's no sheet to open.
    var open: (() -> Void)? = nil

    #if os(macOS)
        var body: some View {
            HStack(spacing: 0) {
                Button {
                    open?()
                } label: {
                    StatusChipLabel(systemImage: "checkmark.shield", title: "Allowed", count: commands.count)
                }
                .buttonStyle(DesktopChipStyle())
                .desktopFocusRing(in: Capsule())
                .allowsHitTesting(open != nil)
                .tip(text, hint: false)
                .accessibilityLabel(Text(verbatim: text))
                .accessibilityHint(Text("Lasts until the gateway restarts or the chat is summarised."))
                hideButton
            }
        }
    #else
        var body: some View { bar }
    #endif

    private var bar: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            if let open {
                Button(action: open) { line }
                    .buttonStyle(.clickable)
                    .accessibilityHint(Text("Lasts until the gateway restarts or the chat is summarised."))
            } else {
                line.accessibilityHint(Text("Lasts until the gateway restarts or the chat is summarised."))
            }
            Spacer(minLength: 0)
            hideButton
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .padding(.vertical, 9)
        .frame(maxWidth: .infinity, alignment: .leading)
        .statusSurface()
    }

    private var hideButton: some View {
        Button(action: hide) {
            Image(systemName: "xmark")
                .zoomedFont(size: 10, weight: .semibold)
                .zoomedFrame(width: 22, height: 22)
                .contentShape(Rectangle())
                .touchTarget(width: 22, height: 22)
        }
        .statusIcon()
        .macTip("Hide", hint: false)
        .accessibilityLabel(Text("Hide"))
        .accessibilityHint(Text("Hides this. What you allowed stays allowed."))
    }

    private var line: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "checkmark.shield")
                .zoomedFont(size: 12)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
            Text(verbatim: text)
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.ink)
                .lineLimit(2)
                .truncationMode(.middle)
                .multilineTextAlignment(.leading)
        }
        .contentShape(Rectangle())
    }

    private var text: String {
        let listed = commands.map { "“\($0)”" }.formatted(.list(type: .and))
        return String(localized: "Allowed in this chat: \(listed) and commands like it")
    }
}
