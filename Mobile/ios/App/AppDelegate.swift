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
        if options.shortcutItem?.type == "server" { root.changeServer() }
    }

    // The page fills the screen, so these live on the app's icon: touch and hold it.
    func windowScene(
        _ scene: UIWindowScene, performActionFor item: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        if item.type == "server" { root.changeServer() } else { root.conversation?.reload() }
        completionHandler(true)
    }

    func sceneWillEnterForeground(_ scene: UIScene) { root.conversation?.returned() }
    func sceneDidEnterBackground(_ scene: UIScene) { root.conversation?.remember() }
}

/// Shows the setup screen until there's an address, then the conversation.
final class RootController: UIViewController {
    private(set) var conversation: ConversationController?
    private let savedAddress = "ServerAddress"

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        // Checked again on every start, so an edited preference can't widen what's allowed.
        if let saved = UserDefaults.standard.string(forKey: savedAddress), let address = try? ServerAddress(saved) {
            show(address)
        } else {
            let setup = SetupController(current: nil)
            setup.chosen = { [weak self] in self?.use($0) }
            embed(setup)
        }
    }

    override var childForStatusBarStyle: UIViewController? { children.last }

    func changeServer() {
        guard let conversation, presentedViewController == nil else { return }
        let setup = SetupController(current: conversation.server)
        setup.chosen = { [weak self] address in
            self?.dismiss(animated: true)
            if address != conversation.server { self?.use(address) }
        }
        present(UINavigationController(rootViewController: setup), animated: true)
    }

    private func use(_ address: ServerAddress) {
        guard let previous = conversation else {
            UserDefaults.standard.set(address.origin, forKey: savedAddress)
            return show(address)
        }
        previous.leave { [weak self] in
            guard let self else { return }
            UserDefaults.standard.set(address.origin, forKey: savedAddress)
            show(address)
        }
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
        setNeedsStatusBarAppearanceUpdate()
    }
}
