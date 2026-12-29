import HermesKit
import Testing

@testable import UsualUI

struct SavedPromptsCommandTests {
    private func command(_ name: String) -> SlashCommand { SlashCommand(name: name, description: "", kind: .command) }

    @Test func isOfferedByEitherName() {
        #expect(SavedPromptsCommand.offered(for: "", beside: [])?.name == "/prompts")
        #expect(SavedPromptsCommand.offered(for: "PRO", beside: [])?.name == "/prompts")
        #expect(SavedPromptsCommand.offered(for: "sav", beside: [])?.name == "/saved-prompts")
        #expect(SavedPromptsCommand.offered(for: "ret", beside: []) == nil)
    }

    @Test func leavesANameTheBotHasToTheBot() {
        let own = [command("/Prompts")]
        #expect(SavedPromptsCommand.offered(for: "", beside: own)?.name == "/saved-prompts")
        #expect(SavedPromptsCommand.rest(of: "/prompts", beside: own) == nil)
        #expect(SavedPromptsCommand.rest(of: "/saved-prompts", beside: own) == "")
        #expect(SavedPromptsCommand.offered(for: "", beside: own + [command("/saved-prompts")]) == nil)
    }

    @Test func leavesTheRestOfTheDraft() {
        #expect(SavedPromptsCommand.rest(of: "/prompts keep\nthis", beside: []) == "keep\nthis")
        #expect(SavedPromptsCommand.rest(of: "about /prompts", beside: []) == nil)
        #expect(SavedPromptsCommand.rest(of: "/promptsx", beside: []) == nil)
        #expect(SavedPromptsCommand.rest(of: "", beside: []) == nil)
    }
}
