import AuthenticationServices
import HermesKit
import SwiftUI

/// The system authentication session is only for an external sign-in opened
/// explicitly in Settings. Conversations are entirely SwiftUI.
@MainActor
final class SignInSheet: NSObject, SignInPresenter, ASWebAuthenticationPresentationContextProviding {
    private var sheet: ASWebAuthenticationSession?

    func present(_ url: URL, onCancel: @escaping @MainActor () -> Void) {
        guard url.scheme == "https" else { onCancel(); return }
        let session = ASWebAuthenticationSession(url: url, callback: .customScheme("usualbot-unused")) { _, error in
            if error != nil { Task { @MainActor in onCancel() } }
        }
        session.presentationContextProvider = self
        sheet = session
        if !session.start() { onCancel() }
    }

    func dismiss() {
        sheet?.cancel()
        sheet = nil
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            return scenes.compactMap(\.keyWindow).first ?? UIWindow(windowScene: scenes[0])
        }
    }
}

struct PhoneLogin: View {
    let state: PhoneState
    @State private var user = ""
    @State private var password = ""
    @FocusState private var focused: Field?
    private enum Field { case user, password }

    private var canSubmit: Bool {
        !state.connecting && !user.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !password.isEmpty
    }

    private func submit() {
        guard canSubmit else { return }
        focused = nil
        state.connect(user: user.trimmingCharacters(in: .whitespacesAndNewlines), password: password)
        password = ""
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Username", text: $user)
                        .textContentType(.username).textInputAutocapitalization(.never)
                        .autocorrectionDisabled().focused($focused, equals: .user)
                        .submitLabel(.next).onSubmit { focused = .password }
                    SecureField("Password", text: $password)
                        .textContentType(.password).focused($focused, equals: .password)
                        .submitLabel(.go).onSubmit(submit)
                } header: {
                    Text(state.service.server.origin).textCase(nil)
                } footer: {
                    if let problem = state.problem { Text(problem).foregroundStyle(.red) }
                }
                Section {
                    Button(action: submit) {
                        HStack { Spacer(); if state.connecting { ProgressView() } else { Text("Sign In").bold() }; Spacer() }
                    }.disabled(!canSubmit)
                }
            }
            .navigationTitle("Sign in to Hermes")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Server", systemImage: "server.rack") { state.changeServer?() }
                }
            }
        }
    }
}
