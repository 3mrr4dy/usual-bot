import Foundation
import HermesKit
import SwiftUI

/// Words for how long a reply took: "46s", and "46 seconds" for VoiceOver, in the user's language.
enum ReplyTimeWords {
    /// A time as the chat shows it: "46s", "1m 20s".
    static func shown(_ seconds: TimeInterval) -> String {
        format(seconds, width: .narrow)
    }

    /// A time as VoiceOver reads it: "46 seconds", "1 minute, 20 seconds".
    static func spoken(_ seconds: TimeInterval) -> String {
        format(seconds, width: .wide)
    }

    /// A running reply's time, in whole minutes: nothing for its first minute, then "1m", "59m",
    /// "1h", "1h 5m".
    nonisolated static func elapsed(_ seconds: TimeInterval) -> String? {
        minutes(seconds, width: .narrow)
    }

    /// The same as VoiceOver reads it: "12 minutes", "1 hour, 5 minutes".
    nonisolated static func spokenElapsed(_ seconds: TimeInterval) -> String? {
        minutes(seconds, width: .wide)
    }

    nonisolated private static func minutes(_ seconds: TimeInterval, width: Duration.UnitsFormatStyle.UnitWidth)
        -> String?
    {
        let minutes = Int(max(seconds, 0) / 60)
        guard minutes > 0 else { return nil }
        return Duration.seconds(minutes * 60)
            .formatted(.units(allowed: [.hours, .minutes], width: width, maximumUnitCount: 2))
    }

    private static func format(_ seconds: TimeInterval, width: Duration.UnitsFormatStyle.UnitWidth)
        -> String
    {
        Duration.seconds(Int(max(seconds, 0).rounded(.down)))
            .formatted(.units(allowed: [.hours, .minutes, .seconds], width: width, maximumUnitCount: 2))
    }
}

/// A finished turn in a session of its own, just before its answer: "Worked for 2m 14s". Opened, what
/// it did on the way. A Bot's chat has `ReplyToolsMark` instead, and never says how long.
struct SessionWorkLine: View, Equatable {
    let work: SessionWork
    #if os(macOS)
        /// What a reply that joins nothing leaves above it (`ItemView`): the line is where the reply starts.
        @Zoomed private var above: CGFloat = Theme.turnSpacing
    #endif

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.work == rhs.work }

    var body: some View {
        FoldedRow(opens: work.tools != nil) {
            HStack(spacing: 4) {
                Text(verbatim: work.title).lineLimit(1)
                // Short of room, the words are cut and what didn't work still shows.
                if let note = work.note { Text(verbatim: "· " + note).lineLimit(1).layoutPriority(1) }
            }
            .monospacedDigit()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: work.spoken))
        } rows: {
            if let tools = work.tools { ReplyToolsRows(tools: tools) }
        }
        #if os(macOS)
            .padding(.top, above)
        #endif
        .testFrame("sessionWork")
    }
}

/// How long the running reply has gone, after the working words: "· 12m". It changes once a
/// minute, on the minute the reply began, and stands still where nobody can see it.
struct ReplyElapsed: View {
    let since: Date
    @Environment(\.motionPaused) private var motionPaused
    @Environment(\.conversationSight) private var sight

    var body: some View {
        if motionPaused || !sight.isShown {
            label(at: .now)
        } else {
            TimelineView(ElapsedMinutes(since: since)) { context in
                label(at: context.date)
            }
        }
    }

    @ViewBuilder private func label(at date: Date) -> some View {
        let seconds = date.timeIntervalSince(since)
        // The first minute goes unsaid: a time starting at 0 reads as a stalled clock.
        if let shown = ReplyTimeWords.elapsed(seconds) {
            Text(verbatim: "· " + shown)
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .monospacedDigit()
                .lineLimit(1)
                .fixedSize()
                .accessibilityLabel(ReplyTimeWords.spokenElapsed(seconds) ?? "")
        }
    }
}

/// Now, then each whole minute after `since`: when a running reply's time changes. Only the
/// text that reads it redraws.
struct ElapsedMinutes: TimelineSchedule {
    let since: Date

    func entries(from start: Date, mode: TimelineScheduleMode) -> some Sequence<Date> {
        let next = Self.nextChange(after: start, since: since)
        return sequence(first: start) { $0 < next ? next : $0.addingTimeInterval(60) }
    }

    /// The first whole minute since `since` that's later than `date`.
    static func nextChange(after date: Date, since: Date) -> Date {
        let gone = max(date.timeIntervalSince(since), 0)
        return since.addingTimeInterval((gone / 60).rounded(.down) * 60 + 60)
    }
}
