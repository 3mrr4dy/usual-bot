import Foundation

/// The one server this app talks to, as an exact origin: `https://host` or `https://host:port`.
/// `AddressRules.java` is the Android copy; `shared/rules.tsv` keeps the two the same.
struct ServerAddress: Equatable {
    enum Problem: String, Error {
        case empty, insecure, extra, invalid

        var words: String {
            switch self {
            case .empty: "Enter your server’s address."
            case .insecure: "Use an https address. Plain http isn’t private."
            case .extra: "Enter only the server’s address, without a path, sign-in or other details."
            case .invalid: "Check the address. It looks like https://usual-bot.your-tailnet.ts.net."
            }
        }
    }

    enum Destination: String { case app, external, blocked }

    let origin: String
    /// `<host>.<tailnet>.ts.net`. Any other name needs the owner to confirm it's theirs.
    let isTailnet: Bool

    init(_ typed: String) throws(Problem) {
        var text = typed.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !text.isEmpty else { throw .empty }
        if text.hasPrefix("http://") { throw .insecure }
        if text.hasPrefix("https://") { text.removeFirst(8) }
        if text.hasSuffix("/") { text.removeLast() }
        if text.contains(where: { "/\\?#@".contains($0) }) { throw .extra }

        let parts = text.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count <= 2 else { throw .invalid }
        var port = ""
        if parts.count == 2 {
            guard parts[1].count <= 5, parts[1].utf8.allSatisfy({ (48...57).contains($0) }),
                let number = Int(parts[1]), (1...65535).contains(number)
            else { throw .invalid }
            if number != 443 { port = ":\(number)" }
        }

        let host = String(parts[0])
        let labels = host.split(separator: ".", omittingEmptySubsequences: false)
        guard host.utf8.count <= 253, labels.count >= 2, labels.allSatisfy(Self.isLabel),
            // A numeric last label is an IP address, which has no certificate to check.
            let last = labels.last, last.utf8.contains(where: { (97...122).contains($0) }), last != "localhost"
        else { throw .invalid }
        isTailnet = host.hasSuffix(".ts.net") && labels.count == 4
        guard isTailnet || !(host == "ts.net" || host.hasSuffix(".ts.net")) else { throw .invalid }
        origin = "https://\(host)\(port)"
    }

    private static func isLabel(_ label: Substring) -> Bool {
        (1...63).contains(label.utf8.count) && label.first != "-" && label.last != "-"
            && label.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) || $0 == 45 }
    }

    /// WebKit hands over canonical addresses (lowercase host, no default port, a slash after it), so
    /// comparing the text up to that slash is exact and can't disagree with a second URL parser.
    func contains(_ url: String) -> Bool { url.hasPrefix(origin + "/") }

    func destination(of url: String) -> Destination {
        if contains(url) { return .app }
        let lower = url.lowercased()
        if lower.hasPrefix("mailto:") || lower.hasPrefix("tel:") { return .external }
        guard let scheme = ["https://", "http://"].first(where: lower.hasPrefix) else { return .blocked }
        let authority = lower.dropFirst(scheme.count).prefix { !"/\\?#".contains($0) }
        // "https://bank.example@evil.example" reads as one site and opens another.
        return authority.isEmpty || authority.contains("@") ? .blocked : .external
    }
}
