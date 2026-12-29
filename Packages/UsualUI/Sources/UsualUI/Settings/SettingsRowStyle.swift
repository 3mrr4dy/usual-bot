import SwiftUI

#if os(macOS)
    /// Settings' rows on the Mac, as the web's: the name at the start with any grey line under it, and
    /// the value, switch, menu or button at the end, on the middle of both lines.
    ///
    /// Switches and menus come through here too (`DesktopSwitch`, `SettingsPicker`).
    struct SettingsRowStyle: LabeledContentStyle {
        func makeBody(configuration: Configuration) -> some View { Row(configuration: configuration) }

        private struct Row: View {
            let configuration: LabeledContentStyleConfiguration
            @Environment(\.isEnabled) private var isEnabled

            var body: some View {
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: SettingsRowStyle.lineSpacing) {
                        Group(subviews: configuration.label) { lines in
                            if let name = lines.first {
                                name.foregroundStyle(Theme.ink)
                                ForEach(lines.dropFirst()) { line in
                                    line.scaledFont(size: 12).foregroundStyle(Theme.secondaryInk)
                                }
                            }
                        }
                        .fixedSize(horizontal: false, vertical: true)
                    }
                    .opacity(isEnabled ? 1 : 0.5)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    configuration.content
                        .foregroundStyle(Theme.secondaryInk)
                        .multilineTextAlignment(.trailing)
                }
            }
        }

        static let lineSpacing: CGFloat = 2
    }
#endif

/// A row that opens a page in the browser.
struct SettingsLink: View {
    let title: Text
    let destination: URL

    var body: some View {
        #if os(macOS)
            Link(destination: destination) {
                HStack(spacing: 12) {
                    title.frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "arrow.up.forward")
                        .scaledFont(size: 12)
                        .foregroundStyle(Theme.secondaryInk)
                        .accessibilityHidden(true)
                }
                .foregroundStyle(Theme.ink)
                .zoomedFrame(minHeight: 40)
                .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: 8), inside: true)
            .clickable()
        #else
            Link(destination: destination) { title }.foregroundStyle(Theme.ink)
        #endif
    }
}
