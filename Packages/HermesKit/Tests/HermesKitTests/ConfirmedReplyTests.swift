import Testing
@testable import HermesKit

@MainActor
struct ConfirmedReplyTests {
    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "demo", seq: nil, payload: payload)
    }

    @Test func quickReplyDoesNotNeedADuration() {
        let thread = ChatThread(contactID: "hermes", channel: { nil })
        thread.apply(event("message.start"))
        thread.apply(event("message.complete", ["text": "Done", "status": "complete"]))
        #expect(thread.lastConfirmedTurn == 1)
        thread.apply(event("message.start"))
        thread.apply(event("message.complete", ["status": "interrupted"]))
        #expect(thread.lastConfirmedTurn == nil)
    }

    @Test(arguments: ["interrupted", "cancelled", "error", "unknown"])
    func failuresAndUnknownsDoNotCelebrate(_ status: String) {
        let thread = ChatThread(contactID: "hermes", channel: { nil })
        thread.apply(event("message.start"))
        thread.apply(event("message.complete", ["status": .string(status), "text": "Partial"]))
        #expect(thread.lastConfirmedTurn == nil)
    }

    @Test func replayWithoutALiveTurnDoesNotCelebrate() {
        let thread = ChatThread(contactID: "hermes", channel: { nil })
        thread.apply(event("message.complete", ["status": "complete", "text": "Previously completed"]))
        #expect(thread.lastConfirmedTurn == nil)
    }
}
