import SwiftUI

// What a page or a sheet's section says when something went wrong, didn't load or is empty: the
// Mac's own notices (`DesktopStates`), and iPhone's plain rows as they were.

/// What went wrong, where it happened.
struct ProblemNote: View {
    let message: String
    /// Not for a page under a sheet that says the same.
    let announces: Bool

    init(_ message: String, announces: Bool = true) {
        self.message = message
        self.announces = announces
    }

    var body: some View {
        #if os(macOS)
            DesktopNotice(text: Text(verbatim: message))
                // It comes in away from the button pressed, so VoiceOver wouldn't find it.
                .task(id: message) { if announces { AccessibilityNotification.Announcement(message).post() } }
        #else
            Text(message).foregroundStyle(Theme.danger)
        #endif
    }
}

/// A list with nothing in it yet. `detail` is all iPhone shows.
struct EmptyNote: View {
    let symbol: String
    let title: LocalizedStringKey
    let detail: LocalizedStringKey

    var body: some View {
        #if os(macOS)
            DesktopState(symbol: symbol, title: Text(title), detail: Text(detail)).frame(maxWidth: .infinity)
        #else
            Text(detail).foregroundStyle(.secondary)
        #endif
    }
}

/// Part of a page that didn't load, named, and Try Again.
struct ReloadNote: View {
    let title: LocalizedStringKey
    let message: String
    let retry: () async -> Void

    var body: some View {
        #if os(macOS)
            DesktopState(symbol: "arrow.clockwise", title: Text(title), detail: Text(verbatim: message)) {
                Task { await retry() }
            }
            .frame(maxWidth: .infinity)
        #else
            VStack(alignment: .leading, spacing: 6) {
                Text(message).foregroundStyle(Theme.secondaryInk)
                Button("Try Again") { Task { await retry() } }.buttonStyle(.clickable(.bordered))
            }
            .scaledFont(size: 13)
        #endif
    }
}

/// Rows on their way.
struct RowsLoading: View {
    var body: some View {
        #if os(macOS)
            DesktopSkeleton(icon: false)
        #else
            ProgressView().controlSize(.small).frame(maxWidth: .infinity)
        #endif
    }
}
