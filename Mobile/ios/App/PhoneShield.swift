import HermesKit
import SwiftUI
import UIKit
import UsualUI

/// Cover presented sheets and the keyboard as well as the chat. This scene
/// owns the cover, so reconnecting never installs more lifecycle observers.
@MainActor
final class PhoneShield {
    private weak var window: UIWindow?
    private var cover: UIWindow?
    private var lock: AppLock?
    private var away = false
    var isLocked: Bool { lock?.isLocked == true }

    func attach(to window: UIWindow?) {
        self.window = window
        if window?.windowScene?.activationState == .foregroundActive {
            becameActive()
        } else {
            update()
        }
    }

    func bind(_ next: AppLock?) {
        guard lock !== next else { return }
        lock = next
        hide()
        guard let next else { return }
        watch(next)
        attach(to: window)
    }

    func resignActive() {
        guard lock?.isOn == true, lock?.isAsking == false else { return }
        away = true
        update()
    }

    func background() {
        away = true
        lock?.wentAway()
        update()
    }

    func becameActive() {
        away = false
        lock?.cameBack()
        update()
        if let lock, lock.isLocked { Task { await lock.askIfDue() } }
    }

    private func watch(_ current: AppLock) {
        withObservationTracking {
            _ = current.isLocked
        } onChange: { [weak self, weak current] in
            Task { @MainActor in
                guard let self, let current, self.lock === current else { return }
                self.update()
                self.watch(current)
            }
        }
    }

    private func update() {
        guard let lock, let scene = window?.windowScene, away || lock.isLocked else { hide(); return }
        if lock.isLocked { window?.endEditing(true) }
        guard cover == nil else { return }
        let shield = UIWindow(windowScene: scene)
        shield.windowLevel = .alert + 1
        let host = UIHostingController(rootView: AppLockCover(lock: lock).appPreferences())
        host.view.accessibilityViewIsModal = true
        shield.rootViewController = host
        cover = shield
        shield.makeKeyAndVisible()
    }

    private func hide() {
        guard let cover else { return }
        cover.isHidden = true
        self.cover = nil
        window?.makeKey()
    }
}
