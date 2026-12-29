#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    /// Under the sessions whose names match: Search Messages, then the sessions that say it.
    struct SessionMessageResults: View {
        let model: AppModel
        let search: SessionMessageSearch
        let query: String
        /// A name matched too, so finding nothing here isn't finding nothing.
        let hasNames: Bool
        let open: (MessageHit) -> Void
        let openTab: (Contact.ID) -> Void

        /// The hit whose session is loading, or why it couldn't show.
        let finding: Contact.ID?
        let problem: String?

        var body: some View {
            VStack(alignment: .leading, spacing: 1) {
                if search.isOn { results } else { offer }
            }
            .padding(.top, 8)
        }

        private var offer: some View {
            Button("Search Messages", systemImage: "text.magnifyingglass") { search.start(query, in: model) }
                .buttonStyle(.clickable)
                .scaledFont(size: 13)
                .foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .zoomedFrame(minHeight: DesktopControls.row)
                .accessibilityHint(Text("Looks inside the sessions in the list"))
        }

        @ViewBuilder private var results: some View {
            let rows = model.sessionRows.filter { search.hits[$0.id] != nil }
            HStack(spacing: 8) {
                Text(status(count: rows.count)).desktopText(.caption)
                Spacer(minLength: 0)
                if search.phase == .searching {
                    ProgressView().controlSize(.small)
                    Button("Stop") { search.stop() }
                        .buttonStyle(.clickable)
                        .desktopText(.caption)
                }
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)
            .padding(.bottom, 6)
            .accessibilityElement(children: .contain)
            if case .failed = search.phase {
                Button("Try Again") { search.start(query, in: model) }
                    .buttonStyle(.clickable(.bordered))
                    .padding(.horizontal, 12)
            }
            if let problem { line(problem) }
            ForEach(rows) { row in
                if let hit = search.hits[row.id] {
                    SessionHitRow(
                        row: row, hit: hit, bot: hint(row), isFinding: finding == row.id,
                        open: {
                            if NSEvent.modifierFlags.contains(.command) { openTab(row.id) }
                            open(hit)
                        },
                        openTab: {
                            openTab(row.id)
                            open(hit)
                        })
                }
            }
            ForEach(search.limits, id: \.self) { line($0) }
            if search.phase == .done, search.more > 0 {
                Button("Search \(search.more) more sessions") { search.searchMore(in: model) }
                    .buttonStyle(.clickable)
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
            }
        }

        private func status(count: Int) -> String {
            switch search.phase {
            case .searching: return String(localized: "Searching messages…")
            case .failed(let reason): return reason
            case .off, .done:
                if count == 1 { return String(localized: "In messages, 1 session") }
                if count > 1 { return String(localized: "In messages, \(count) sessions") }
                return hasNames
                    ? String(localized: "No matching messages")
                    : String(localized: "No matching sessions or messages")
            }
        }

        /// The Bot, where it isn't the one new sessions go to.
        private func hint(_ row: SessionRow) -> String? {
            row.ref.profile == model.newSessionProfile ? nil : model.sessionContact(for: row.id)?.name
        }

        private func line(_ words: String) -> some View {
            Text(verbatim: words)
                .desktopText(.caption)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 12)
                .padding(.vertical, 4)
        }
    }

    /// A session that says it: its name, and up to two lines around the words, which are in bold.
    private struct SessionHitRow: View {
        let row: SessionRow
        let hit: MessageHit
        let bot: String?
        let isFinding: Bool
        let open: () -> Void
        let openTab: () -> Void
        @State private var isHovered = false
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize

        var body: some View {
            Button(action: open) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 8) {
                        OneLine(row.name).desktopText(.row)
                        if isFinding {
                            ProgressView().controlSize(.mini)
                        } else if let bot {
                            Text(verbatim: bot).desktopText(.caption).lineLimit(1)
                        }
                    }
                    Text(hit.styledSnippet(size: Theme.scaled(12.5, for: dynamicTypeSize)))
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(2)
                        .naturalTextDirection()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .desktopRow(isOn: false, isHovered: isHovered)
            }
            .buttonStyle(.clickable)
            .desktopFocusRing(in: RoundedRectangle(cornerRadius: DesktopControls.rowRadius), inside: true)
            .onHover { isHovered = $0 }
            .contextMenu {
                Button("Open", action: open)
                Button("Open in New Tab", action: openTab)
            }
            .accessibilityLabel(Text(hit.spokenLabel(in: row.name)))
        }
    }
#endif
