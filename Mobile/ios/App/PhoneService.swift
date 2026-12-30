import Foundation
import HermesKit
import WebKit

/// No web view. Only the migration from versions 1–2 uses the previous cookie store.
final class PhoneService: NSObject, HTTPTransport, URLSessionTaskDelegate, Sendable {
    let server: ServerAddress
    let urlSession: URLSession
    private let relay: String

    enum Failure: Error {
        case signIn, offline, wrongServer, unsupported, rateLimit
    }

    init(server: ServerAddress, gatewayID: String = "") {
        self.server = server
        relay = gatewayID
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = .shared
        configuration.urlCache = nil
        configuration.timeoutIntervalForRequest = 25
        configuration.timeoutIntervalForResource = 150
        urlSession = URLSession(configuration: configuration)
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        // Never forward a password or a file to a redirected host.
        completionHandler(nil)
    }

    @MainActor
    func migrate() async {
        // Import each origin once. An explicit logout or a switch back to a
        // previous host must never silently replay the old WebKit login.
        let key = "NativeLoginMigratedOrigins"
        let done = UserDefaults.standard.stringArray(forKey: key) ?? []
        guard !done.contains(server.origin),
            let base = URL(string: server.origin + "/") else { return }
        let cookies = await WKWebsiteDataStore.default().httpCookieStore.allCookies()
        guard !Task.isCancelled else { return }
        for cookie in cookies where cookie.isSecure && cookie.domain.lowercased() == base.host?.lowercased() {
            guard Self.isSignIn(cookie) else { continue }
            HTTPCookieStorage.shared.setCookie(cookie)
        }
        UserDefaults.standard.set(done + [server.origin], forKey: key)
    }

    private static func isSignIn(_ cookie: HTTPCookie) -> Bool {
        let name = cookie.name.replacingOccurrences(of: #"^__(Host|Secure)-"#, with: "", options: .regularExpression)
        return name.hasPrefix("hermes_session_") || name == "hermes_webapp_signin"
            || name.hasPrefix("hermes_webapp_signin_")
    }

    func clearSignIn() {
        guard let base = URL(string: server.origin + "/") else { return }
        for cookie in HTTPCookieStorage.shared.cookies(for: base) ?? [] where cookie.domain == base.host && Self.isSignIn(cookie) {
            HTTPCookieStorage.shared.deleteCookie(cookie)
        }
    }

    private func request(_ path: String, json: Data? = nil) async throws -> Data {
        guard let url = URL(string: server.origin + path), server.contains(url.absoluteString) else {
            throw Failure.wrongServer
        }
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let json {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = json
        }
        let (data, response) = try await urlSession.data(for: request, delegate: self)
        guard let status = (response as? HTTPURLResponse)?.statusCode else { throw Failure.offline }
        switch status {
        case 200..<300: return data
        case 401: throw Failure.signIn
        case 429: throw Failure.rateLimit
        case 403, 404: throw Failure.wrongServer
        default: throw Failure.offline
        }
    }

    func signIn(user: String, password: String) async throws {
        struct Providers: Decodable {
            struct Provider: Decodable { let name: String; let supports_password: Bool? }
            let providers: [Provider]
        }
        let available = try await request("/api/auth/providers")
        let providers = try JSONDecoder().decode(Providers.self, from: available).providers
        guard let provider = providers.first(where: { $0.supports_password == true }) else {
            throw Failure.unsupported
        }
        let body = try JSONEncoder().encode(["provider": provider.name, "username": user, "password": password])
        _ = try await request("/auth/password-login", json: body)
    }

    func connect() async throws -> AppModel {
        struct Account: Decodable { let user_id: String; let provider: String? }
        struct Deployment: Decodable {
            struct Route: Decodable { let id: String; let signedIn: Bool }
            let gateways: [Route]
        }
        let decoder = JSONDecoder()
        let account = try decoder.decode(Account.self, from: await request("/api/auth/me"))
        let deployment = try decoder.decode(Deployment.self, from: await request("/api/app"))
        let routes = deployment.gateways.filter(\.signedIn)
        guard routes.count == 1, let route = routes.first,
            route.id.range(of: "^[a-zA-Z0-9_-]{1,128}$", options: .regularExpression) != nil
        else { throw Failure.wrongServer }
        let transport = PhoneService(server: server, gatewayID: route.id)
        return try await AppModel.connectedPhone(
            address: GatewayAddress(parsing: server.origin), account: account.user_id,
            provider: account.provider ?? "", transport: transport, session: transport.urlSession)
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        guard let url = request.url, server.contains(url.absoluteString), !relay.isEmpty else {
            throw Failure.wrongServer
        }
        let path = String(url.absoluteString.dropFirst(server.origin.count))
        var native = request
        if path != "/api/auth/ws-ticket" && path != "/api/auth/me" && path != "/api/status" {
            guard path.hasPrefix("/api/"),
                let proxied = URL(string: server.origin + "/api/gateways/" + relay + "/http" + path)
            else { throw Failure.unsupported }
            native.url = proxied
        }
        native.setValue(nil, forHTTPHeaderField: "Authorization")
        native.setValue(nil, forHTTPHeaderField: "Cookie")
        native.setValue(server.origin, forHTTPHeaderField: "Origin")
        let (data, response) = try await urlSession.data(for: native, delegate: self)
        guard let result = response as? HTTPURLResponse else { throw Failure.offline }
        return (data, result)
    }
}
