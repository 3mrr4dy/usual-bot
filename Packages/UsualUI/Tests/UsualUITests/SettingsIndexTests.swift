#if os(macOS)
    import CoreGraphics
    import Testing

    @testable import UsualUI

    /// Search in the Mac's Settings: what it finds, and where each thing it finds is.
    struct SettingsIndexTests {
        private func groups(_ query: String, isSignedIn: Bool = true, hasModels: Bool = true) -> [SettingsGroup?] {
            SettingsEntry.find(query, isSignedIn: isSignedIn, hasModels: hasModels).map(\.group)
        }

        @Test(
            arguments: [
                ("dark", .appearance), ("SHORTCUT hot", .quickMessage), ("touch id", .appLock),
                ("داكن", .appearance), ("الإشعارات", .alerts), ("مُفاتيح", .model),
            ] as [(String, SettingsGroup)])
        func findsASettingByItsOtherWords(query: String, group: SettingsGroup) {
            #expect(groups(query).contains(group))
        }

        @Test func everyWordHasToMatch() {
            #expect(groups("dark shortcut").isEmpty)
            #expect(groups("   ").isEmpty)
        }

        @Test func leavesOutWhatThePageWouldNotShow() {
            #expect(!groups("sign out", isSignedIn: false).contains(.connection))
            #expect(!groups("openrouter", hasModels: false).contains(.model))
            #expect(groups("openrouter").contains(.model))
        }

        @Test func everyPageCanBeFoundAndNoTwoEntriesShareAnID() {
            #expect(Set(SettingsEntry.all.map(\.page)) == Set(SettingsPage.allCases))
            #expect(Set(SettingsEntry.all.map(\.id)).count == SettingsEntry.all.count)
        }

        @Test func thePageColumnRunsDownItsTwoGroups() {
            // The arrows move through `allCases`, and the column draws each group in turn.
            let pages = SettingsPage.allCases
            #expect(pages == pages.filter { !$0.isOnGateway } + pages.filter(\.isOnGateway))
        }

        @Test(arguments: [(464, 16), (684, 28), (1200, 32)] as [(CGFloat, CGFloat)])
        func marginsFollowThePageWidth(page: CGFloat, gutter: CGFloat) {
            #expect(abs(SettingsLook.gutter(page: page) - gutter) < 0.01)
        }
    }
#endif
