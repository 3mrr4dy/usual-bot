import Foundation
import HermesKit
import SwiftUI

/// Sizes to its content, up to `maximum`. `frame(maxWidth:)` would fill the width it's offered
/// instead, and a bubble's background would run past short text. An infinite `maximum` changes
/// nothing (iPhone's name pill without a room, and the Mac's).
struct UpToWidth: Layout {
    var maximum = Theme.bubbleWidth

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(narrowed(proposal)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: narrowed(proposal))
    }

    private func narrowed(_ proposal: ProposedViewSize) -> ProposedViewSize {
        // No limit: the proposal as it came, so an ideal-size one stays ideal, not infinite.
        guard maximum.isFinite else { return proposal }
        return ProposedViewSize(width: min(proposal.width ?? maximum, maximum), height: proposal.height)
    }
}

/// Whether a reply is drawn in a bubble. On the Mac's pane only a conversation with Bots has them
/// (`botConversation`), as on the web: a session is plain text. The ⌥Space panel and iPhone always
/// do. iPhone's rule is laid out on the Mac in tests (`tablesMatchBubbles` off).
enum ReplyLook {
    static func drawsBubble(onGlass: Bool, matchesBubbles: Bool, withBots: Bool = false) -> Bool {
        #if os(macOS)
            onGlass || !matchesBubbles || withBots
        #else
            true
        #endif
    }

    /// A reply that is only one pile of pictures has no bubble, wherever a bubble would be drawn.
    /// A reply with words, or a single picture alone, keeps today's bubble.
    static func drawsBubble(for blocks: [MarkdownBlock], onGlass: Bool, matchesBubbles: Bool) -> Bool {
        drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles) && !PictureRun.isBarePile(blocks)
    }
}

/// An agent's message: as wide as its text. Messages in a row share a corner where they meet.
/// In a session on the Mac the words sit on the pane, the column's width.
struct AgentBubble<Content: View>: View {
    var joinsAbove = false
    var joinsBelow = false
    /// The message's item when search just jumped to it, to outline the bubble.
    var found: Int? = nil
    /// The jump lands here: a reply split around a table outlines each part holding the phrase
    /// and scrolls to one (`SplitReply`).
    var jumpsHere = true
    @ViewBuilder let content: Content
    @Zoomed private var maximum = Theme.bubbleWidth
    @Environment(\.bubblesOnGlass) private var onGlass
    @Environment(\.drawsReplyBubble) private var drawsBubble
    @Environment(\.botConversation) private var withBots
    @Environment(\.dynamicTypeSize) private var zoom

    var body: some View {
        if drawsBubble {
            UpToWidth(maximum: maximum) {
                content
                    .zoomedPadding(.horizontal, withBots ? BotBubble.padding.width : Theme.bubblePadding)
                    .zoomedPadding(.vertical, withBots ? BotBubble.padding.height : Theme.bubblePaddingAbove)
                    // In a reply split around a table, as wide as its widest part.
                    .fillsReplyWidth()
                    .background { fill }
                    .background {
                        if let found { FoundHighlight(item: found, cornerRadius: 24, jumpsHere: jumpsHere) }
                    }
            }
            .zoomedPadding(.trailing, Theme.agentSideRoom)
        } else {
            content
                .environment(\.replyFillsColumn, true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fillsReplyWidth()
                .background {
                    if let found { FoundHighlight(item: found, cornerRadius: 8, jumpsHere: jumpsHere) }
                }
        }
    }

    @ViewBuilder private var fill: some View {
        if withBots {
            BotBubble(shape: BotBubble.corners(
                    isMine: false, joinsAbove: joinsAbove, joinsBelow: joinsBelow, zoom: zoom))
        } else {
            UnevenRoundedRectangle(
                topLeadingRadius: joinsAbove ? 6 : 18, bottomLeadingRadius: joinsBelow ? 6 : 18,
                bottomTrailingRadius: 18, topTrailingRadius: 18
            )
            // On the ⌥Space panel's glass the bubble's grey is the glass's own, so a reply
            // read as bare text: a fill there, as the panel's field has.
            .fill(onGlass ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(Theme.bubble))
        }
    }
}

/// What a message is drawn on in a conversation with Bots on the Mac, as on the web: a fill a little
/// darker at the foot, and a faint edge. With Increase Contrast, a flat fill and a clear edge.
struct BotBubble<Shape: InsettableShape>: View {
    let shape: Shape
    /// Yours: the Bot's own colour, or the neutral one in a room. `nil` for a Bot's reply.
    var yours: Color? = nil
    @Environment(\.colorSchemeContrast) private var contrast

    var body: some View {
        let plain = contrast == .increased
        if let yours {
            shape.fill(yours).overlay {
                if !plain {
                    shape.fill(
                        LinearGradient(
                            colors: [.clear, .black.opacity(0.05)], startPoint: .top, endPoint: .bottom))
                }
            }
        } else {
            shape
                .fill(
                    LinearGradient(
                        colors: plain ? [Theme.bubble, Theme.bubble] : [Theme.bubbleTop, Theme.bubbleBottom],
                        startPoint: .top, endPoint: .bottom)
                )
                .overlay { shape.strokeBorder(plain ? Theme.secondaryInk : Theme.bubbleEdge, lineWidth: 1) }
        }
    }
}

extension BotBubble where Shape == UnevenRoundedRectangle {
    /// A line is 18 pt tall here and 22 on the web, so 10 makes the web's 38 pt bubble.
    static var padding: CGSize {
        #if os(macOS)
            CGSize(width: 14, height: 10)
        #else
            CGSize(width: 14, height: 8)
        #endif
    }

    /// Messages in a row share a nearly square corner on their sender's side.
    static func corners(
        isMine: Bool, joinsAbove: Bool, joinsBelow: Bool, zoom: DynamicTypeSize = .large
    ) -> UnevenRoundedRectangle {
        #if os(macOS)
            let full = Theme.zoomed(
                isMine ? DesktopTokens.radiusBubbleMine : DesktopTokens.radiusBubble, for: zoom)
            let joint = Theme.zoomed(DesktopTokens.radiusBubbleJoined, for: zoom)
        #else
            let full: CGFloat = 19
            let joint: CGFloat = 4
        #endif
        let top = joinsAbove ? joint : full
        let bottom = joinsBelow ? joint : full
        return UnevenRoundedRectangle(
            topLeadingRadius: isMine ? full : top, bottomLeadingRadius: isMine ? full : bottom,
            bottomTrailingRadius: isMine ? bottom : full, topTrailingRadius: isMine ? top : full)
    }
}

extension View {
    /// A card in a conversation: on the agent's side, as wide as a message can be. The system's
    /// fill for large areas holding other controls, so it sits on the pane in both appearances
    /// and its buttons keep their own look; no shadow, as it doesn't float.
    func cardSurface() -> some View {
        modifier(CardSurface())
    }

    /// A card's button, prominent for what the card expects you to choose. The Mac's are the web's:
    /// one filled in ink, the others words alone. iPhone's are the system's bordered ones, large
    /// only when stacked full width (`fill`), as an action sheet's are.
    @ViewBuilder func cardButton(prominent: Bool = false, fill: Bool = false) -> some View {
        #if os(macOS)
            if prominent {
                defaultAnswerButton(fill: fill)
            } else {
                buttonStyle(DesktopPillStyle(fill: fill)).desktopFocusRing(in: Capsule())
            }
        #else
            let sized = controlSize(fill ? .large : .regular)
            if prominent {
                sized.buttonStyle(.inkProminent)
            } else {
                sized.buttonStyle(.clickable(.bordered))
            }
        #endif
    }

    /// A faint fill under the pointer, on the Mac.
    func hoverHighlight(in shape: some Shape, isSidebar: Bool = false) -> some View {
        modifier(HoverHighlight(shape: shape, isSidebar: isSidebar))
    }
}

/// A card in a conversation: on the Mac a Bot's bubble, as on the web, in Bots and Sessions alike.
/// iPhone and the ⌥Space panel keep the system's fill.
private struct CardSurface: ViewModifier {
    @Environment(\.dynamicTypeSize) private var zoom
    @Environment(\.bubblesOnGlass) private var onGlass
    #if os(macOS)
        private static let padding: CGFloat = 14
        private static let radius = DesktopTokens.radiusBubble
    #else
        private static let padding: CGFloat = 16
        private static let radius = Theme.cardRadius
    #endif

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: Theme.zoomed(Self.radius, for: zoom), style: .continuous)
        content
            .zoomedPadding(.all, Self.padding)
            // Leading, or a card with short lines floats towards its middle.
            .zoomedFrame(maxWidth: Theme.bubbleWidth, alignment: .leading)
            .background {
                #if os(macOS)
                    if onGlass { shape.fill(.fill.quaternary) } else { BotBubble(shape: shape) }
                #else
                    shape.fill(.fill.quaternary)
                #endif
            }
            .zoomedPadding(.trailing, Theme.agentSideRoom)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .contain)
    }
}

private struct HoverHighlight<Highlight: Shape>: ViewModifier {
    let shape: Highlight
    let isSidebar: Bool
    @State private var isHovering = false

    private var fill: Color {
        #if os(macOS)
            if isSidebar { return Theme.sidebarSelection.opacity(0.6) }
        #endif
        return Theme.selection.opacity(0.5)
    }

    func body(content: Content) -> some View {
        content
            .background {
                // A window behind others still tracks the pointer passing over it.
                if isHovering { WhileActive { shape.fill(fill) } }
            }
            .animation(.easeOut(duration: 0.1), value: isHovering)
            .onHover { isHovering = $0 }
    }
}

/// Shows `content` only while the window is active, or `always`. Only this view reads whether the
/// window is active: read by every row, a ⌘-Tab away or back ran every message's body in every
/// kept chat, and the sidebar's rows, before the window's next frame.
struct WhileActive<Content: View>: View {
    var always = false
    var animation: Animation?
    @ViewBuilder let content: Content
    @Environment(\.appearsActive) private var appearsActive

    var body: some View {
        let shown = always || appearsActive
        ZStack {
            if shown { content.transition(.opacity) }
        }
        .animation(animation, value: shown)
    }
}

extension AnyTransition {
    /// Your message rising out of the message box (Mac; on iPhone it's there at once).
    static var rise: AnyTransition {
        asymmetric(
            insertion: .opacity.combined(with: .offset(y: 12))
                .combined(with: .scale(scale: 0.94, anchor: .bottomTrailing)),
            removal: .identity)
    }

    /// A reply or card settling in under the last message.
    static var settle: AnyTransition {
        asymmetric(insertion: .opacity.combined(with: .offset(y: 6)), removal: .opacity)
    }
}

/// What the agent is doing, under the last message: its avatar with the working dot, and the words.
struct WorkingRow: View {
    /// The words, and what VoiceOver reads when that differs: it leaves Hermes's faces out.
    /// `since`: when the reply began, for how long it has gone (`ReplyElapsed`); `nil` when unknown.
    struct Words: Equatable {
        let text: String
        var spoken: String?
        var since: Date?
    }

    let words: Words
    /// Tests look for a drawn row. The Advanced view's activity line keeps its words for VoiceOver
    /// only, as the name's line shows them.
    var drawn = true
    @Environment(\.chatContact) private var contact

    init(text: String) { words = Words(text: text) }
    init(_ words: Words, drawn: Bool = true) {
        self.words = words
        self.drawn = drawn
    }

    var body: some View {
        HStack(spacing: 8) {
            if let contact {
                AgentAvatar(contact: contact.with(activity: .working), size: 24)
            }
            WorkingWords(text: words.text)
                .accessibilityLabel(words.spoken ?? words.text)
            if let since = words.since { ReplyElapsed(since: since) }
        }
        .padding(.leading, 8)
        .zoomedFrame(minHeight: 28)
        .modifier(WorkingRowFrame(drawn: drawn))
    }

    /// Shown while the reply's words come in: the reply itself shows whole when it's done.
    nonisolated static var typing: String { String(localized: "Typing") }
    /// Anything else while a reply runs.
    nonisolated static var working: String { String(localized: "Working") }

    nonisolated static func text(for state: ThreadState) -> String { words(for: state).text }

    /// What a running reply shows, everywhere it shows (the line under the name on the Mac and
    /// iPhone, the ⌥Space panel): "Typing", or "Working" with how long it has gone. Two words, so
    /// nothing the model, a tool or the gateway wrote reaches it: not the reasoning, a wait line, a
    /// tool's kind or Hermes's mood (the owner's call, December 2026). The Advanced view's steps say
    /// the rest.
    nonisolated static func words(for state: ThreadState) -> Words {
        state.draft.isEmpty ? Words(text: working, since: state.replyBegan) : Words(text: typing)
    }
}

private struct WorkingRowFrame: ViewModifier {
    let drawn: Bool

    func body(content: Content) -> some View {
        if drawn { content.testFrame("working") } else { content }
    }
}

/// What a Bot is doing, in grey. Still: the dot beside it says the Bot is at work
/// (`WorkingPulse`).
struct WorkingWords: View {
    let text: String

    var body: some View {
        Text(text).scaledFont(size: 13).lineLimit(1, accessibility: 3).foregroundStyle(Theme.secondaryInk)
    }
}

extension EnvironmentValues {
    /// The conversation sits on glass (the ⌥Space panel) rather than on the chat's pane.
    @Entry var bubblesOnGlass = false
    /// The reply is plain words on the pane: a right-to-left paragraph starts at the column's right
    /// edge, however short. In a bubble it's the bubble that is as wide as its words.
    @Entry var replyFillsColumn = false
    /// Mac: a conversation with Bots, a chat or a room, whose messages are in bubbles. A session, and
    /// a result shown on its own, are plain text.
    @Entry var botConversation = false

    /// Whether replies here are in bubbles (`ReplyLook`).
    var drawsReplyBubble: Bool {
        ReplyLook.drawsBubble(
            onGlass: bubblesOnGlass, matchesBubbles: tablesMatchBubbles, withBots: botConversation)
    }
}
