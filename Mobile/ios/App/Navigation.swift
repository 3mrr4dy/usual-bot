import UIKit
import WebKit

extension ConversationController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        let text = url.absoluteString
        if action.shouldPerformDownload {
            return decisionHandler(downloads.allows(text) ? .download : .cancel)
        }
        if let frame = action.targetFrame, !frame.isMainFrame {
            // Attachments and sandboxed widgets. They stay inside the page's own content policy.
            let local = ["about", "blob", "data"].contains(url.scheme ?? "")
            return decisionHandler(local || server.contains(text) ? .allow : .cancel)
        }
        // A link to a new window asks here first, with no frame to load in.
        guard action.targetFrame != nil else {
            decisionHandler(.cancel)
            return openWindow(action.request)
        }
        switch server.destination(of: text) {
        case .app:
            decisionHandler(.allow)
        case .external:
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated {
                UIApplication.shared.open(url)
            } else {
                fail(
                    "The server tried to send the app to \(url.host() ?? "another site"). "
                        + "Signing in has to stay on \(server.origin).")
            }
        case .blocked:
            decisionHandler(.cancel)
        }
    }

    func webView(
        _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
        decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
    ) {
        let http = response.response as? HTTPURLResponse
        if response.isForMainFrame, let status = http?.statusCode, status == 403 || status >= 500 {
            decisionHandler(.cancel)
            return fail(
                status == 403
                    ? "The server refused this device. Check that Tailscale uses the account that owns the server."
                    : "The server isn’t answering properly (\(status)). Check that Usual Bot is running on it.")
        }
        let disposition = http?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
        if disposition.hasPrefix("attachment") || !response.canShowMIMEType {
            return decisionHandler(downloads.allows(response.response.url?.absoluteString ?? "") ? .download : .cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = downloads
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = downloads
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded() }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let error = error as NSError
        // Cancelled loads, and those `decidePolicyFor` ended, already did what they should.
        guard error.domain == NSURLErrorDomain, error.code != NSURLErrorCancelled else { return }
        switch error.code {
        case NSURLErrorNotConnectedToInternet:
            fail("You’re offline. Usual Bot opens by itself once you’re connected.")
        case NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateUntrusted,
            NSURLErrorServerCertificateHasBadDate,
            NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid:
            fail("The server’s certificate couldn’t be checked. Check the address and the server’s HTTPS setup.")
        default:
            fail("Can’t reach \(server.origin). Check that Tailscale is connected and the server is on.")
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { crashed() }
}

extension ConversationController: WKUIDelegate {
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        // `window.open` comes straight here, without `decidePolicyFor`.
        openWindow(action.request)
        return nil
    }

    /// There are no second windows: our own pages show in this one and other sites in the browser.
    private func openWindow(_ request: URLRequest) {
        guard let url = request.url else { return }
        switch server.destination(of: url.absoluteString) {
        case .app: web.load(request)
        case .external: UIApplication.shared.open(url)
        case .blocked: break
        }
    }

    func webView(
        _ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
        decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
    ) {
        // iOS still asks the first time. This only saves a second question for the saved server.
        let port = origin.port == 0 || origin.port == 443 ? "" : ":\(origin.port)"
        let trusted = frame.isMainFrame && "\(origin.protocol)://\(origin.host)\(port)" == server.origin
        decisionHandler(trusted ? .grant : .deny)
    }

    func webView(
        _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor () -> Void
    ) {
        guard frame.isMainFrame, presentedViewController == nil else { return completionHandler() }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor (Bool) -> Void
    ) {
        guard frame.isMainFrame, presentedViewController == nil else { return completionHandler(false) }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}

/// Saves a file to a private temporary folder, then offers the share sheet (Files, Photos, other apps).
final class Downloads: NSObject, WKDownloadDelegate {
    weak var presenter: UIViewController?
    var server: ServerAddress?
    private var files: [ObjectIdentifier: URL] = [:]

    func allows(_ url: String) -> Bool {
        guard let server else { return false }
        return server.contains(url) || url.hasPrefix("blob:\(server.origin)/") || url.hasPrefix("data:")
    }

    func download(
        _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
        completionHandler: @escaping @MainActor (URL?) -> Void
    ) {
        let folder = FileManager.default.temporaryDirectory.appending(
            path: UUID().uuidString, directoryHint: .isDirectory)
        let name = (suggestedFilename as NSString).lastPathComponent
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appending(path: ["", ".", "..", "/"].contains(name) ? "File" : name)
            files[ObjectIdentifier(download)] = file
            completionHandler(file)
        } catch {
            completionHandler(nil)
            failed(error)
        }
    }

    func download(
        _ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
        decisionHandler: @escaping @MainActor (WKDownload.RedirectPolicy) -> Void
    ) {
        decisionHandler(allows(request.url?.absoluteString ?? "") ? .allow : .cancel)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = files.removeValue(forKey: ObjectIdentifier(download)) else { return }
        guard let presenter, presenter.presentedViewController == nil else { return discard(file) }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.completionWithItemsHandler = { [weak self] activity, completed, _, _ in
            // Choosing an activity and cancelling inside it leaves the sheet open.
            if completed || activity == nil { self?.discard(file) }
        }
        share.popoverPresentationController?.sourceView = presenter.view
        share.popoverPresentationController?.sourceRect = CGRect(
            x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
        presenter.present(share, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = files.removeValue(forKey: ObjectIdentifier(download)) { discard(file) }
        if (error as NSError).code != NSURLErrorCancelled { failed(error) }
    }

    private func discard(_ file: URL) { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }

    private func failed(_ error: Error) {
        guard let presenter, presenter.presentedViewController == nil else { return }
        let alert = UIAlertController(
            title: "Couldn’t save the file", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        presenter.present(alert, animated: true)
    }
}
