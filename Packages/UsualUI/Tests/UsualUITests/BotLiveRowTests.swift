#if os(macOS)
    import Foundation
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    struct BotLiveRowTests {
        private func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
            GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
        }

        /// The app's own words, whatever the Bot thinks or runs, and no icon beside its face.
        @Test func itSaysWhatTheBotDoesInTheAppsWords() {
            var state = ThreadState()
            state.sendLocally("Hi")
            func said() -> SessionProgress { BotLiveRow.progress(in: state, isStopping: false, isOffline: false) }
            state.apply(event("thinking.delta", ["text": "(¬‿¬) pondering..."]))
            #expect(said() == .thinking)
            state.apply(event("tool.start", ["tool_id": "t1", "name": "terminal", "context": "du -sh /var"]))
            #expect(said() == SessionProgress(text: "Running a command…"))
            #expect(BotLiveRow.progress(in: state, isStopping: true, isOffline: false).text == "Stopping…")
            #expect(BotLiveRow.progress(in: state, isStopping: false, isOffline: true).isStill)
        }
    }
#endif
