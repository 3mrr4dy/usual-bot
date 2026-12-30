#if os(iOS)
import CryptoKit
import Foundation

/// A phone attached to a single authenticated deployment. The deployment owns
/// HTTP credentials. Hermes still issues a single-use ticket for each socket.
extension AppModel {
    public static func connectedPhone(
        address: GatewayAddress, account: String, provider: String,
        transport: any HTTPTransport, session: URLSession
    ) async throws -> AppModel {
        guard address.baseURL.scheme == "https", !account.isEmpty else { throw GatewayError.signInRequired }
        // Two accounts may share an HTTPS origin. Never display or send a draft
        // restored from another account, even briefly while the roster loads.
        let scope = SHA256.hash(data: try JSONEncoder().encode([address.baseURL.absoluteString, provider, account]))
            .map { String(format: "%02x", $0) }.joined()
        guard let defaults = UserDefaults(suiteName: "phone." + scope) else { throw GatewayError.signInRequired }
        let store = PhoneSessionStore()
        let model = AppModel(
            tokenStore: store, http: transport, defaults: defaults,
            cache: OfflineCache(directory: URL.cachesDirectory.appending(path: "UsualBot/" + scope)),
            draftsDirectory: Drafts.deviceDirectory.appending(path: scope),
            lockStore: KeychainAppLockStore(),
            makeSocket: { url in URLSessionWebSocket(url: url, session: session) },
            makeScreenSocket: { url in URLSessionScreenSocket(url: url, session: session) })
        // Complete the ordinary restoration gate. No bearer credentials are
        // read from another app or written for cookie-backed connections.
        await model.restore()
        let saved = model.gateways.first { $0.address == address }
            ?? SavedGateway(address: address, name: "Hermes", notifies: false)
        model.gateways = [saved]
        model.gatewayList.save(model.gateways)
        model.gatewayList.activeAddress = address
        model.gatewayInput = address.baseURL.absoluteString
        model.loadCache(for: address)
        let identity = TokenSet(
            accessToken: "", refreshToken: "", expiresAt: .distantFuture,
            provider: provider, userID: account)
        let auth = AuthSession(
            gateway: address, tokens: identity, store: store, http: transport,
            renewal: { _ in throw GatewayError.signInRequired })
        model.begin(auth)
        return model
    }
}

/// Cookies are kept by the origin-bound transport. Empty account metadata
/// must never be saved or later mistaken for a native bearer credential.
private struct PhoneSessionStore: TokenStore {
    func load(for gateway: GatewayAddress) throws -> TokenSet? { nil }
    func save(_ tokens: TokenSet, for gateway: GatewayAddress) throws {}
    func delete(for gateway: GatewayAddress) throws {}
}
#endif
