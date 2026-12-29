import SwiftUI

/// Settings' pages, in the Mac's column and on iPhone.
enum SettingsPage: String, CaseIterable, Identifiable {
    case general, notifications, voice, privacy, gateway
    /// The Mac's only: iPhone's Settings has no Plugins page.
    case plugins
    case usage

    var id: Self { self }

    var title: LocalizedStringResource {
        switch self {
        case .general: "General"
        case .notifications: "Notifications"
        case .voice: "Voice"
        case .privacy: "Privacy"
        case .gateway: "Gateway"
        case .plugins: "Plugins"
        case .usage: "Usage"
        }
    }

    var icon: String {
        switch self {
        case .general: "gearshape"
        case .notifications: "bell"
        case .voice: "waveform"
        case .privacy: "lock"
        case .gateway: "server.rack"
        case .plugins: "puzzlepiece.extension"
        case .usage: "chart.bar"
        }
    }

    /// Whether the page's settings are this device's or the gateway's.
    var isOnGateway: Bool {
        switch self {
        case .general, .notifications, .voice, .privacy: false
        case .gateway, .plugins, .usage: true
        }
    }
}

/// A group of settings that the Mac's search can scroll to.
public enum SettingsGroup: String, Sendable, CaseIterable {
    case view, appearance, chat, hiddenBots, browser, labs, diagnostics, mac, quickMessage, pushToTalk, about
    case alerts, push, permission
    case voice, calls, deviceVoice
    case appLock
    case checkup, model, askHermes, bringOver, gateways, connection
}

extension View {
    /// Names a section for the Mac's search. Nothing on iPhone, whose Settings has no search.
    public func settingsGroup(_ group: SettingsGroup) -> some View {
        #if os(macOS)
            containerValue(\.settingsGroup, group)
        #else
            self
        #endif
    }

    /// A section with no card behind it on the Mac: a way back, or tabs over what they change.
    func settingsBare() -> some View {
        #if os(macOS)
            containerValue(\.settingsIsBare, true)
        #else
            self
        #endif
    }
}

#if os(macOS)
    extension ContainerValues {
        @Entry var settingsGroup: SettingsGroup?
        @Entry var settingsIsBare = false
    }

    /// Where search, or a menu item, asked Settings to go.
    struct SettingsTarget: Equatable {
        /// A new one each time, so asking for the same place twice goes there twice.
        let id = UUID()
        let group: SettingsGroup
    }

    extension EnvironmentValues {
        @Entry var settingsTitle: LocalizedStringResource?
        @Entry var settingsTarget: SettingsTarget?
    }
#endif
