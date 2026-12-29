#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// What a Bot is doing while its reply runs, as on the web (`WorkingLine.tsx`): its face, a few
    /// words and how long it has gone, in a bubble as tall as one line of a message and where the
    /// reply will be. The words are the app's own (`SessionProgress`): never the Bot's reasoning, its
    /// mood or a command.
    struct BotLiveRow: View {
        let thread: ChatThread
        /// The message above is the Bot's too.
        let joinsAbove: Bool
        @Environment(\.chatContact) private var contact
        @Environment(\.linkStatus) private var linkStatus
        @Environment(\.dynamicTypeSize) private var zoom

        var body: some View {
            if let contact {
                let state = thread.state
                let progress = Self.progress(
                    in: state, isStopping: thread.isStopping,
                    isOffline: linkStatus.note(catchingUp: thread.isCatchingUp) != nil)
                HStack(spacing: 8) {
                    // Its eyes read along while it works, and stand still with Reduce Motion (`BotGlyph`).
                    AgentAvatar(
                        contact: contact.with(activity: progress.isStill ? .idle : .working), size: 26,
                        showsStatus: false)
                    SteadyProgress(progress: progress, thinksInDots: true)
                    if let since = state.replyBegan, !progress.isStill { SessionElapsed(since: since) }
                }
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .padding(.leading, 6)
                .padding(.trailing, 14)
                .zoomedFrame(minHeight: 38)
                .background {
                    BotBubble(shape: BotBubble.corners(isMine: false, joinsAbove: joinsAbove, joinsBelow: false))
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: "\(contact.name), \(progress.text)"))
                .testFrame("botLive")
                .frame(maxWidth: .infinity, alignment: .leading)
                // The room a one-line reply takes, so the chat's end holds still as it comes.
                .padding(.top, joinsAbove ? 0 : Theme.zoomed(Theme.turnSpacing, for: zoom))
                .padding(.bottom, Theme.replyBarRoom(for: zoom))
                // The reply takes its place at once: fading, the two would be there together.
                .transition(.asymmetric(insertion: .opacity, removal: .identity))
            }
        }

        /// A session's words, without the tool's icon: the Bot's face stands there.
        static func progress(in state: ThreadState, isStopping: Bool, isOffline: Bool) -> SessionProgress {
            var progress = SessionProgress.now(
                in: state, isWriting: !state.draft.isEmpty, isStopping: isStopping, isOffline: isOffline)
            progress.symbol = nil
            return progress
        }
    }

    /// Three dots rising one after another while a Bot thinks. Still with Reduce Motion, and where
    /// nobody can see them.
    struct ThinkingDots: View {
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        @Environment(\.motionPaused) private var motionPaused
        @Environment(\.conversationSight) private var sight

        var body: some View {
            ThinkingDotsLayer(moves: !reduceMotion && !motionPaused && sight.isShown)
                .zoomedFrame(width: 18, height: 8)
                .accessibilityHidden(true)
        }
    }

    private struct ThinkingDotsLayer: NSViewRepresentable {
        let moves: Bool

        func makeNSView(context: Context) -> ThinkingDotsView { ThinkingDotsView() }

        func updateNSView(_ view: ThinkingDotsView, context: Context) { view.moves = moves }
    }

    /// Core Animation moves them, so no view is drawn again for a frame.
    private final class ThinkingDotsView: NSView {
        private let dots = (0..<3).map { _ in CALayer() }
        var moves = false {
            didSet { if moves != oldValue { animate() } }
        }

        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            for dot in dots {
                dot.opacity = 0.7
                layer?.addSublayer(dot)
            }
        }

        required init?(coder: NSCoder) { nil }

        override var isFlipped: Bool { true }

        override func layout() {
            super.layout()
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            // 4 pt dots, 3 apart, in 18 by 8.
            let unit = bounds.width / 18
            for (index, dot) in dots.enumerated() {
                dot.frame = CGRect(x: CGFloat(index) * 7 * unit, y: 2 * unit, width: 4 * unit, height: 4 * unit)
                dot.cornerRadius = 2 * unit
            }
            CATransaction.commit()
            paint()
            animate()
        }

        override func viewDidChangeEffectiveAppearance() {
            super.viewDidChangeEffectiveAppearance()
            paint()
        }

        /// A layer that leaves its window drops its animations.
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if window != nil { animate() }
        }

        // Clicks go to the row it's in.
        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        private func paint() {
            effectiveAppearance.performAsCurrentDrawingAppearance {
                let ink = NSColor(Theme.secondaryInk).cgColor
                for dot in dots { dot.backgroundColor = ink }
            }
        }

        private func animate() {
            let period = 1.35
            let now = CACurrentMediaTime()
            for (index, dot) in dots.enumerated() {
                dot.removeAllAnimations()
                guard moves else { continue }
                let rise = -2 * bounds.width / 18
                let values: [(String, [Double])] = [
                    ("opacity", [0.46, 1, 0.46, 0.46]), ("transform.translation.y", [0, rise, 0, 0]),
                ]
                for (keyPath, frames) in values {
                    let animation = CAKeyframeAnimation(keyPath: keyPath)
                    animation.values = frames
                    animation.keyTimes = [0, 0.26, 0.52, 1]
                    animation.timingFunctions = (0..<3).map { _ in CAMediaTimingFunction(name: .easeInEaseOut) }
                    animation.duration = period
                    animation.beginTime = now + Double(index) * 0.12 - period
                    animation.repeatCount = .infinity
                    animation.isRemovedOnCompletion = false
                    dot.add(animation, forKey: keyPath)
                }
            }
        }
    }
#endif
