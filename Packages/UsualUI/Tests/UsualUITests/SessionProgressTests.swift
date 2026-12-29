import HermesKit
import Testing

@testable import UsualUI

/// What a running session says it's doing.
struct SessionProgressTests {
    private func now(writing: Bool = false, stopping: Bool = false, offline: Bool = false) -> SessionProgress {
        .now(in: ThreadState(), isWriting: writing, isStopping: stopping, isOffline: offline)
    }

    @Test func itThinksUntilItWrites() {
        #expect(now() == .thinking)
        #expect(now(writing: true).text == "Typing…")
    }

    @Test func stoppingAndALostLinkComeFirst() {
        #expect(now(writing: true, stopping: true).text == "Stopping…")
        let offline = now(writing: true, stopping: true, offline: true)
        #expect(offline.text == "Reconnecting…")
        #expect(offline.isStill)
    }

    @Test func aToolItDoesntKnowIsntNamed() {
        #expect(SessionProgress.words(for: "terminal") == "Running a command…")
        #expect(SessionProgress.words(for: "mcp__acme_4417__get_secret") == "Using a tool…")
    }
}
