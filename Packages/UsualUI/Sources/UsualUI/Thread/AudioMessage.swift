import HermesKit
import SwiftUI

/// Audio in a message. A voice memo (Hermes's text-to-speech) is a round play button, its
/// waveform, time and speed, and the transcript when Hermes sent the words; an audio file adds
/// its name above.
struct AudioMessage: View {
    let path: String
    let isVoice: Bool
    var transcript: String?

    @Environment(\.media) private var store
    @Environment(\.mediaProfile) private var profile
    @Environment(\.playbackScope) private var scope
    @State private var loaded = PlayablePhase<AudioSummary>.loading
    @State private var showsTranscript = false
    @State private var speed: Float = 1

    #if os(macOS)
        private static let width: CGFloat = 300
    #else
        private static let width: CGFloat = 280
    #endif

    private var playback: MediaPlayback { .shared }
    private var name: String { (path as NSString).lastPathComponent }
    private var key: String { MediaPlayback.key(scope: scope, profile: profile, path: path) }
    private var isCurrent: Bool { playback.isCurrent(key) }

    /// What's shown: a memo read before shows ready at once (`KnownAudio`).
    private var phase: PlayablePhase<AudioSummary> {
        if case .loading = loaded, let known = KnownAudio.phase(key) { return known }
        return loaded
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !isVoice {
                Label(name, systemImage: "waveform")
                    .scaledFont(size: 13, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1, accessibility: 3)
                    .truncationMode(.middle)
            }
            #if os(macOS)
                // One row, played left to right in any language, as on the web.
                HStack(spacing: 10) {
                    playButton
                    waveform(height: 30)
                    time
                    if summary != nil { speedButton }
                    if !isVoice, let url = phase.url { SaveShareMenu(url: url, name: name) }
                }
                .environment(\.layoutDirection, .leftToRight)
            #else
                HStack(spacing: 10) {
                    playButton
                    VStack(alignment: .leading, spacing: 2) {
                        waveform(height: 26)
                        HStack(spacing: 6) {
                            time
                            Spacer(minLength: 0)
                            if isVoice, summary != nil { speedButton }
                            if let url = phase.url { SaveShareMenu(url: url, name: name) }
                        }
                    }
                }
            #endif
            if let problem {
                Text(problem)
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let transcript { transcriptView(transcript) }
        }
        .zoomedFrame(width: Self.width, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text(isVoice ? "Voice memo" : "Audio \(name)"))
        .task(id: key) { await load() }
    }

    // MARK: - Parts

    private func waveform(height: CGFloat) -> some View {
        Waveform(levels: summary?.levels ?? [], progress: progress, seek: seek)
            .zoomedFrame(height: height)
            .accessibilityElement()
            .accessibilityLabel(Text(isVoice ? "Voice memo position" : "Position in \(name)"))
            .accessibilityValue(Text(positionDescription))
            .accessibilityAdjustableAction { direction in
                guard let duration = summary?.duration, isCurrent else { return }
                let step: TimeInterval = direction == .increment ? 5 : -5
                playback.seek(to: min(duration, playback.elapsed + step))
            }
    }

    private var time: some View {
        Text(timeText)
            .scaledFont(size: 12).monospacedDigit()
            .foregroundStyle(Theme.secondaryInk)
            .fixedSize()
            .accessibilityHidden(true)
    }

    private var playButton: some View {
        Button {
            Task { await togglePlay() }
        } label: {
            ZStack {
                switch phase {
                case .loading:
                    ProgressView().controlSize(.small)
                case .failed:
                    Image(systemName: "arrow.clockwise")
                case .unplayable:
                    Image(systemName: "speaker.slash.fill")
                case .ready:
                    Image(systemName: isCurrent && playback.isPlaying ? "pause.fill" : "play.fill")
                }
            }
            #if os(macOS)
                .zoomedFont(size: 14, weight: .bold)
                .foregroundStyle(Theme.primaryInk)
                .zoomedFrame(width: 36, height: 36)
            #else
                .zoomedFont(size: 13, weight: .bold)
                .zoomedFrame(width: 20, height: 20)
            #endif
        }
        #if os(macOS)
            // A disc of its own: the system's circle came out an ellipse round a wide symbol.
            .buttonStyle(BareButtonStyle(filled: true, fill: Theme.primary))
            .desktopFocusRing(in: Circle())
        #else
            .buttonStyle(.inkProminent)
            .buttonBorderShape(.circle)
        #endif
        .disabled(phase == .loading || phase.isUnplayable)
        .accessibilityLabel(Text(playLabel))
        .tip(playLabel)
    }

    private var playLabel: String {
        switch phase {
        case .loading:
            isVoice ? String(localized: "Preparing voice memo") : String(localized: "Getting \(name)")
        case .failed: String(localized: "Try Again")
        case .unplayable: String(localized: "Can't play \(name)")
        case .ready where isCurrent && playback.isPlaying:
            isVoice ? String(localized: "Pause voice memo") : String(localized: "Pause \(name)")
        case .ready:
            isVoice ? String(localized: "Play voice memo") : String(localized: "Play \(name)")
        }
    }

    private var speedButton: some View {
        Button {
            speed = speed == 1 ? 1.5 : speed == 1.5 ? 2 : 1
            if isCurrent { playback.setRate(speed) }
        } label: {
            Text(speedText)
                .scaledFont(size: 11.5, weight: .semibold).monospacedDigit()
                #if os(macOS)
                    .foregroundStyle(Theme.ink)
                    .zoomedFrame(width: 36, height: 20)
                    .background(Theme.ink.opacity(0.1), in: Capsule())
                    .hoverHighlight(in: Capsule())
                    .contentShape(Capsule())
                #endif
        }
        #if os(macOS)
            .buttonStyle(.clickable)
            .desktopFocusRing(in: Capsule())
        #else
            .buttonStyle(.clickable(.bordered))
            .buttonBorderShape(.capsule)
            .controlSize(.mini)
        #endif
        .accessibilityLabel(Text("Playback speed \(speedText)"))
        .tip("Playback speed")
    }

    private var speedText: String { speed == 1.5 ? "1.5×" : "\(Int(speed))×" }

    private func transcriptView(_ text: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.easeOut(duration: 0.15)) { showsTranscript.toggle() }
            } label: {
                HStack(spacing: 4) {
                    Text(showsTranscript ? "Hide Transcript" : "Show Transcript")
                    #if os(macOS)
                        Image(systemName: "chevron.down")
                            .zoomedFont(size: 9, weight: .semibold)
                            .rotationEffect(.degrees(showsTranscript ? 180 : 0))
                            .accessibilityHidden(true)
                    #endif
                }
            }
            .buttonStyle(.clickable(.borderless))
            .scaledFont(size: 12.5, weight: .medium)
            .foregroundStyle(Theme.secondaryInk)
            if showsTranscript {
                Text(text)
                    .scaledFont(size: 14)
                    .foregroundStyle(Theme.ink)
                    .messageTextSelection()
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    // MARK: - State

    private var summary: AudioSummary? {
        if case .ready(_, let summary) = phase { summary } else { nil }
    }

    private var problem: String? {
        switch phase {
        case .failed(let reason): reason
        case .unplayable: PlayableText.unplayable
        case .ready, .loading: playback.failedKey == key ? PlayableText.didNotPlay : nil
        }
    }

    private var progress: Double {
        guard isCurrent, let duration = summary?.duration, duration > 0 else { return 0 }
        return min(1, playback.elapsed / duration)
    }

    /// The time played while it plays, its length otherwise.
    private var timeText: String {
        guard let duration = summary?.duration else { return "–:––" }
        return PlayableText.time(
            isCurrent && (playback.isPlaying || playback.elapsed > 0) ? playback.elapsed : duration)
    }

    private var positionDescription: String {
        guard let duration = summary?.duration else { return "" }
        let at = isCurrent ? playback.elapsed : 0
        return String(localized: "\(PlayableText.spokenTime(at)) of \(PlayableText.spokenTime(duration))")
    }

    // MARK: - Actions

    private func load() async {
        // Read before: its file and levels are kept, and reading them again changed the row twice.
        // One that failed shows so while it's tried again, rather than a spinner first.
        let known = KnownAudio.phase(key)
        if case .loading = loaded, known?.url != nil { return }
        if phase.url == nil, known == nil { loaded = .loading }
        do {
            guard let store, let profile else { throw GatewayError.disconnected }
            let url = try await store.localFile(at: path, profile: profile)
            if let summary = await AudioSummary.make(url) {
                loaded = .ready(url, summary)
            } else {
                loaded = .unplayable(url)
            }
            KnownAudio.keep(loaded, for: key)
        } catch is CancellationError {
        } catch {
            loaded = .failed(PlayableText.problem(error))
            KnownAudio.keep(loaded, for: key)
        }
    }

    private func togglePlay() async {
        switch phase {
        case .failed:
            await load()
        case .ready(let url, _):
            if isCurrent, playback.isPlaying {
                playback.pause()
            } else if isCurrent {
                playback.play(url, key: key, at: speed)
            } else {
                // The copy may have made way for newer ones since it loaded.
                let fresh = try? await store?.localFile(at: path, profile: profile ?? "")
                playback.play(fresh ?? url, key: key, at: speed)
            }
        case .loading, .unplayable:
            break
        }
    }

    /// Jumps to `fraction` of the way through, starting it first if another file was playing.
    private func seek(_ fraction: Double) {
        guard case .ready(let url, let summary) = phase else { return }
        if !isCurrent { playback.play(url, key: key, at: speed) }
        playback.seek(to: fraction * summary.duration)
    }
}

extension PlayablePhase {
    var isUnplayable: Bool {
        if case .unplayable = self { true } else { false }
    }
}

/// Bars for how loud each part is, filled up to `progress`. Tap or drag to move through it.
struct Waveform: View {
    let levels: [Float]
    let progress: Double
    let seek: (Double) -> Void
    @Zoomed private var bar: CGFloat = 2

    var body: some View {
        let bar = bar
        let step = bar * 2
        GeometryReader { geometry in
            // One canvas, not a view per bar: a chat of voice memos had thousands of bars to build
            // and lay out each time it opened.
            Canvas { context, size in
                let count = max(1, Int((size.width + bar) / step))
                for index in 0..<count {
                    let height = max(bar * 1.5, size.height * CGFloat(level(index, of: count)))
                    let mark = CGRect(
                        x: CGFloat(index) * step, y: (size.height - height) / 2, width: bar, height: height)
                    let played = Double(index) / Double(count) < progress
                    context.fill(
                        Capsule().path(in: mark), with: .color(played ? Theme.ink : Theme.secondaryInk.opacity(0.35)))
                }
            }
            .frame(width: geometry.size.width, height: geometry.size.height, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture(coordinateSpace: .local) { point in seek(fraction(point.x, geometry.size.width)) }
            .gesture(
                DragGesture(minimumDistance: 6).onChanged { drag in
                    seek(fraction(drag.location.x, geometry.size.width))
                })
        }
    }

    /// Without levels (a type this device can't read that way), a flat line.
    private func level(_ index: Int, of count: Int) -> Float {
        guard !levels.isEmpty else { return 0.15 }
        let position = min(levels.count - 1, index * levels.count / count)
        return max(0.12, levels[position])
    }

    private func fraction(_ x: CGFloat, _ width: CGFloat) -> Double {
        width > 0 ? min(1, max(0, Double(x / width))) : 0
    }
}

/// Voice memos and audio already read this session, by `MediaPlayback.key`: the local file, its
/// length and its levels, or why it couldn't be read. Read again on each open, every memo showed a spinner and a flat line
/// and then changed, which laid the chat out again.
@MainActor enum KnownAudio {
    /// Levels are 64 numbers each; this many memos is well under a megabyte.
    private static var phases = RecentCache<String, PlayablePhase<AudioSummary>>(limit: 1000)
    static var cacheSize: Int { phases.sizes.newer + phases.sizes.older }

    static func phase(_ key: String) -> PlayablePhase<AudioSummary>? { phases.value(key) }

    static func keep(_ phase: PlayablePhase<AudioSummary>, for key: String) { phases.keep(phase, for: key) }
}
