#if os(macOS)
    import HermesKit
    import SwiftUI

    /// Pause and Resume from the menus and the paused line, saying how each went.
    @MainActor
    enum BotPausing {
        static func pause(_ contact: Contact, in app: AppModel) {
            Task {
                await app.pauseBot(contact)
                announce(contact, in: app, done: String(localized: "\(contact.name) paused"))
            }
        }

        static func resume(_ contact: Contact, in app: AppModel) {
            Task {
                await app.resumeBot(contact)
                announce(contact, in: app, done: String(localized: "\(contact.name) resumed"))
            }
        }

        static func retry(_ contact: Contact, in app: AppModel) {
            Task {
                await app.retryPause(contact)
                announce(contact, in: app, done: String(localized: "\(contact.name) paused"))
            }
        }

        private static func announce(_ contact: Contact, in app: AppModel, done: String) {
            guard let pauses = app.botPauses, let profile = app.pauseProfile(of: contact) else { return }
            AccessibilityNotification.Announcement(pauses.problems[profile] ?? done).post()
        }

        /// The Bot whose own chat this is, when there's a pause to show for it.
        static func shown(in chatID: Contact.ID, of app: AppModel?) -> Contact? {
            // Asked first: most of the time nothing is paused, and the box needn't follow the roster.
            guard let app, let pauses = app.botPauses, !pauses.isQuiet,
                let contact = (app.contacts + app.hiddenBots).first(where: { $0.id == chatID }),
                shows(contact, in: app)
            else { return nil }
            return contact
        }

        static func shows(_ contact: Contact, in app: AppModel) -> Bool {
            guard let pauses = app.botPauses, let profile = app.pauseProfile(of: contact) else { return false }
            return pauses.paused[profile] != nil || pauses.busy.contains(profile) || pauses.problems[profile] != nil
        }

        /// "Paused since 9:12 AM", with the day once it isn't today.
        static func since(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
            // Another device's pause that didn't say when.
            guard date.timeIntervalSince1970 > 0 else { return String(localized: "Paused") }
            let time = date.formatted(date: .omitted, time: .shortened)
            if calendar.isDate(date, inSameDayAs: now) { return String(localized: "Paused since \(time)") }
            if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
                calendar.isDate(date, inSameDayAs: yesterday)
            {
                return String(localized: "Paused since yesterday, \(time)")
            }
            let day = date.formatted(.dateTime.day().month(.abbreviated))
            return String(localized: "Paused since \(day), \(time)")
        }

        /// What Resume will do.
        static func held(_ count: Int) -> String {
            switch count {
            case 0: String(localized: "None of its routines were on, so Resume turns none on.")
            case 1:
                String(
                    localized:
                        "Resume turns back on the routine the pause turned off. Ones that were off stay off.")
            default:
                String(
                    localized:
                        "Resume turns back on the \(count) routines the pause turned off. Ones that were off stay off.")
            }
        }
    }

    /// Pause or Resume in a Bot's menus.
    struct PauseMenuItem: View {
        let contact: Contact
        @Environment(\.screens) private var app

        var body: some View {
            if let app, let pauses = app.botPauses, let profile = app.pauseProfile(of: contact) {
                Group {
                    if pauses.paused[profile] != nil {
                        Button("Resume", systemImage: "play") { BotPausing.resume(contact, in: app) }
                    } else {
                        Button("Pause", systemImage: "pause") { BotPausing.pause(contact, in: app) }
                    }
                }
                .disabled(app.pausingUnavailable != nil || pauses.busy.contains(profile))
            }
        }
    }

    /// One quiet line while a Bot is paused: since when, and Resume. The same line says what went
    /// wrong, with the whole reason in its tip.
    struct BotPausedLine: View {
        let contact: Contact
        /// Room to say what a pause means; the profile's panel is too narrow.
        var showsDetail = true
        @Environment(\.screens) private var app

        var body: some View {
            if let app, let pauses = app.botPauses, let profile = app.pauseProfile(of: contact),
                BotPausing.shows(contact, in: app)
            {
                let pause = pauses.paused[profile]
                let problem = pauses.problems[profile]
                let isBusy = pauses.busy.contains(profile)
                HStack(spacing: 8) {
                    words(pause, problem: problem, isBusy: isBusy)
                    Spacer(minLength: 0)
                    action(pause, problem: problem, isBusy: isBusy, profile: profile, app: app, pauses: pauses)
                }
                .padding(.leading, 14)
                .padding(.trailing, StatusLook.actionInset)
                .zoomedFrame(minHeight: StatusLook.strip)
                .frame(maxWidth: .infinity, alignment: .leading)
                .statusSurface()
                .accessibilityElement(children: .contain)
            }
        }

        private func words(_ pause: BotPause?, problem: String?, isBusy: Bool) -> some View {
            let lead = lead(pause, isBusy: isBusy)
            let tip = problem ?? pause.map { BotPausing.held($0.heldRoutines.count) } ?? ""
            return HStack(spacing: 8) {
                if let problem, !isBusy {
                    StripMark(systemImage: "exclamationmark.circle.fill", color: Theme.danger)
                    Text(verbatim: problem)
                        .scaledFont(size: StatusLook.words)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                } else {
                    StripMark(systemImage: "pause.circle")
                    StatusWords(
                        lead: lead,
                        detail: showsDetail && pause != nil && !isBusy
                            ? String(localized: "Its routines are off. What you send still reaches it.") : nil)
                }
            }
            .contentShape(Rectangle())
            .macTip(tip, hint: false)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: "\(contact.name): \(isBusy ? lead : problem ?? lead)"))
            .accessibilityValue(Text(verbatim: problem == nil && !isBusy ? tip : ""))
        }

        private func lead(_ pause: BotPause?, isBusy: Bool) -> String {
            if isBusy, pause?.isResuming == true { return String(localized: "Resuming…") }
            guard let pause, !isBusy || pause.isSettled else { return String(localized: "Pausing…") }
            return BotPausing.since(pause.since)
        }

        @ViewBuilder private func action(
            _ pause: BotPause?, problem: String?, isBusy: Bool, profile: String, app: AppModel, pauses: BotPauses
        ) -> some View {
            if isBusy {
                ProgressView()
                    .controlSize(.small)
                    .padding(.trailing, 8)
                    .accessibilityHidden(true)
            } else if let pause {
                // Still trying to pause; Resume stays in the Bot's menus.
                let isRetry = problem != nil && !pause.isSettled
                Button(isRetry ? LocalizedStringKey("Try Again") : LocalizedStringKey("Resume")) {
                    if isRetry { BotPausing.retry(contact, in: app) } else { BotPausing.resume(contact, in: app) }
                }
                .statusAction()
                .disabled(app.pausingUnavailable != nil)
                .macTip(app.pausingUnavailable ?? "", hint: false)
                .accessibilityLabel(
                    isRetry ? Text("Try pausing \(contact.name) again") : Text("Resume \(contact.name)"))
                .accessibilityHint(Text(verbatim: app.pausingUnavailable ?? ""))
            } else {
                Button {
                    pauses.dismissProblem(profile)
                } label: {
                    Image(systemName: "xmark").zoomedFont(size: 10, weight: .semibold)
                }
                .statusIcon()
                .macTip("Dismiss")
                .accessibilityLabel(Text("Dismiss"))
            }
        }
    }
#endif
