import Observation

/// Says that a session's reply has more words. `ChatThread.state` keeps quiet about them, or the
/// whole conversation would be drawn again for each one: only the view showing the unfinished
/// answer reads `revision`, then `ThreadState.draft`.
///
/// Words come many times a second, so they're told in lots, further apart as the answer grows and
/// takes longer to lay out. Nothing runs while no words come.
@MainActor @Observable
public final class ReplyStream {
    /// Changes when there are new words to draw.
    public private(set) var revision = 0
    /// The turn has streamed words, so its answer was already on screen when it ends.
    @ObservationIgnored public private(set) var wroteThisTurn = false
    @ObservationIgnored private var length = 0
    @ObservationIgnored private var waiting: Task<Void, Never>?

    init() {}

    func turnStarted() {
        stretchEnded()
        wroteThisTurn = false
    }

    /// `bytes`: how much longer the reply got.
    func wrote(_ bytes: Int) {
        guard bytes > 0 else { return }
        wroteThisTurn = true
        length += bytes
        guard waiting == nil else { return }
        let pause = Self.pause(length: length)
        waiting = Task { [weak self] in
            try? await Task.sleep(for: pause)
            guard !Task.isCancelled, let self else { return }
            self.waiting = nil
            self.revision += 1
        }
    }

    /// The words became a message, or were dropped: `state` says so itself.
    func stretchEnded() {
        waiting?.cancel()
        waiting = nil
        length = 0
    }

    nonisolated static func pause(length: Int) -> Duration {
        switch length {
        case ..<4_000: .milliseconds(60)
        case ..<16_000: .milliseconds(120)
        default: .milliseconds(250)
        }
    }
}
