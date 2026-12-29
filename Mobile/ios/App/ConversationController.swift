import Network
import UIKit
import WebKit

/// The server's page in a system web view. No script message handler is installed: the page gets
/// what Safari would give it and nothing of the app's.
final class ConversationController: UIViewController {
    let server: ServerAddress
    var changeServer: (() -> Void)?
    let web: WKWebView
    let downloads = Downloads()
    private let problem = ProblemView()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let network = NWPathMonitor()
    private var themeWatch: NSKeyValueObservation?
    private var lastCrash: Date?
    private let savedPath = "LastPath"

    init(server: ServerAddress) {
        self.server = server
        let setup = WKWebViewConfiguration()
        setup.allowsInlineMediaPlayback = true
        setup.preferences.isElementFullscreenEnabled = true
        // A provider's sign-in page opens after a round trip, when WebKit no longer counts the tap
        // (Web/src/features/apps/signInPage.ts). Windows only ever go to Safari.
        setup.preferences.javaScriptCanOpenWindowsAutomatically = true
        web = WKWebView(frame: .zero, configuration: setup)
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        web.isOpaque = false
        web.backgroundColor = .clear
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
            web.isInspectable = true
        #endif
        problem.isHidden = true
        problem.retry = { [weak self] in self?.reload() }
        problem.changeServer = { [weak self] in self?.changeServer?() }
        spinner.hidesWhenStopped = true
        downloads.presenter = self
        downloads.server = server
        for child in [web, problem, spinner] {
            child.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(child)
        }
        // The page leaves room for the home indicator itself but not, in every view, for the status bar.
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            problem.topAnchor.constraint(equalTo: view.topAnchor),
            problem.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            problem.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            problem.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
        themeWatch = web.observe(\.themeColor) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.matchPage() }
        }
        // Turning Tailscale on changes the network path, so the page comes back by itself.
        network.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in self?.retryIfFailed() }
        }
        network.start(queue: .main)
        load(path: UserDefaults.standard.string(forKey: savedPath) ?? "/")
    }

    deinit { network.cancel() }

    // MARK: Loading

    private func load(path: String) {
        guard let url = URL(string: server.origin + path), server.contains(url.absoluteString) else { return }
        clearProblem()
        spinner.startAnimating()
        web.load(URLRequest(url: url, timeoutInterval: 25))
    }

    func reload() {
        if problem.isHidden, let url = web.url, server.contains(url.absoluteString) {
            web.reload()
        } else {
            load(path: UserDefaults.standard.string(forKey: savedPath) ?? "/")
        }
    }

    private func retryIfFailed() {
        if !problem.isHidden { reload() }
    }

    func loaded() {
        spinner.stopAnimating()
        remember()
    }

    /// Back in front. A server that signs you in with a cookie answers 401 once it ends; loading the
    /// page again lets that server show its own sign-in.
    func returned() {
        guard problem.isHidden else { return reload() }
        guard let url = web.url, server.contains(url.absoluteString), url.path != "/login" else { return }
        web.callAsyncJavaScript(
            "return (await fetch('/api/app', { cache: 'no-store' })).status", arguments: [:], in: nil,
            in: .defaultClient
        ) { [weak self] result in
            if case .success(let status) = result, status as? Int == 401 { self?.web.reload() }
        }
    }

    /// Keeps which chat was open: only the path, and only a conversation's.
    func remember() {
        guard let url = web.url, server.contains(url.absoluteString),
            let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath,
            path.hasPrefix("/g/")
        else { return }
        UserDefaults.standard.set(path, forKey: savedPath)
    }

    /// Forgets this server's sign-in and everything its page kept, then calls `done`.
    func leave(then done: @escaping @MainActor () -> Void) {
        web.stopLoading()
        web.navigationDelegate = nil
        UserDefaults.standard.removeObject(forKey: savedPath)
        web.configuration.websiteDataStore.removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast, completionHandler: done)
    }

    func crashed() {
        let again = lastCrash.map { Date().timeIntervalSince($0) < 30 } ?? false
        lastCrash = Date()
        if again { fail("The page stopped responding.") } else { reload() }
    }

    // MARK: What went wrong

    func fail(_ words: String) {
        spinner.stopAnimating()
        web.isHidden = true
        problem.show(words)
        matchPage()
    }

    private func clearProblem() {
        problem.isHidden = true
        web.isHidden = false
        matchPage()
    }

    // MARK: Status bar

    private func matchPage() {
        view.backgroundColor = problem.isHidden ? web.themeColor ?? .systemBackground : .systemBackground
        setNeedsStatusBarAppearanceUpdate()
    }

    /// The page can be dark while the phone is light, so the clock follows the colour behind it.
    override var preferredStatusBarStyle: UIStatusBarStyle {
        var white: CGFloat = 0
        guard problem.isHidden, let color = web.themeColor, color.getWhite(&white, alpha: nil) else { return .default }
        return white < 0.5 ? .lightContent : .darkContent
    }
}

/// Covers a page that didn't load.
final class ProblemView: UIView {
    var retry: (() -> Void)?
    var changeServer: (() -> Void)?
    private let words = UILabel()

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .systemBackground
        let title = UILabel()
        title.text = "Can’t open Usual Bot"
        title.font = .preferredFont(forTextStyle: .title2)
        title.accessibilityTraits = .header
        words.font = .preferredFont(forTextStyle: .body)
        words.textColor = .secondaryLabel
        for label in [title, words] {
            label.numberOfLines = 0
            label.textAlignment = .center
            label.adjustsFontForContentSizeCategory = true
        }
        var filled = UIButton.Configuration.filled()
        filled.title = "Try Again"
        var plain = UIButton.Configuration.plain()
        plain.title = "Change Server"
        let stack = UIStackView(arrangedSubviews: [
            title, words,
            UIButton(configuration: filled, primaryAction: UIAction { [weak self] _ in self?.retry?() }),
            UIButton(configuration: plain, primaryAction: UIAction { [weak self] _ in self?.changeServer?() }),
        ])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            stack.centerXAnchor.constraint(equalTo: centerXAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: safeAreaLayoutGuide.leadingAnchor, constant: 28),
            stack.widthAnchor.constraint(lessThanOrEqualToConstant: 420),
        ])
    }

    required init?(coder: NSCoder) { nil }

    func show(_ text: String) {
        words.text = text
        isHidden = false
        UIAccessibility.post(notification: .screenChanged, argument: words)
    }
}
