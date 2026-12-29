#if os(macOS)
    import HermesKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// On the Mac a session draws a reply as plain text; a chat with a Bot, a room and the ⌥Space panel
    /// have bubbles.
    struct ReplyLookTests {
        @Test func aMacSessionDrawsNoBubbleAndThePanelDoes() {
            #expect(!ReplyLook.drawsBubble(onGlass: false, matchesBubbles: true))
            #expect(ReplyLook.drawsBubble(onGlass: true, matchesBubbles: true))
            // iPhone's rule, laid out on the Mac in tests.
            #expect(ReplyLook.drawsBubble(onGlass: false, matchesBubbles: false))
        }

        @Test func aConversationWithBotsDrawsBubbles() {
            var values = EnvironmentValues()
            #expect(!values.drawsReplyBubble)
            values.botConversation = true
            #expect(values.drawsReplyBubble)
        }

        @Test func aRunSharesTheCornersOnItsSendersSide() {
            let reply = BotBubble.corners(isMine: false, joinsAbove: true, joinsBelow: false).cornerRadii
            #expect(reply.topLeading == 4)
            #expect([reply.bottomLeading, reply.topTrailing, reply.bottomTrailing] == [19, 19, 19])
            let yours = BotBubble.corners(isMine: true, joinsAbove: false, joinsBelow: true).cornerRadii
            #expect(yours.bottomTrailing == 4)
            #expect([yours.topTrailing, yours.topLeading, yours.bottomLeading] == [19, 19, 19])
        }

        @Test func yourMessagesJoinEachOtherOnlyInAConversationWithBots() {
            let items = [
                TranscriptItem(id: 0, content: .user("One")), TranscriptItem(id: 1, content: .user("Two")),
                TranscriptItem(id: 2, content: .assistant("Three")),
            ]
            let joins = TranscriptView.joins(items, at: 1, dates: [:], showingTools: false, yoursToo: true)
            #expect(joins.above && !joins.below)
            #expect(!TranscriptView.joins(items, at: 2, dates: [:], showingTools: false, yoursToo: true).above)
            #expect(!TranscriptView.joins(items, at: 1, dates: [:], showingTools: false).above)
        }
    }
#endif
