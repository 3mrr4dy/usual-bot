#if os(macOS)
    import Foundation

    /// What Settings' search finds: each setting by the name its page shows, with other words for it,
    /// Arabic ones too, as on the web (`settingsIndex.ts`).
    struct SettingsEntry: Identifiable {
        enum Needs {
            case gateway
            /// A gateway whose Hermes has the Model page.
            case models
        }

        let title: LocalizedStringResource
        let page: SettingsPage
        var group: SettingsGroup?
        let words: String
        var needs: Needs?

        var id: String { "\(page.rawValue)/\(title.key)" }

        static let all: [SettingsEntry] = [
            .init(
                title: "Simple or Advanced view", page: .general, group: .view,
                words: "mode tools steps tokens عرض بسيط متقدم"),
            .init(
                title: "Theme", page: .general, group: .appearance,
                words: "appearance dark light system colour color المظهر داكن ليلي فاتح"),
            .init(
                title: "Zoom", page: .general, group: .appearance,
                words: "appearance text size bigger smaller font تكبير تصغير حجم الخط"),
            .init(
                title: "Show routine results in full", page: .general, group: .chat,
                words: "chat routines collapse محادثة مهام"),
            .init(
                title: "Show posts from X", page: .general, group: .chat,
                words: "chat twitter links previews محادثة روابط تغريدات"),
            .init(
                title: "Send messages with", page: .general, group: .chat,
                words: "chat return enter key keyboard إرسال"),
            .init(
                title: "Hidden Bots", page: .general, group: .hiddenBots, words: "show restore unhide مخفي",
                needs: .gateway),
            .init(
                title: "Watching a Bot's browser", page: .general, group: .browser,
                words: "picture quality pixel density data متصفح جودة الصورة"),
            .init(
                title: "Labs", page: .general, group: .labs, words: "experiments features beta تجارب ميزات"),
            .init(
                title: "Diagnostics", page: .general, group: .diagnostics,
                words: "record crash reports slow export logs تشخيص أعطال سجل"),
            .init(
                title: "Launch at login", page: .general, group: .mac,
                words: "start startup open menu bar تشغيل عند الدخول"),
            .init(
                title: "Quick Message", page: .general, group: .quickMessage,
                words: "keyboard shortcut hotkey اختصار رسالة سريعة"),
            .init(
                title: "Push to Talk", page: .general, group: .pushToTalk,
                words: "hold microphone key voice read aloud تحدث ميكروفون"),
            .init(
                title: "About Usual Bot", page: .general, group: .about,
                words: "version update guide source licenses report problem help حول إصدار تحديث مساعدة"),
            .init(
                title: "Alerts", page: .notifications, group: .alerts,
                words: "notifications messages replies background tasks sound previews إشعارات تنبيهات صوت معاينة"),
            .init(
                title: "Push", page: .notifications, group: .push,
                words: "notifications closed bots on this device إشعارات", needs: .gateway),
            .init(
                title: "System permission", page: .notifications, group: .permission,
                words: "notifications allow system settings إذن إشعارات"),
            .init(
                title: "Voice and dictation", page: .voice, group: .voice,
                words: "speech speed microphone transcribe tts إملاء صوت سرعة"),
            .init(title: "Voice calls", page: .voice, group: .calls, words: "engine language realtime مكالمات لغة"),
            .init(title: "Device voice", page: .voice, group: .deviceVoice, words: "on this device speech صوت الجهاز"),
            .init(
                title: "App Lock", page: .privacy, group: .appLock,
                words: "privacy touch id password require security قفل خصوصية بصمة كلمة المرور"),
            .init(
                title: "Hermes checkup", page: .gateway, group: .checkup,
                words: "worth doing update restart health working فحص تحديث إعادة تشغيل", needs: .gateway),
            .init(
                title: "Models and keys", page: .gateway, group: .model,
                words: "provider api key account sign in openrouter llm default نموذج مفاتيح مزود", needs: .models),
            .init(
                title: "Ask Hermes", page: .gateway, group: .askHermes,
                words: "set up help email messaging مساعدة إعداد", needs: .gateway),
            .init(
                title: "Bring Over", page: .gateway, group: .bringOver,
                words: "import migrate another bot نقل استيراد", needs: .gateway),
            .init(
                title: "Gateways", page: .gateway, group: .gateways, words: "switch add server hermes بوابة خادم",
                needs: .gateway),
            .init(
                title: "Connection and sign-in", page: .gateway, group: .connection,
                words: "status address name iphone sign out account اتصال تسجيل الخروج", needs: .gateway),
            .init(
                title: "Usual Bot plugin", page: .plugins, words: "plugins add-ons install update إضافة تثبيت تحديث",
                needs: .gateway),
            .init(
                title: "Bot's Browser and Computer", page: .plugins,
                words: "plugins add-ons browse screen desktop متصفح حاسوب", needs: .gateway),
            .init(
                title: "Usage", page: .usage,
                words: "tokens cost limits plan subscription quota استخدام استهلاك تكلفة توكن حدود الخطة اشتراك رصيد"),
        ]

        static func find(_ query: String, isSignedIn: Bool, hasModels: Bool) -> [SettingsEntry] {
            let words = SettingsSearch.words(query)
            guard !words.isEmpty else { return [] }
            return all.filter { entry in
                switch entry.needs {
                case nil: break
                case .gateway: guard isSignedIn else { return false }
                case .models: guard isSignedIn, hasModels else { return false }
                }
                // The name as shown, and in English too.
                let text = [
                    String(localized: entry.title), entry.title.key, String(localized: entry.page.title), entry.words,
                ].joined(separator: " ")
                return SettingsSearch.matches(words, in: text)
            }
        }
    }

    enum SettingsSearch {
        static func words(_ query: String) -> [String] {
            fold(query).split(whereSeparator: \.isWhitespace).map(String.init)
        }

        /// Whether every folded word is in `text`, an Arabic one with or without its "the" (ال).
        static func matches(_ words: [String], in text: String) -> Bool {
            let text = fold(text)
            return words.allSatisfy { word in
                text.contains(word) || (word.hasPrefix("ال") && word.count >= 6 && text.contains(word.dropFirst(2)))
            }
        }

        /// Case, accents and vowel marks don't count, nor which alef, yaa or taa an Arabic word has.
        static func fold(_ text: String) -> String {
            let folded = text.folding(
                options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
            var scalars = String.UnicodeScalarView()
            for scalar in folded.unicodeScalars {
                switch scalar {
                case "\u{0622}", "\u{0623}", "\u{0625}", "\u{0671}": scalars.append("\u{0627}")
                case "\u{0649}": scalars.append("\u{064A}")
                case "\u{0629}": scalars.append("\u{0647}")
                case "\u{064B}"..."\u{065F}", "\u{0670}", "\u{0640}": break
                // A typed ’ finds a ' and the other way round.
                case "\u{2019}": scalars.append("'")
                default: scalars.append(scalar)
                }
            }
            return String(scalars)
        }
    }
#endif
