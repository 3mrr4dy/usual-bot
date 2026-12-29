#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI

    enum WorkspacePage: String, CaseIterable, Identifiable {
        case apps, prompts, memory, history, activity, mac
        var id: String { rawValue }
        var title: String {
            switch self {
            case .apps: String(localized: "Connections")
            case .prompts: String(localized: "Saved Prompts")
            case .memory: String(localized: "Memory")
            case .history: String(localized: "Earlier Chats")
            case .activity: String(localized: "Activity")
            case .mac: String(localized: "From My Mac")
            }
        }
        var icon: String {
            switch self {
            case .apps: "square.grid.2x2"
            case .prompts: "text.book.closed"
            case .memory: "brain"
            case .history: "clock.arrow.circlepath"
            case .activity: "waveform.path.ecg"
            case .mac: "macbook"
            }
        }
        var keywords: String {
            switch self {
            case .apps: "Apps MCP skills plugins tools حسابات تطبيقات أدوات توصيلات اتصالات"
            case .prompts: "Templates قوالب تعليمات طلبات محفوظة"
            case .memory: "Notes ذاكرة ملاحظات"
            case .history: "History Sessions Old سجل محادثات سابقة قديمة"
            case .activity: "Tasks Routines Inbox المهام النشاط"
            case .mac: "Finder Files Clipboard Screenshot ملفات لقطة الحافظة ماك"
            }
        }
    }

    @MainActor @Observable
    public final class DesktopWorkspace {
        public static let id = "apps"
        public static let shared = DesktopWorkspace()
        var page = WorkspacePage.apps
        let intake = MacIntake()

        func show(_ page: WorkspacePage, using open: OpenWindowAction) {
            self.page = page
            open(id: Self.id)
        }
    }

    public struct WorkspaceWindow: View {
        let model: AppModel
        let showMain: () -> Void
        @State private var screen: ScreenContext
        private let workspace = DesktopWorkspace.shared
        public init(model: AppModel, grabber: any ScreenGrabber, showMain: @escaping () -> Void) {
            self.model = model
            self.showMain = showMain
            _screen = State(initialValue: ScreenContext(grabber: grabber))
        }

        public var body: some View {
            Group {
                if let gateway = model.activeGateway?.id, model.isSignedIn, !model.lock.isLocked {
                    VStack(spacing: 0) {
                        navigation
                        Divider()
                        content(gateway)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                            .background(Theme.pane)
                            .id(gateway)
                    }
                } else {
                    DesktopState(symbol: "lock", title: Text("Open Usual Bot"),
                        detail: Text("Unlock the app and connect to a gateway to use this workspace."))
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .frame(minWidth: 810, minHeight: 540)
            .background(Theme.window)
            .environment(\.media, model.media)
            .environment(\.botPictures, model.pictures)
            .environment(\.gatewayOnline, model.isOnline)
            .environment(\.linkStatus, model.linkStatus)
            .appPreferences(secondaryZoomKeys: true)
            .onChange(of: model.activeGateway?.id) { reset() }
            .onChange(of: model.isSignedIn) { reset() }
            .onChange(of: model.lock.isLocked) { if model.lock.isLocked { reset() } }
            .onDisappear { reset() }
        }

        private func reset() {
            workspace.intake.clear()
            screen.clear()
        }

        private var navigation: some View {
            @Bindable var workspace = workspace
            return DesktopTabs(title: "Workspace", values: WorkspacePage.allCases, selection: $workspace.page) {
                Text(verbatim: $0.title)
            }
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.horizontal, 14).padding(.vertical, 10)
        }

        @ViewBuilder private func content(_ gateway: String) -> some View {
            switch workspace.page {
            case .apps: ConnectionsHub(model: model)
            case .prompts: SavedPromptsView(model: model)
            case .memory: MemoryBrowser(model: model)
            case .history: BotHistoryPage(model: model, showMain: showMain)
            case .activity: WorkspaceActivity(model: model, showMain: showMain)
            case .mac: MacIntakeView(model: model, gateway: gateway, intake: workspace.intake, screen: screen, showMain: showMain)
            }
        }
    }

    private struct WorkspaceActivity: View {
        let model: AppModel
        let showMain: () -> Void
        @Environment(\.openWindow) private var openWindow

        var body: some View {
            let bots = model.contacts.filter { $0.activity == .working }
            let sessions = model.sessionRows.filter { $0.isRunning }
            let waiting = WaitingOnYou.rows(in: model)
            let groups = model.routineGroups
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    Text("Activity").desktopType(.title)
                    Spacer()
                    Button("Inbox", systemImage: "tray") { model.requestedInbox = true; showMain() }
                    Button("Routines", systemImage: "clock") { openWindow(id: RoutinesWindow.id) }
                }.buttonStyle(DesktopPillStyle(tone: .soft))
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        if !waiting.isEmpty {
                            Text("Needs your attention").desktopType(.heading)
                            ForEach(waiting) { item in
                                WaitingRow(row: item) { id in model.requestedContactID = id; showMain() }
                            }
                        }
                        if !bots.isEmpty || !sessions.isEmpty {
                            Text("In progress").desktopType(.heading)
                            ForEach(bots) { item in row(item.name, "Bot", item.id) }
                            ForEach(sessions) { item in row(item.name, "Session", item.id) }
                        } else if waiting.isEmpty {
                            Text("No conversations in progress").desktopType(.detail).padding(.vertical, 8)
                        }
                        HStack {
                            Text("Routine schedule").desktopType(.heading)
                            Spacer()
                            Button("Refresh", systemImage: "arrow.clockwise") { refreshID += 1 }
                                .labelStyle(.iconOnly).buttonStyle(DesktopIconButtonStyle(side: 30))
                                .disabled(loading || !model.isOnline)
                        }
                        schedule(groups)
                    }.padding(.trailing, 12)
                }.thinScroller()
            }
            .padding(22)
            .task(id: refreshID) {
                guard model.isOnline else { return }
                loading = true
                defer { loading = false }
                for group in groups {
                    guard !Task.isCancelled else { return }
                    await group.list.refresh()
                }
            }
        }

        @State private var refreshID = 0
        @State private var loading = false

        @ViewBuilder private func schedule(_ groups: [RoutineGroup]) -> some View {
            let pending = groups.contains { if case .failed = $0.list.phase { return true }; return false }
            let rows = groups.flatMap { group in
                group.ordered.filter { $0.isRunningNow || ($0.isOn && !$0.isFinished && $0.nextRun != nil) }
                    .map { Scheduled(bot: group.contact, job: $0) }
            }.sorted { a, b in
                if a.job.isRunningNow != b.job.isRunningNow { return a.job.isRunningNow }
                return a.job.nextRun ?? .distantFuture < b.job.nextRun ?? .distantFuture
            }
            if !model.isOnline {
                DesktopNotice(text: Text("Offline. Reconnect for an updated schedule."))
            } else if pending {
                DesktopNotice(text: Text("Some schedules couldn’t be checked."))
            }
            if rows.isEmpty {
                if loading {
                    DesktopSkeleton(rows: 3)
                } else if !pending && model.isOnline {
                    Text("No upcoming routines").desktopType(.detail)
                }
            }
            ForEach(rows.prefix(10)) { item in
                Button { openWindow(id: RoutinesWindow.id) } label: {
                    HStack(spacing: 12) {
                        AgentAvatar(contact: item.bot, size: 30, showsStatus: false)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(verbatim: item.job.name).lineLimit(2).naturalTextDirection()
                            Text(verbatim: item.bot.name).desktopType(.detail)
                        }
                        Spacer()
                        if item.job.isRunningNow {
                            Text("Running").desktopType(.caption)
                        } else if let date = item.job.nextRun {
                            Text(date, format: .dateTime.month().day().hour().minute()).desktopType(.detail)
                        }
                        Image(systemName: "chevron.forward").foregroundStyle(Theme.secondaryInk)
                    }
                    .padding(10).contentShape(Rectangle())
                }
                .buttonStyle(.clickable)
                .hoverHighlight(in: RoundedRectangle(cornerRadius: 10))
            }
        }

        private struct Scheduled: Identifiable {
            let bot: Contact
            let job: Routine
            var id: [String] { [bot.id, job.id] }
        }

        private func row(_ name: String, _ kind: LocalizedStringKey, _ id: Contact.ID) -> some View {
            Button { model.requestedContactID = id; showMain() } label: {
                HStack(spacing: 12) {
                    ProgressView().controlSize(.small)
                    Text(verbatim: name).lineLimit(1).naturalTextDirection()
                    Spacer()
                    Text(kind).desktopType(.caption)
                    Image(systemName: "chevron.forward")
                }.padding(12).contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .hoverHighlight(in: RoundedRectangle(cornerRadius: 10))
        }
    }
#endif
