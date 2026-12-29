import Foundation
import Testing

@testable import HermesKit

@MainActor
struct CommandApprovalTests {
    @Test func chatOverridesAndProfilePoliciesHaveDifferentWireValues() {
        typealias Mode = CommandApproval.Mode
        #expect(Mode.read("off", chat: true) == .inherit)
        #expect(Mode.read("off", chat: false) == .never)
        #expect(Mode.read("1", chat: true) == .bypass)
        #expect(Mode.read(false, chat: false) == .never)
        #expect(Mode.read("unknown", chat: true) == nil)
        #expect(Mode.read("manual", chat: false) == .manual)
        #expect(Mode.read("smart", chat: false) == .smart)
        #expect(Mode.bypass.wire == "on")
        #expect(Mode.never.wire == "off")
    }

    @Test func temporaryOverrideDoesNotAffectTheProfileOrApplyToAnotherSession() async throws {
        #if DEBUG
            let model = AppModel.demo()
            let first = try #require(model.sessionRows.first)
            let contact = try #require(model.sessionContact(for: first.id))
            let chat = model.thread(for: contact)
            let list = model.allowed(for: contact)
            let id = try #require(chat.approvalSessionID)
            await list.profileApproval()
            await chat.chatApproval(session: id, list: list)
            #expect(chat.commandApproval.mode == .inherit)
            await chat.chatApproval(.bypass, session: id + "-older", list: list)
            #expect(chat.commandApproval.mode == .inherit)
            await chat.chatApproval(.bypass, session: id, list: list)
            #expect(chat.commandApproval.mode == .bypass)
            #expect(list.commandApproval.mode == .manual)
            await chat.chatApproval(.inherit, session: id, list: list)
            #expect(chat.commandApproval.mode == .inherit)
        #endif
    }
}
