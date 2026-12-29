import SwiftUI

/// What the bars above a message box share, as the web's are one stack (`activityRow.css`): one
/// quiet card with a line for each thing under way, held or gone wrong, and over it a row of chips
/// for what only tells you something. iPhone keeps a glass bar for each, folded into one strip
/// (`BarStrip`).
enum StatusLook {
    #if os(macOS)
        static let strip: CGFloat = 38
        static let actionInset: CGFloat = 5
    #else
        static let strip: CGFloat = 34
        static let actionInset: CGFloat = 8
    #endif
    static let radius: CGFloat = 18
    static let words: CGFloat = 13
    static let note: CGFloat = 12.5
}

extension EnvironmentValues {
    /// This bar is a line of the shared card, which has the surface.
    @Entry var isInStatusCard = false
}

extension View {
    /// A bar's surface: the Mac's quiet fill, or none where the card has it; iPhone's glass.
    func statusSurface(radius: CGFloat = StatusLook.radius) -> some View {
        modifier(StatusSurface(radius: radius))
    }

    /// The part of a line that opens its details: the whole line but its action.
    func statusWords() -> some View {
        padding(.leading, 14)
            .padding(.trailing, 8)
            .zoomedFrame(minHeight: StatusLook.strip)
            .contentShape(Rectangle())
    }

    /// The button around `statusWords`: a faint wash under the Mac's pointer.
    @ViewBuilder func statusWordsButton() -> some View {
        #if os(macOS)
            buttonStyle(DesktopStripStyle())
                .desktopFocusRing(in: RoundedRectangle(cornerRadius: StatusLook.radius), inside: true)
        #else
            buttonStyle(.clickable)
        #endif
    }

    /// A line's one thing to do, in words: Retry, Resume, Stop.
    @ViewBuilder func statusAction() -> some View {
        #if os(macOS)
            buttonStyle(DesktopActionStyle()).desktopFocusRing(in: Capsule(), inside: true)
        #else
            buttonStyle(.clickable(.borderless))
                .scaledFont(size: StatusLook.note, weight: .semibold)
        #endif
    }

    /// A small icon at a line's end, such as ✕. `side` is its target on the Mac, as its label has it.
    @ViewBuilder func statusIcon(side: CGFloat = 22) -> some View {
        #if os(macOS)
            buttonStyle(DesktopIconButtonStyle(side: side)).desktopFocusRing(in: Circle())
        #else
            buttonStyle(.clickable(.borderless)).foregroundStyle(.secondary)
        #endif
    }

    /// An approval's answers beside the default one, and its More.
    @ViewBuilder func quietAnswerButton(fill: Bool = false) -> some View {
        #if os(macOS)
            buttonStyle(DesktopPillStyle(fill: fill)).desktopFocusRing(in: Capsule())
        #else
            cardButton(fill: fill)
        #endif
    }
}

private struct StatusSurface: ViewModifier {
    let radius: CGFloat
    @Environment(\.isInStatusCard) private var isInCard

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        #if os(macOS)
            if isInCard {
                content
            } else {
                content
                    // A line's wash and the hairlines end at the card's corners.
                    .clipShape(shape)
                    .background {
                        // Solid, so the words passing behind don't mix with these.
                        shape.fill(Theme.pane).overlay { shape.fill(DesktopControls.statusWash) }
                    }
            }
        #else
            content.glassEffect(.regular, in: shape)
        #endif
    }
}

/// A line's mark, in one column whichever it is.
struct StripMark: View {
    let systemImage: String
    var color = Theme.secondaryInk

    var body: some View {
        Image(systemName: systemImage)
            .zoomedFont(size: 13)
            .foregroundStyle(color)
            .zoomedFrame(width: 16)
            .accessibilityHidden(true)
    }
}

/// What a line is, then what it's about in grey. The name is never cut for the rest, which is cut
/// at its own end, whichever way it reads.
struct StatusWords: View {
    let lead: String
    var detail: String?

    var body: some View {
        Text(verbatim: lead)
            .scaledFont(size: StatusLook.words, weight: .medium)
            .foregroundStyle(Theme.ink)
            .lineLimit(1)
            .layoutPriority(1)
        if let detail, !detail.isEmpty {
            Text(verbatim: detail)
                .scaledFont(size: StatusLook.words)
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1)
                .environment(
                    \.layoutDirection, TextDirection.of(detail) == .rightToLeft ? .rightToLeft : .leftToRight)
        }
    }
}

/// Points up while closed, as the details open over the line on the web, and turns as they show.
struct StatusChevron: View {
    let isOpen: Bool

    var body: some View {
        Image(systemName: "chevron.up")
            .zoomedFont(size: 9, weight: .bold)
            .foregroundStyle(.tertiary)
            .rotationEffect(.degrees(isOpen ? 180 : 0))
            .accessibilityHidden(true)
    }
}

#if os(macOS)
    /// The Mac's bars above the message box: the chips in one row, then a card with a line for each
    /// of the rest. Nothing at rest. However much there is, it keeps to a share of the window: the
    /// chips wrap and the lines scroll, so the message box is never pushed out of a short one. A Stop
    /// that failed stays under them, always in reach.
    struct StatusStack<Bar: View>: View {
        let bars: [ComposerBar]
        /// Only tells you something: a chip, not a line.
        let isChip: (ComposerBar) -> Bool
        @ViewBuilder let bar: (ComposerBar) -> Bar
        /// The window's, or its column's; 0 until it's measured.
        @State private var paneHeight: CGFloat = 0
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize

        /// Two lines at least, so it reads as a list that scrolls.
        private var linesHeight: CGFloat {
            guard paneHeight > 0 else { return 300 }
            return max(Theme.zoomed(StatusLook.strip, for: dynamicTypeSize) * 2, min(paneHeight * 0.35, 360))
        }

        var body: some View {
            let chips = bars.filter(isChip)
            let lines = bars.filter { !isChip($0) && $0 != .stopFailed }
            let stopFailed = bars.contains(.stopFailed)
            VStack(alignment: .leading, spacing: 6) {
                if !chips.isEmpty {
                    // A limit's pill is taller than the rest, which sit on its middle.
                    let height = chips.contains(.planLimit) ? StatusLook.strip : nil
                    ChipFlow(spacing: 6) {
                        ForEach(chips, id: \.self) { bar($0).zoomedFrame(minHeight: height) }
                    }
                }
                if !lines.isEmpty || stopFailed {
                    VStack(alignment: .leading, spacing: 0) {
                        if !lines.isEmpty {
                            ScrollView {
                                VStack(alignment: .leading, spacing: 0) {
                                    ForEach(lines, id: \.self) { line in
                                        VStack(alignment: .leading, spacing: 0) {
                                            if line != lines.first { hairline }
                                            bar(line)
                                        }
                                    }
                                }
                            }
                            .thinScroller()
                            .scrollBounceBehavior(.basedOnSize)
                            .frame(maxHeight: linesHeight)
                            .fixedSize(horizontal: false, vertical: true)
                        }
                        if stopFailed {
                            if !lines.isEmpty { hairline }
                            bar(.stopFailed)
                        }
                    }
                    .environment(\.isInStatusCard, true)
                    .statusSurface()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                Color.clear
                    .containerRelativeFrame(.vertical)
                    .onGeometryChange(for: CGFloat.self, of: \.size.height) { paneHeight = $0 }
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Chat activity"))
        }

        private var hairline: some View {
            Theme.ink.opacity(0.07).frame(height: 1).accessibilityHidden(true)
        }
    }

    /// A chip's icon, name and count.
    struct StatusChipLabel: View {
        let systemImage: String
        let title: LocalizedStringKey
        let count: Int

        var body: some View {
            HStack(spacing: 6) {
                Image(systemName: systemImage).zoomedFont(size: 12)
                Text(title)
                Text(count, format: .number)
                    .fontWeight(.medium)
                    .monospacedDigit()
                    .foregroundStyle(Theme.ink)
            }
        }
    }
#endif
