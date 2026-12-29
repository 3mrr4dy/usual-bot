import UIKit

/// Asks for the server's address. The sign-in itself stays on the server's own page.
final class SetupController: UIViewController, UITextFieldDelegate {
    var chosen: ((ServerAddress) -> Void)?
    private let current: ServerAddress?
    private let field = UITextField()
    private let problem = UILabel()

    init(current: ServerAddress?) {
        self.current = current
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        if current != nil {
            navigationItem.leftBarButtonItem = UIBarButtonItem(
                systemItem: .cancel, primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) })
        }

        let title = label("Connect to Usual Bot", .title1)
        title.accessibilityTraits = .header
        var hint = "Connect to Tailscale, then enter your server’s private address."
        if current != nil {
            hint += " Changing it signs this app out and removes the drafts and offline chats kept here."
        }
        let about = label(hint, .body)
        about.textColor = .secondaryLabel

        field.text = current?.origin
        field.placeholder = "https://bot.example.ts.net"
        field.accessibilityLabel = "Server address"
        field.font = .preferredFont(forTextStyle: .body)
        field.adjustsFontForContentSizeCategory = true
        field.borderStyle = .roundedRect
        field.keyboardType = .URL
        field.textContentType = .URL
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.returnKeyType = .go
        field.clearButtonMode = .whileEditing
        field.delegate = self
        // An address reads left to right in any language.
        field.semanticContentAttribute = .forceLeftToRight
        field.heightAnchor.constraint(greaterThanOrEqualToConstant: 48).isActive = true

        problem.font = .preferredFont(forTextStyle: .callout)
        problem.adjustsFontForContentSizeCategory = true
        problem.textColor = .systemRed
        problem.numberOfLines = 0
        problem.isHidden = true

        var style = UIButton.Configuration.filled()
        style.title = "Connect"
        style.buttonSize = .large
        let connect = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in self?.connect() })

        let credit = label("Independent. Not affiliated with Nous Research.", .footnote)
        credit.textColor = .secondaryLabel

        let stack = UIStackView(arrangedSubviews: [title, about, field, problem, connect, credit])
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        let scroll = UIScrollView()
        scroll.alwaysBounceVertical = true
        scroll.keyboardDismissMode = .interactive
        scroll.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scroll)
        scroll.addSubview(stack)
        // Constrain the wrapping width before measuring the labels. A placeholder
        // wider than the viewport must never compress a multi-line explanation.
        let width = stack.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -48)
        width.priority = UILayoutPriority(999)
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
            stack.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 40),
            stack.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
            stack.centerXAnchor.constraint(equalTo: scroll.frameLayoutGuide.centerXAnchor),
            scroll.contentLayoutGuide.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
            width,
            stack.widthAnchor.constraint(lessThanOrEqualToConstant: 480),
        ])
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        connect()
        return false
    }

    private func connect() {
        do {
            let address = try ServerAddress(field.text ?? "")
            problem.isHidden = true
            if address.isTailnet || address == current { return finish(address) }
            let alert = UIAlertController(
                title: "Is this your server?",
                message:
                    "\(address.origin) isn’t a Tailscale address. Whoever runs it can read your chats and what you "
                    + "type to sign in. Continue only if you run it yourself.",
                preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
            alert.addAction(
                UIAlertAction(title: "It’s Mine", style: .default) { [weak self] _ in self?.finish(address) })
            present(alert, animated: true)
        } catch {
            problem.text = error.words
            problem.isHidden = false
            UIAccessibility.post(notification: .announcement, argument: error.words)
        }
    }

    private func finish(_ address: ServerAddress) {
        field.resignFirstResponder()
        chosen?(address)
    }

    private func label(_ text: String, _ style: UIFont.TextStyle) -> UILabel {
        let label = UILabel()
        label.text = text
        label.font = .preferredFont(forTextStyle: style)
        label.adjustsFontForContentSizeCategory = true
        label.numberOfLines = 0
        label.lineBreakMode = .byWordWrapping
        label.setContentCompressionResistancePriority(.required, for: .vertical)
        return label
    }
}
