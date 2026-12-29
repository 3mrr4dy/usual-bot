#if os(macOS)
    import HermesKit
    import SwiftUI

    /// The account's menu, after Grok's: the gateway and its state, Gateways…, then Needs You, the
    /// Inbox and Routines, then Settings. The rail has no other buttons, so all of it is here.
    /// Glass, as everything floating is. Switching gateways, Add Gateway and Sign Out moved to
    /// Settings › Gateway, which Gateways… opens.
    struct FooterMenu: View {
        enum Row: Hashable, Identifiable {
            case copyCode(String), report, gateways, needsYou, inbox, routines, settings

            var id: String {
                switch self {
                case .copyCode: "copy-code"
                case .report: "report"
                case .gateways: "gateways"
                case .needsYou: "needs-you"
                case .inbox: "inbox"
                case .routines: "routines"
                case .settings: "settings"
                }
            }
        }

        let model: AppModel
        let gateway: GatewayAddress
        /// The rows that do something, in order; `SidebarFooter` runs them.
        let rows: [Row]
        let highlighted: String?
        /// The pointer came onto (`true`) or left a row, by its ID.
        let hover: (String, Bool) -> Void
        let run: (Row) -> Void

        var body: some View {
            PopUpPanel {
                status
                // Offline: Copy Error Code and Report a Problem, under the state.
                ForEach(rows.filter { !Self.always.contains($0) }) { button($0) }
                button(.gateways)
                PopUpSeparator()
                ForEach([Row.needsYou, .inbox, .routines]) { button($0) }
                PopUpSeparator()
                button(.settings)
            }
        }

        /// The rows it has whatever the connection's state.
        static let always: [Row] = [.gateways, .needsYou, .inbox, .routines, .settings]

        private var name: String { model.activeGateway?.displayName ?? gateway.displayName }

        @ViewBuilder private var status: some View {
            // The state beside the name only when both fit whole; otherwise under it, so the name
            // is never cut while the account below shows it whole. Measured, not counted: a
            // character count cut "100.101.102.103:9119" 3 pt short (December 2026).
            ViewThatFits(in: .horizontal) {
                statusRow(beside: true)
                VStack(spacing: 0) {
                    statusRow(beside: false)
                    statusUnder
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Gateway \(name), \(model.link.statusText)"))
        }

        private func statusRow(beside: Bool) -> some View {
            PopUpRowLayout(height: Self.rowHeight) {
                Circle().fill(model.link.dotColor).zoomedFrame(width: 8, height: 8)
            } label: {
                Text(name).foregroundStyle(Theme.ink)
            } detail: {
                if beside { Text(model.link.statusText) }
            }
        }

        private var statusUnder: some View {
            // Offline, the code Copy Error Code copies is read here: the row is too narrow for it.
            Text(
                [model.link.statusText, model.link.isOnline ? nil : model.linkCode?.rawValue]
                    .compactMap { $0 }.joined(separator: " ")
            )
            .scaledFont(size: 12)
            .foregroundStyle(Theme.secondaryInk)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, 30)
            .padding(.trailing, 11)
            .padding(.bottom, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        }

        /// 34 pt, with the panel's 6 pt and the 13 pt bands: room to breathe (December 2026, the
        /// developer's review; 28 read tight).
        static let rowHeight: CGFloat = 34

        private func button(_ row: Row) -> some View {
            let (title, symbol, detail) = words(row)
            return PopUpButton(id: row.id, highlighted: highlighted, hover: hover, action: { run(row) }) {
                PopUpRowLayout(height: Self.rowHeight) {
                    Image(systemName: symbol)
                } label: {
                    Text(title).foregroundStyle(Theme.ink)
                } detail: {
                    if let detail { Text(detail).accessibilityHidden(true) }
                }
            }
            .accessibilityLabel(Text(title))
            .accessibilityValue(Text(verbatim: spokenCount(row)))
        }

        private func spokenCount(_ row: Row) -> String {
            switch row {
            case .needsYou: Self.shown(NeedsYou.count(in: model)) ?? ""
            case .inbox where model.inbox.unreadCount > 0:
                String(localized: "\(model.inbox.unreadCount) unread in the Inbox")
            default: ""
            }
        }

        /// A count in the row's quiet grey, or nothing for none.
        private static func shown(_ count: Int) -> String? {
            count > 0 ? (count > 99 ? "99+" : "\(count)") : nil
        }

        private func words(_ row: Row) -> (String, String, String?) {
            switch row {
            case .copyCode: (String(localized: "Copy Error Code"), "doc.on.doc", nil)
            case .report: (String(localized: "Report a Problem"), "exclamationmark.bubble", nil)
            case .gateways: (String(localized: "Gateways"), "server.rack", nil)
            case .needsYou: (String(localized: "Needs You"), "checklist", Self.shown(NeedsYou.count(in: model)))
            case .inbox: (String(localized: "Inbox"), "tray", Self.shown(model.inbox.unreadCount))
            case .routines: (String(localized: "Routines"), "clock", "⇧⌘R")
            case .settings: (String(localized: "Settings"), "gearshape", "⌘,")
            }
        }
    }

    // MARK: - The pop-ups' parts

    /// Glass with a 10 pt radius and 6 pt above and below its rows: both of the footer's pop-ups.
    /// Tinted with the window, as the box is, so the chats under it don't read through; in light a
    /// white wash on top (`Theme.popUpWash`), and a hairline in both, so it reads as above the
    /// sidebar rather than a dip in it (December 2026, the developer's review).
    struct PopUpPanel<Content: View>: View {
        @ViewBuilder let content: Content

        var body: some View {
            let shape = RoundedRectangle(cornerRadius: 10)
            VStack(spacing: 0) { content }
                .padding(.vertical, 6)
                .background(Theme.popUpWash, in: shape)
                .glassEffect(.regular.tint(Theme.window.opacity(0.65)), in: shape)
                .overlay { shape.strokeBorder(Theme.cardOnGlassEdge, lineWidth: 1).allowsHitTesting(false) }
        }
    }

    /// A row's columns: the icon centred 18 pt from the left edge, the label 30 pt in, the grey
    /// detail ending 11 pt from the right. The padding stays at actual size, as the list's 10 pt
    /// inset does; the column and type grow with the zoom.
    struct PopUpRowLayout<Icon: View, Label: View, Detail: View>: View {
        let height: CGFloat
        /// The list's titles take a second line in a narrow sidebar rather than being cut short.
        var lines = 1
        @ViewBuilder let icon: Icon
        @ViewBuilder let label: Label
        @ViewBuilder let detail: Detail

        var body: some View {
            HStack(spacing: 0) {
                // One column for every icon, drawn over it at one size: a wide symbol
                // (`puzzlepiece.extension`) spills over its edges rather than pushing the label.
                Color.clear
                    .zoomedFrame(width: 16, height: 16)
                    .overlay {
                        icon
                            .scaledFont(size: 13)
                            .foregroundStyle(Theme.secondaryInk)
                            .fixedSize()
                    }
                    .padding(.leading, 10)
                    .padding(.trailing, 4)
                label
                    .scaledFont(size: 13)
                    .lineLimit(lines)
                    .fixedSize(horizontal: false, vertical: lines > 1)
                    // Room above and below a title that wraps; a one-line row stays at `height`.
                    .padding(.vertical, lines > 1 ? 4 : 0)
                Spacer(minLength: 8)
                detail
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
                    .padding(.trailing, 11)
            }
            .zoomedFrame(minHeight: height)
        }
    }

    /// A row you press: highlighted under the pointer or by Up and Down, as the message box's
    /// menus are. The highlight keeps 2 pt clear above and below, so two rows' highlights never
    /// touch; the whole row still takes the pointer and the click, with no gap between rows.
    struct PopUpButton<Content: View>: View {
        let id: String
        let highlighted: String?
        /// The pointer came onto (`true`) or left a row, by its ID.
        let hover: (String, Bool) -> Void
        let action: () -> Void
        @ViewBuilder let content: Content

        var body: some View {
            Button(action: action) {
                content
                    .background {
                        RoundedRectangle(cornerRadius: 6)
                            .fill(id == highlighted ? Theme.selection : .clear)
                            .padding(.horizontal, 4)
                            .padding(.vertical, 2)
                    }
                    .contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            // What's lit is decided where it's kept (`FooterEvents.hover`): `highlighted` here is
            // as of the last drawing, and a pointer that sweeps through a row can leave it before then.
            .onHover { hover(id, $0) }
            .accessibilityAddTraits(id == highlighted ? .isSelected : [])
        }
    }

    /// A line between groups: a 13 pt band, its line 11 pt in from each side.
    struct PopUpSeparator: View {
        var body: some View {
            Divider()
                .padding(.horizontal, 11)
                .zoomedFrame(height: 13)
                .accessibilityHidden(true)
        }
    }
#endif
