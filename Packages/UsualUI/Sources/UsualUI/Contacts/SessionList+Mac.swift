#if os(macOS)
    import HermesKit
    import SwiftUI

    /// Bots or Sessions: two round icons in one capsule, as on the web (`ModeSwitch`), in the
    /// sidebar's bar, or under the window buttons in the rail. A quiet circle slides to the one in use.
    struct SidebarModeSwitch: View {
        @Binding var showsSessions: Bool
        let compact: Bool
        /// The bar's (`SidebarBarFit.scale(at:)`).
        var scale: CGFloat = 1
        @FocusState private var focused: Bool?
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        nonisolated private static let gap: CGFloat = 2
        nonisolated private static func inset(_ compact: Bool) -> CGFloat { compact ? 2 : 3 }
        nonisolated private static func tab(_ compact: Bool) -> CGFloat { compact ? 28 : 30 }
        nonisolated static func width(compact: Bool, scale: CGFloat = 1) -> CGFloat {
            (2 * (tab(compact) + inset(compact)) + gap) * scale
        }

        var body: some View {
            SwiftUI.HStack(spacing: Self.gap * scale) {
                side("Bots", tip: "Bots", icon: .bot, sessions: false)
                side("Sessions", tip: "Sessions", icon: .messages, sessions: true)
            }
            .background {
                // Only the circle slides. Animating the whole switch also animated the bar's scale,
                // and the switch lay over the window's buttons until it settled.
                Circle()
                    .fill(Color(light: 0xFFFFFF, dark: 0xF0F0F0, darkOpacity: 0.12))
                    .frame(width: Self.tab(compact) * scale, height: Self.tab(compact) * scale)
                    .frame(maxWidth: .infinity, alignment: showsSessions ? .trailing : .leading)
                    .animation(reduceMotion ? nil : .smooth(duration: 0.2), value: showsSessions)
            }
            .fixedPadding(.all, Self.inset(compact) * scale)
            .background(DesktopTokens.ink.opacity(0.05), in: Capsule())
            .fixedSize()
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Sidebar"))
        }

        private func side(
            _ title: LocalizedStringKey, tip: String.LocalizationValue, icon: SidebarIcon, sessions: Bool
        ) -> some View {
            let isOn = showsSessions == sessions
            return Button {
                showsSessions = sessions
            } label: {
                SidebarIconView(icon: icon, size: (compact ? 15 : 17) * scale)
                    .accessibilityLabel(Text(title))
            }
            .buttonStyle(SidebarTabButton(size: Self.tab(compact) * scale, isOn: isOn))
            .focused($focused, equals: sessions)
            .focusEffectDisabled()
            .overlay {
                if focused == sessions { Circle().strokeBorder(DesktopTokens.newLine.opacity(0.7), lineWidth: 2) }
            }
            .systemTip(tip)
            .accessibilityAddTraits(isOn ? .isSelected : [])
        }
    }

    private struct SidebarTabButton: ButtonStyle {
        let size: CGFloat
        let isOn: Bool

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .modifier(RoundBarButton(size: size, isOn: isOn, isPressed: configuration.isPressed, fills: false))
        }
    }

    /// A round icon in the sidebar's bar: grey until it's pointed at or `isOn`.
    private struct RoundBarButton: ViewModifier {
        let size: CGFloat
        var isOn = false
        let isPressed: Bool
        /// A circle behind it under the pointer.
        var fills = true
        @State private var isHovering = false

        func body(content: Content) -> some View {
            content
                .foregroundStyle(isOn || isHovering ? DesktopTokens.ink : DesktopTokens.secondaryInk)
                .opacity(isPressed ? 0.6 : 1)
                .frame(width: size, height: size)
                .background(isHovering && fills ? DesktopTokens.selection : .clear, in: Circle())
                .contentShape(Circle())
                .onHover { isHovering = $0 }
                .animation(.easeOut(duration: 0.12), value: isHovering)
                .clickable()
        }
    }

    /// The web's line icons (Lucide, a 24-unit box) that SF Symbols has no match for.
    enum SidebarIcon {
        case bot, messages, message
    }

    struct SidebarIconView: View {
        let icon: SidebarIcon
        let size: CGFloat
        var weight: CGFloat = 1.75

        var body: some View {
            SidebarIconShape(icon: icon)
                .stroke(style: StrokeStyle(lineWidth: weight * size / 24, lineCap: .round, lineJoin: .round))
                .frame(width: size, height: size)
        }
    }

    private struct SidebarIconShape: Shape {
        let icon: SidebarIcon

        var layoutDirectionBehavior: LayoutDirectionBehavior { .fixed }

        func path(in rect: CGRect) -> Path {
            var path = Path()
            switch icon {
            case .bot: Self.bot(&path)
            case .messages: Self.messages(&path)
            case .message: Self.message(&path)
            }
            return path.applying(
                CGAffineTransform(translationX: rect.minX, y: rect.minY)
                    .scaledBy(x: rect.width / 24, y: rect.height / 24))
        }

        private static func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }

        private static func bot(_ path: inout Path) {
            path.addLines([at(12, 8), at(12, 4), at(8, 4)])
            path.addRoundedRect(
                in: CGRect(x: 4, y: 8, width: 16, height: 12), cornerSize: CGSize(width: 2, height: 2),
                style: .circular)
            path.addLines([at(2, 14), at(4, 14)])
            path.addLines([at(20, 14), at(22, 14)])
            path.addLines([at(15, 13), at(15, 15)])
            path.addLines([at(9, 13), at(9, 15)])
        }

        /// Two overlapping messages.
        private static func messages(_ path: inout Path) {
            path.move(to: at(16, 10))
            path.addArc(tangent1End: at(16, 12), tangent2End: at(6, 12), radius: 2)
            path.addArc(tangent1End: at(6, 12), tangent2End: at(2, 16), radius: 2)
            path.addArc(tangent1End: at(2, 16), tangent2End: at(2, 2), radius: 0.71)
            path.addArc(tangent1End: at(2, 2), tangent2End: at(16, 2), radius: 2)
            path.addArc(tangent1End: at(16, 2), tangent2End: at(16, 12), radius: 2)
            path.closeSubpath()
            path.move(to: at(20, 9))
            path.addArc(tangent1End: at(22, 9), tangent2End: at(22, 23), radius: 2)
            path.addArc(tangent1End: at(22, 23), tangent2End: at(18, 19), radius: 0.71)
            path.addArc(tangent1End: at(18, 19), tangent2End: at(8, 19), radius: 2)
            path.addArc(tangent1End: at(8, 19), tangent2End: at(8, 16), radius: 2)
            path.addLine(to: at(8, 16))
        }

        /// One round message, its tail at the bottom left.
        private static func message(_ path: inout Path) {
            path.move(to: at(7.77, 21.06))
            path.addArc(
                center: at(12, 12), radius: 10, startAngle: .degrees(115), endAngle: .degrees(154.3),
                clockwise: true)
            path.addQuadCurve(to: at(3.09, 17.51), control: at(3.26, 16.92))
            path.addLine(to: at(2.02, 20.8))
            path.addQuadCurve(to: at(3.26, 21.97), control: at(1.75, 22.3))
            path.addLine(to: at(6.67, 20.97))
            path.addQuadCurve(to: at(7.77, 21.06), control: at(7.24, 20.83))
            path.closeSubpath()
        }
    }

    /// What fits in the sidebar's bar beside the window buttons, which leave the narrowest list
    /// little more than 110 pt. The switch and New stay longest: ⌘K, the View menu and the list's
    /// edge do what Search and Collapse do.
    struct SidebarBarFit: Equatable {
        let width: CGFloat
        let hasSwitch: Bool
        let showsSessions: Bool

        /// Where the toolbar starts its first item, past the window's buttons, which don't zoom
        /// (measured from a screenshot), and the edge the list keeps.
        private static let lead: CGFloat = 97
        private static let edge: CGFloat = 10
        /// The bar's own zoom: the window's, as far as the title area's height lets it grow.
        let scale: CGFloat

        static func scale(at zoom: DynamicTypeSize) -> CGFloat { min(max(Zoom.factor(zoom), 0.85), 1.2) }

        init(sidebar: CGFloat, hasSwitch: Bool, showsSessions: Bool, scale: CGFloat = 1) {
            self.scale = scale
            width = max(0, sidebar - Self.lead - Self.edge)
            self.hasSwitch = hasSwitch
            self.showsSessions = showsSessions
        }

        /// The rail's smaller switch, and closer buttons.
        var isTight: Bool { width < 134 * scale }
        var button: CGFloat { (isTight ? 24 : 32) * scale }
        private var switchWidth: CGFloat { hasSwitch ? SidebarModeSwitch.width(compact: isTight, scale: scale) : 0 }
        private func fits(_ buttons: Int) -> Bool { width >= switchWidth + CGFloat(buttons) * button }

        var showsNew: Bool { fits(1) }
        /// The Sessions list has a search of its own.
        var showsSearch: Bool { !showsSessions && fits(2) }
        var showsToggle: Bool { fits(showsSessions ? 2 : 3) }
        /// Unread Only and Mark All as Read, which the View menu has too.
        var showsFilter: Bool { !showsSessions && fits(4) }
        /// What New Session has to itself, less a gap after the switch.
        var newSessionRoom: CGFloat { width - switchWidth - (showsToggle ? button : 0) - 6 }
    }

    /// The sidebar's whole bar, beside the window buttons: which list at the left, what you can do
    /// at the right. One toolbar item of a set width: separate items each bring the system's own
    /// margins, which pushed the last button over the chat.
    struct SidebarBar<Actions: View>: View {
        let showsSessions: Binding<Bool>?
        let fit: SidebarBarFit
        @ViewBuilder let actions: Actions

        var body: some View {
            HStack(spacing: 0) {
                if let showsSessions { SidebarModeSwitch(showsSessions: showsSessions, compact: fit.isTight, scale: fit.scale) }
                Spacer(minLength: 0)
                actions
                    .labelStyle(.iconOnly)
                    .menuStyle(.button)
                    .buttonStyle(SidebarBarButton(size: fit.button, glyph: 15 * fit.scale))
                    .accessibilityElement(children: .contain)
                    .fixedSize()
            }
            .frame(width: fit.width, height: 36 * fit.scale)
        }
    }

    private struct SidebarBarButton: ButtonStyle {
        let size: CGFloat
        let glyph: CGFloat

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .font(.system(size: glyph))
                .modifier(RoundBarButton(size: size, isPressed: configuration.isPressed))
        }
    }

    /// The line between the sidebar and the chat, up to the window's top. It thickens under the
    /// pointer and while you drag it.
    struct SidebarDivider: View {
        let isHeld: Bool
        @State private var isHovering = false

        var body: some View {
            Rectangle()
                .fill(Color.primary.opacity(0.001))
                // Inside the list's edge: the list is drawn over the chat (for a side panel's
                // slide), and the chat keeps its clicks. No wider: the list's scroll knob sits
                // a few points in from that edge.
                .zoomedFrame(width: 4)
                .overlay(alignment: .trailing) {
                    ZStack(alignment: .trailing) {
                        Rectangle().fill(DesktopTokens.border).frame(width: 1)
                        Rectangle().fill(DesktopTokens.ink.opacity(0.25)).frame(width: 2)
                            .opacity(isHeld || isHovering ? 1 : 0)
                    }
                    .ignoresSafeArea(edges: .vertical)
                    .allowsHitTesting(false)
                }
                .onHover { isHovering = $0 }
                .animation(.easeOut(duration: 0.15), value: isHeld || isHovering)
        }
    }

    /// The chat's side with no chat open, as on the web (`NoChat`).
    struct NoChatSelected: View {
        /// The list has nothing to pick from.
        let isListEmpty: Bool

        var body: some View {
            VStack(spacing: 8) {
                SidebarIconView(icon: .message, size: 32, weight: 1.5)
                    .opacity(0.5)
                    .accessibilityHidden(true)
                Text("No chat selected")
                    .scaledFont(size: 15, weight: .medium)
                    .foregroundStyle(DesktopTokens.ink)
                Text(
                    isListEmpty
                        ? "Your Bots show in the list once the gateway lists them."
                        : "Pick a Bot or a room from the list."
                )
                .scaledFont(size: 13)
            }
            .foregroundStyle(DesktopTokens.secondaryInk)
            .multilineTextAlignment(.center)
            .padding(20)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityElement(children: .combine)
        }
    }

    /// New Session in the sidebar's bar: in words where they fit, and always the same button.
    struct NewSessionButton: View {
        let room: CGFloat
        /// The bar's other buttons' size (`SidebarBarFit`).
        let size: CGFloat
        let scale: CGFloat
        let action: () -> Void

        var body: some View {
            let hasWords = room >= 62 * scale
            Button(action: action) {
                SwiftUI.HStack(spacing: 5 * scale) {
                    Image(systemName: "plus").font(.system(size: 11 * scale, weight: .semibold))
                    if room >= 110 * scale {
                        Text("New Session")
                    } else if hasWords {
                        Text("New")
                    }
                }
                .font(.system(size: 12 * scale, weight: .medium))
                .lineLimit(1)
                .fixedSize()
                .foregroundStyle(Theme.ink)
                .fixedPadding(.horizontal, hasWords ? 10 * scale : 0)
                .frame(minWidth: size, minHeight: size)
                .background(DesktopTokens.ink.opacity(0.05), in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.clickable)
            .systemTip("New Session")
            .accessibilityLabel(Text("New Session"))
        }
    }

    /// A session's title or preview: one line that reads from, lines up with and is cut short at its
    /// own words' sides, right to left for Arabic, whatever the line above it does.
    struct OneLine: View {
        let words: String

        init(_ words: String) {
            self.words = words.split(whereSeparator: \.isNewline).joined(separator: " ")
        }

        var body: some View {
            Text(verbatim: TextDirection.keepingNumberSigns(words))
                .lineLimit(1)
                .naturalTextDirection()
                .frame(maxWidth: .infinity, alignment: .leading)
                .environment(
                    \.layoutDirection, TextDirection.of(words) == .rightToLeft ? .rightToLeft : .leftToRight)
        }
    }

    /// The headings sessions are listed under, newest first.
    enum SessionAge: Int, CaseIterable {
        case today, yesterday, week, month, older

        var title: LocalizedStringKey {
            switch self {
            case .today: "Today"
            case .yesterday: "Yesterday"
            case .week: "Previous 7 Days"
            case .month: "Previous 30 Days"
            case .older: "Older"
            }
        }

        init(_ date: Date?, now: Date = .now, calendar: Calendar = .current) {
            guard let date else {
                self = .older
                return
            }
            let days = calendar.dateComponents(
                [.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: now)
            ).day ?? 0
            self = days <= 0 ? .today : days == 1 ? .yesterday : days <= 7 ? .week : days <= 30 ? .month : .older
        }

        struct Group: Identifiable {
            let age: SessionAge
            let rows: [SessionRow]
            var id: SessionAge { age }
        }

        static func groups(_ rows: [SessionRow], now: Date = .now) -> [Group] {
            let byAge = Dictionary(grouping: rows) { SessionAge($0.lastActive, now: now) }
            return allCases.compactMap { age in byAge[age].map { Group(age: age, rows: $0) } }
        }
    }
#endif
