#if os(macOS)
    import AppKit
    import QuartzCore
    import SwiftUI

    /// Mac: a Bot's face where it has no picture of its own, as on the web (`BotGlyph.tsx`). Now and
    /// then an idle one blinks or looks aside (`IdleGlances`); a working one reads along. Reduce
    /// Motion, a window nobody can see and a conversation kept out of sight leave it still.
    struct BotGlyph: View {
        let style: BotGlyphStyle
        /// The avatar's size at actual size, which decides how bold its eyes are.
        let size: CGFloat
        let isWorking: Bool
        /// Parts it from the avatar it overlaps, following its own outline.
        var cutOut = false

        /// Smaller than this, a blink is a flicker rather than a blink.
        private static let livelyFrom: CGFloat = 22
        /// Where a working Bot looks while nothing moves.
        private static let reading = CGSize(width: -2, height: 1.5)

        @State private var gaze = CGSize.zero
        @State private var openness: CGFloat = 1
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        @Environment(\.motionPaused) private var motionPaused
        @Environment(\.conversationSight) private var sight
        @Environment(\.drawsStillGlyphs) private var isStill

        private var moves: Bool { !isStill && !reduceMotion && !motionPaused && sight.isShown }
        private var idles: Bool { moves && !isWorking && size >= Self.livelyFrom }

        var body: some View {
            let outline = GlyphOutline(form: style.form)
            let eyes = GlyphEyes(size: size)
            ZStack {
                if cutOut {
                    outline.fill(Theme.window)
                    GeometryReader { proxy in
                        outline.stroke(
                            Theme.window,
                            style: StrokeStyle(lineWidth: 6 * proxy.size.width / GlyphForm.box, lineJoin: .round))
                    }
                }
                outline.fill(Color(style.body))
                if isWorking, moves {
                    ReadingEyes(eyes: eyes, face: style.face, color: style.eyes)
                } else {
                    GlyphEyesShape(
                        eyes: eyes, face: style.face, gaze: isWorking ? Self.reading : gaze, openness: openness
                    )
                    .fill(Color(style.eyes))
                }
            }
            .task(id: idles) {
                guard idles else { return }
                for await turn in IdleGlances.shared.turns() { await take(turn) }
            }
        }

        private func take(_ turn: IdleGlances.Turn) async {
            switch turn {
            case .blink:
                withAnimation(.easeInOut(duration: 0.095)) { openness = 0.12 }
                try? await Task.sleep(for: .milliseconds(95))
                withAnimation(.easeInOut(duration: 0.095)) { openness = 1 }
            case .glance:
                // Looks the other way, stays a moment, and looks back.
                withAnimation(.timingCurve(0.25, 1, 0.5, 1, duration: 0.21)) { gaze = CGSize(width: -7, height: 1) }
                try? await Task.sleep(for: .milliseconds(1_040))
                withAnimation(.timingCurve(0.25, 1, 0.5, 1, duration: 0.26)) { gaze = .zero }
            }
        }
    }

    extension EnvironmentValues {
        /// Drawn to a picture (`AvatarSnapshot`), which can't hold the working eyes' layers.
        @Entry var drawsStillGlyphs = false
    }

    private struct GlyphOutline: Shape {
        let form: GlyphForm

        /// A face is itself in a right-to-left layout too.
        var layoutDirectionBehavior: LayoutDirectionBehavior { .fixed }

        func path(in rect: CGRect) -> Path {
            form.outline.applying(GlyphForm.placing(in: rect))
        }
    }

    /// Both eyes as one path, so a blink redraws one small shape.
    private struct GlyphEyesShape: Shape {
        let eyes: GlyphEyes
        let face: CGPoint
        var gaze: CGSize
        var openness: CGFloat

        var animatableData: AnimatablePair<CGSize.AnimatableData, CGFloat> {
            get { AnimatablePair(gaze.animatableData, openness) }
            set {
                gaze.animatableData = newValue.first
                openness = newValue.second
            }
        }

        var layoutDirectionBehavior: LayoutDirectionBehavior { .fixed }

        func path(in rect: CGRect) -> Path {
            var path = Path()
            let eye = CGRect(x: -eyes.width / 2, y: -eyes.length / 2, width: eyes.width, height: eyes.length)
            for centre in eyes.centres(face: face) {
                let place = CGAffineTransform(translationX: centre.x + gaze.width, y: centre.y + gaze.height)
                    .rotated(by: GlyphEyes.slant * .pi / 180)
                    .scaledBy(x: 1, y: openness)
                path.addPath(Path(roundedRect: eye, cornerRadius: eyes.width / 2, style: .circular), transform: place)
            }
            return path.applying(GlyphForm.placing(in: rect))
        }
    }

    extension GlyphForm {
        /// From the outlines' box to `rect`.
        fileprivate static func placing(in rect: CGRect) -> CGAffineTransform {
            CGAffineTransform(translationX: rect.minX, y: rect.minY)
                .scaledBy(x: rect.width / box, y: rect.height / box)
        }
    }

    /// What idle glyphs do with themselves: every so often one of them blinks or looks aside, and the
    /// rest hold still. One timer for the app and one small animation at a time.
    @MainActor final class IdleGlances {
        enum Turn: Sendable { case blink, glance }

        static let shared = IdleGlances()

        private var idle: [UUID: AsyncStream<Turn>.Continuation] = [:]
        private var clock: Task<Void, Never>?

        /// A glyph's turns, for as long as it listens.
        func turns() -> AsyncStream<Turn> {
            let id = UUID()
            let (stream, continuation) = AsyncStream.makeStream(of: Turn.self, bufferingPolicy: .bufferingNewest(1))
            continuation.onTermination = { _ in Task { @MainActor in IdleGlances.shared.leave(id) } }
            idle[id] = continuation
            if clock == nil { clock = Task { await run() } }
            return stream
        }

        private func leave(_ id: UUID) {
            idle[id] = nil
            guard idle.isEmpty else { return }
            clock?.cancel()
            clock = nil
        }

        private func run() async {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(Double.random(in: 5...11)), tolerance: .seconds(1))
                guard !Task.isCancelled, let glyph = idle.values.randomElement() else { continue }
                glyph.yield(Double.random(in: 0..<1) < 0.65 ? .blink : .glance)
            }
        }
    }

    /// A working Bot's eyes, reading along a line again and again. Core Animation runs them in the
    /// render server, as it does the dot's ring (`WorkingPulse`).
    private struct ReadingEyes: NSViewRepresentable {
        let eyes: GlyphEyes
        let face: CGPoint
        let color: RGB

        func makeNSView(context: Context) -> ReadingEyesView { ReadingEyesView() }

        func updateNSView(_ view: ReadingEyesView, context: Context) {
            view.show(eyes, face: face, color: NSColor(Color(color)).cgColor)
        }
    }

    final class ReadingEyesView: NSView {
        /// Measured from the top, in the outlines' box.
        private let page = CALayer()
        private let gaze = CALayer()
        private let lids = [CAShapeLayer(), CAShapeLayer()]

        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            page.isGeometryFlipped = true
            page.anchorPoint = .zero
            page.bounds = CGRect(x: 0, y: 0, width: GlyphForm.box, height: GlyphForm.box)
            gaze.frame = page.bounds
            page.addSublayer(gaze)
            layer?.addSublayer(page)
        }

        required init?(coder: NSCoder) { nil }

        func show(_ eyes: GlyphEyes, face: CGPoint, color: CGColor) {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            defer { CATransaction.commit() }
            let shape = CGRect(x: 0, y: 0, width: eyes.width, height: eyes.length)
            for (lid, centre) in zip(lids, eyes.centres(face: face)) {
                if lid.superlayer == nil {
                    // The slant on a layer of its own, so a blink closes the eye along its length.
                    let slant = CALayer()
                    slant.addSublayer(lid)
                    gaze.addSublayer(slant)
                }
                lid.superlayer?.position = centre
                lid.superlayer?.transform = CATransform3DMakeRotation(GlyphEyes.slant * .pi / 180, 0, 0, 1)
                lid.bounds = shape
                lid.position = .zero
                lid.path = CGPath(
                    roundedRect: shape, cornerWidth: eyes.width / 2, cornerHeight: eyes.width / 2, transform: nil)
                lid.fillColor = color
            }
        }

        override func layout() {
            super.layout()
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            let scale = bounds.width / GlyphForm.box
            page.position = .zero
            page.transform = CATransform3DMakeScale(scale, scale, 1)
            sharpen()
            CATransaction.commit()
            read()
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            sharpen()
            read()
        }

        override func viewDidChangeBackingProperties() {
            super.viewDidChangeBackingProperties()
            sharpen()
        }

        /// The eyes are laid out in the small box and scaled up, so they're drawn that much finer.
        private func sharpen() {
            let scale = (window?.backingScaleFactor ?? 2) * max(1, bounds.width / GlyphForm.box)
            for lid in lids { lid.contentsScale = scale }
        }

        private func read() {
            guard window != nil else { return }
            if gaze.animation(forKey: "read") == nil { gaze.add(Self.reading(), forKey: "read") }
            for lid in lids where lid.animation(forKey: "blink") == nil { lid.add(Self.blinking(), forKey: "blink") }
        }

        static let period: CFTimeInterval = 3.2

        /// Along the line in three stops, then a glance up (`bot-glyph-read`).
        static func reading() -> CAKeyframeAnimation {
            let stops: [(Double, Double, Double)] = [
                (0, -8, 2), (0.16, -8, 2), (0.22, -3.5, 2), (0.38, -3.5, 2), (0.44, 1, 2), (0.62, 1, 2),
                (0.7, 0, -1), (0.92, 0, -1), (1, -8, 2),
            ]
            return loop(
                "transform.translation", values: stops.map { NSValue(size: NSSize(width: $0.1, height: $0.2)) },
                times: stops.map { $0.0 })
        }

        /// `bot-glyph-blink`.
        static func blinking() -> CAKeyframeAnimation {
            loop("transform.scale.y", values: [1, 1, 0.12, 1, 1], times: [0, 0.72, 0.76, 0.8, 1])
        }

        private static func loop(_ keyPath: String, values: [Any], times: [Double]) -> CAKeyframeAnimation {
            let animation = CAKeyframeAnimation(keyPath: keyPath)
            animation.values = values
            animation.keyTimes = times.map { NSNumber(value: $0) }
            animation.timingFunctions = times.dropFirst().map { _ in CAMediaTimingFunction(name: .easeInEaseOut) }
            animation.duration = period
            animation.repeatCount = .infinity
            animation.isRemovedOnCompletion = false
            return animation
        }

        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }
#endif
