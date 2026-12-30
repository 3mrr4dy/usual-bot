import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let root = RootController()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = root
        window.makeKeyAndVisible()
        self.window = window
        if let item = options.shortcutItem { _ = root.perform(item.type) }
    }

    func windowScene(
        _ scene: UIWindowScene, performActionFor item: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        completionHandler(root.perform(item.type))
    }

    func sceneWillEnterForeground(_ scene: UIScene) { root.conversation?.foreground(true) }
    func sceneDidEnterBackground(_ scene: UIScene) { root.conversation?.foreground(false) }
    func sceneWillResignActive(_ scene: UIScene) { root.conversation?.shield.resignActive() }
    func sceneDidBecomeActive(_ scene: UIScene) { root.conversation?.shield.becameActive() }
}

final class RootController: UIViewController {
    private(set) var conversation: ConversationController?
    private let savedAddress = "ServerAddress"

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        #if DEBUG && targetEnvironment(simulator)
            if let screen = ProcessInfo.processInfo.environment["USUALBOT_DEMO"] {
                let demo = ConversationController(demo: ())
                conversation = demo
                embed(demo)
                if screen == "NewSession" || screen == "Model" { demo.shortcut("newSession") }
                return
            }
        #endif
        if let saved = UserDefaults.standard.string(forKey: savedAddress), let address = try? ServerAddress(saved) {
            show(address)
        } else {
            let setup = SetupController(current: nil)
            setup.chosen = { [weak self] in self?.use($0) }
            embed(setup)
        }
    }

    func perform(_ action: String) -> Bool {
        guard let conversation else { return false }
        switch action {
        case "bots", "newSession": conversation.shortcut(action)
        case "server": changeServer()
        case "reload": conversation.retry()
        default: return false
        }
        return true
    }

    func changeServer() {
        guard let conversation, !conversation.shield.isLocked else { return }
        var host: UIViewController = self
        while let next = host.presentedViewController { host = next }
        guard !(host is UINavigationController && host.children.first is SetupController) else { return }
        let setup = SetupController(current: conversation.server)
        setup.chosen = { [weak self, weak host] address in
            if address == conversation.server {
                host?.dismiss(animated: true)
            } else {
                self?.dismiss(animated: true) { self?.use(address) }
            }
        }
        host.present(UINavigationController(rootViewController: setup), animated: true)
    }

    private func use(_ address: ServerAddress) {
        conversation?.leave()
        UserDefaults.standard.set(address.origin, forKey: savedAddress)
        show(address)
    }

    private func show(_ address: ServerAddress) {
        let next = ConversationController(server: address)
        next.changeServer = { [weak self] in self?.changeServer() }
        conversation = next
        embed(next)
    }

    private func embed(_ child: UIViewController) {
        for old in children {
            old.willMove(toParent: nil)
            old.view.removeFromSuperview()
            old.removeFromParent()
        }
        addChild(child)
        child.view.frame = view.bounds
        child.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(child.view)
        child.didMove(toParent: self)
    }
}
