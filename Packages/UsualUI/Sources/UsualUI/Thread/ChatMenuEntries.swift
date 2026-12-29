#if os(macOS)
    import HermesKit
    import SwiftUI

    /// What a chat's menus hold on the Mac: the name's, a session's title's, the ••• and Share. Held
    /// by the view that shows one, whose environment it reads.
    struct ChatMenuEntries: DynamicProperty {
        @Environment(\.screens) private var screens
        @Environment(\.openWindow) private var openWindow
        @Environment(\.allowRules) private var allowRules
        @Environment(\.chatLinking) private var linking
        @Environment(\.pushSettings) private var push
        @Environment(\.gatewayOnline) private var isOnline
        @Environment(\.sessionActions) private var sessionActions
        @AppStorage("showsTerminal") private var showsTerminal = false
        /// The terminal is the Advanced view's.
        @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

        /// Everything. `toggleProfile`: a session's title opens its menu, so its Bot's profile is
        /// an item there, under the Bot's name.
        @MainActor func all(
            _ contact: Contact, thread: ChatThread?, controls: ChatControls, toggleProfile: (() -> Void)? = nil
        ) -> [DesktopMenuEntry] {
            var entries: [DesktopMenuEntry] = []
            if let toggleProfile {
                entries += [
                    .heading(contact.name),
                    .action(
                        String(localized: "View Profile"), systemImage: "person.crop.circle",
                        action: { toggleProfile() }),
                    .separator,
                ]
            }
            entries += tools(contact, thread: thread, controls: controls)
            if let sessionActions { entries += sessionActions.entries(for: contact.id) }
            entries.append(.separator)
            // A session follows its Bot's alerts.
            if !SessionRef.isSession(contact.id) { entries += alerts(contact) }
            if thread != nil, allowRules != nil, contact.kind == .agent {
                entries.append(
                    .action(String(localized: "Approvals"), systemImage: "checkmark.shield") {
                        controls.showsAllowed = true
                    })
            }
            entries.append(.separator)
            return entries + share(contact, thread: thread, controls: controls)
        }

        /// The chat's link, its window and its export.
        @MainActor func share(
            _ contact: Contact, thread: ChatThread?, controls: ChatControls
        ) -> [DesktopMenuEntry] {
            var entries: [DesktopMenuEntry] = []
            // Links and windows of their own name Bot Chats and rooms, not sessions.
            if let linking, !SessionRef.isSession(contact.id) {
                if let openWindow = linking.openWindow {
                    entries.append(
                        .action(String(localized: "Open in New Window"), systemImage: "macwindow.badge.plus") {
                            openWindow(contact.id)
                        })
                }
                entries.append(
                    .action(String(localized: "Copy Link"), systemImage: "link") { linking.copy(contact.id) })
            }
            if thread?.offersExport == true {
                entries.append(
                    .action(String(localized: "Export Chat"), systemImage: "square.and.arrow.up") {
                        controls.showsExport = true
                    })
            }
            return entries
        }

        /// A call, Find, and what of the Bot's you can watch live, as `ChatActions` offers them:
        /// what can't be done now is left out.
        @MainActor private func tools(
            _ contact: Contact, thread: ChatThread?, controls: ChatControls
        ) -> [DesktopMenuEntry] {
            guard contact.kind == .agent else { return [] }
            var entries: [DesktopMenuEntry] = []
            if thread?.phase == .ready {
                if !controls.calling, thread?.isNewSession != true {
                    entries.append(
                        .action(String(localized: "Voice Call"), systemImage: "waveform", testName: "voiceCall") {
                            controls.calling = true
                        })
                }
                entries.append(
                    .action(
                        String(localized: "Find in Chat"), systemImage: "magnifyingglass", shortcut: TipShortcut("f"),
                        testName: "findInChat"
                    ) { controls.finder.open() })
            }
            if let screens, screens.screen(for: contact).hasScreen {
                let openWindow = openWindow
                entries.append(
                    .action(
                        String(localized: "\(contact.name)'s Computer"), systemImage: "display", testName: "computer"
                    ) { openWindow(id: "bot-screen", value: contact.botID) })
            }
            if let screens, screens.browser(for: contact).isAvailable {
                let openWindow = openWindow
                entries.append(
                    .action(
                        String(localized: "\(contact.name)'s Browser"), systemImage: "globe", testName: "browser"
                    ) { openWindow(id: "bot-browser", value: contact.id) })
            }
            if advanced, screens?.terminal(for: contact) != nil {
                let shows = $showsTerminal
                entries.append(
                    .action(
                        showsTerminal ? String(localized: "Hide Terminal") : String(localized: "Show Terminal"),
                        systemImage: "apple.terminal", shortcut: .terminal, testName: "terminal"
                    ) { shows.wrappedValue.toggle() })
            }
            return entries
        }

        /// The level as a choice with a tick, then Mute or Unmute, and what holds now, as
        /// `ChatAlertsItems` has them.
        @MainActor private func alerts(_ contact: Contact) -> [DesktopMenuEntry] {
            guard let push else { return [] }
            let rules = push.alerts(for: contact.id)
            let locked = !push.alertsSettled || (push.alertsOnGateway && !isOnline)
            var entries: [DesktopMenuEntry] = []
            if let summary = rules.summary() { entries.append(.note(summary)) }
            entries.append(.heading(String(localized: "Notify Me")))
            for level in ChatAlerts.Level.allCases {
                entries.append(
                    .action(level.title, isChecked: level == rules.level, isDisabled: locked) {
                        Self.save { try await push.setLevel(level, for: contact.id) }
                    })
            }
            entries.append(.separator)
            if rules.isMuted() {
                entries.append(
                    .action(String(localized: "Unmute"), systemImage: "bell", isDisabled: locked) {
                        Self.save { try await push.mute(contact.id, for: nil) }
                    })
            } else {
                entries.append(
                    .menu(
                        String(localized: "Mute"), systemImage: "bell.slash", isDisabled: locked,
                        entries: ChatAlerts.MuteLength.allCases.map { length in
                            .action(length.title) {
                                Self.save { try await push.mute(contact.id, for: length) }
                            }
                        }))
            }
            if locked {
                entries.append(.note(String(localized: "Connect to your gateway to change this")))
            } else if push.alertsHereOnly != nil {
                entries.append(.note(String(localized: "On this device only")))
            }
            return [
                .menu(
                    String(localized: "Notifications"), systemImage: push.isQuiet(contact.id) ? "bell.slash" : "bell",
                    entries: entries)
            ]
        }

        /// A menu has nowhere to show a problem, so VoiceOver hears it and the menu stays as it was.
        @MainActor private static func save(_ action: @escaping @MainActor () async throws -> Void) {
            Task {
                do {
                    try await action()
                } catch {
                    AccessibilityNotification.Announcement(
                        String(localized: "Couldn't change notifications. \(AppModel.describe(error))")
                    ).post()
                }
            }
        }
    }
#endif
