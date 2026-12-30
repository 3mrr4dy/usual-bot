import HermesKit
import SwiftUI
import UIKit
import UsualUI

/// Own one native model per chosen server. Restoring and authenticating never
/// recreate a live model when the app comes back into the foreground.
@MainActor
final class ConversationController: UIHostingController<PhoneWorkspace> {
    let server: ServerAddress
    private let state: PhoneState
    var shield: PhoneShield { state.shield }
    var changeServer: (() -> Void)? {
        didSet { state.changeServer = changeServer }
    }

    init(server: ServerAddress) {
        self.server = server
        state = PhoneState(server: server)
        super.init(rootView: PhoneWorkspace(state: state))
    }

    #if DEBUG && targetEnvironment(simulator)
        convenience init(demo: Void) {
            self.init(server: try! ServerAddress("https://preview.example.ts.net"))
            let model = AppModel.demo()
            let screen = ProcessInfo.processInfo.environment["USUALBOT_DEMO"]
            if screen == "Conversation" {
                model.requestedContactID = model.sidebarContacts.first?.id
            } else if screen == "Assistant", let home = model.gateways.last {
                model.switchTo(home.id)
                model.requestedContactID = model.sidebarContacts.first(where: \.isMainBot)?.id
            }
            state.model = model
        }
    #endif

    @MainActor required dynamic init?(coder: NSCoder) { nil }
    func shortcut(_ name: String) { state.shortcut(name) }
    func leave() { state.leave() }
    func retry() { state.retry() }
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        shield.attach(to: view.window)
    }

    func foreground(_ active: Bool) {
        state.model?.setForeground(active)
        if !active { shield.background() }
    }
}

@MainActor @Observable
final class PhoneState {
    let service: PhoneService
    let presenter = SignInSheet()
    let shield = PhoneShield()
    var model: AppModel? {
        didSet { shield.bind(model?.lock) }
    }
    var changeServer: (() -> Void)?
    var connecting = true
    var needsSignIn = false
    var problem: String?
    private var queued: String?
    private var connected = false
    private var work: Task<Void, Never>?

    init(server: ServerAddress) { service = PhoneService(server: server) }

    func appeared() {
        connected = true
        if let queued { shortcut(queued) }
    }

    func shortcut(_ item: String) {
        guard connected else { queued = item; return }
        if let lock = model?.lock, lock.isLocked {
            lock.afterUnlock { [weak self] in self?.shortcut(item) }
            return
        }
        queued = nil
        NotificationCenter.default.post(
            name: Notification.Name(item == "newSession" ? "UsualBotOpenSessions" : "UsualBotOpenBots"),
            object: nil)
    }

    func retry() {
        if let model { model.reconnect() } else { connect() }
    }

    func leave() {
        work?.cancel()
        work = nil
        connected = false
        let old = model
        model = nil
        if old?.isSignedIn == true { old?.signOut() }
        service.clearSignIn()
    }

    func connect(user: String? = nil, password: String? = nil) {
        guard work == nil, model == nil else { return }
        connecting = true
        problem = nil
        work = Task { [weak self, service] in
            do {
                await service.migrate()
                if let user, let password { try await service.signIn(user: user, password: password) }
                try Task.checkCancellation()
                let model = try await service.connect()
                if Task.isCancelled { model.setForeground(false); return }
                self?.model = model
                self?.needsSignIn = false
            } catch {
                guard !Task.isCancelled else { return }
                switch error {
                case PhoneService.Failure.signIn:
                    self?.needsSignIn = true
                    if user != nil { self?.problem = "Hermes couldn’t verify that username and password." }
                case PhoneService.Failure.rateLimit:
                    self?.problem = "Too many attempts. Wait a moment before signing in again."
                case PhoneService.Failure.unsupported:
                    self?.problem = "This server doesn’t offer password sign-in."
                case PhoneService.Failure.wrongServer:
                    self?.problem = "Check the server address, Tailscale account and connected gateway."
                default:
                    self?.problem = "Can’t reach your server. Check Tailscale and your internet connection."
                }
            }
            self?.connecting = false
            self?.work = nil
        }
    }
}

struct PhoneWorkspace: View {
    let state: PhoneState

    var body: some View {
        Group {
            if let model = state.model {
                UsualUI.RootView(model: model, presenter: state.presenter) {
                    Button("Server Address") { state.changeServer?() }
                } gatewayMenu: {
                    Button("Server Address") { state.changeServer?() }
                }
                .task {
                    model.watchNetwork()
                    await Task.yield()
                    state.appeared()
                }
                .onChange(of: model.session) { _, value in
                    if case .signedOut = value {
                        state.leave()
                        state.needsSignIn = true
                    }
                }
            } else if state.needsSignIn {
                PhoneLogin(state: state)
            } else if let problem = state.problem {
                ContentUnavailableView {
                    Label("Can’t connect", systemImage: "wifi.exclamationmark")
                } description: {
                    Text(problem)
                } actions: {
                    Button("Try Again") { state.retry() }.buttonStyle(.borderedProminent)
                    Button("Server Address") { state.changeServer?() }
                }
            } else {
                ProgressView("Connecting…")
            }
        }
        .task { if state.model == nil { state.connect() } }
    }
}
