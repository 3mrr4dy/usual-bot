#if DEBUG
    import Foundation

    extension AppModel {
        /// The demo's independent sessions, each with a chat of its own; New Session makes more.
        func showDemoSessions(now: Date) {
            let demos: [(profile: String, id: String, title: String, minutes: Double, chat: [(String, String)])] = [
                (
                    "forge", "demo-release", "Plan the 1.0 release", 25,
                    [
                        ("What's left before we can ship 1.0?", "Three things: the changelog, signing and one flaky test."),
                        ("Which first?", "The flaky test. The other two take minutes once it's green."),
                    ]
                ),
                (
                    "atlas", "demo-compare", "Compare vector databases", 190,
                    [
                        (
                            "Compare three vector databases for a small team.",
                            "I'd shortlist **Turbopuffer**, **Qdrant** and **pgvector**. If you already run Postgres, start with pgvector."
                        )
                    ]
                ),
                (
                    "forge", "demo-regex", "Explain a regular expression", 2 * 1440,
                    [
                        (
                            "What does `^\\d{4}-\\d{2}$` match?",
                            "Four digits, a hyphen, then two digits, and nothing else: `2026-12`, for example."
                        )
                    ]
                ),
            ]
            var rows: [SessionRow] = []
            for demo in demos {
                guard let ref = SessionRef(profile: demo.profile, storedID: demo.id) else { continue }
                let date = now.addingTimeInterval(-demo.minutes * 60)
                let history = demo.chat.flatMap { ask, reply in
                    [
                        HistoryMessage(role: "user", text: ask, timestamp: date.timeIntervalSince1970),
                        HistoryMessage(role: "assistant", text: reply, timestamp: date.timeIntervalSince1970),
                    ]
                }
                addDemoSession(ref, history: history)
                rows.append(SessionRow(ref: ref, title: demo.title, preview: demo.chat.last?.1, lastActive: date))
            }
            sessions.showDemo(rows)
        }

        func showDemoSession(on profile: String, title: String?) throws -> ChatThread {
            guard let ref = SessionRef(profile: profile, storedID: "demo-\(UUID().uuidString.lowercased())") else {
                throw GatewayError.invalidResponse
            }
            sessions.add(SessionRow(ref: ref, title: title, lastActive: .now, isNew: true))
            return addDemoSession(ref, history: [])
        }

        @discardableResult
        private func addDemoSession(_ ref: SessionRef, history: [HistoryMessage]) -> ChatThread {
            let thread = ChatThread.sample(ref.id, state: ThreadState(history: history, running: false))
            thread.playsDemoReplies = true
            wireAlerts(of: thread, id: ref.id)
            threads[ref.id] = thread
            return thread
        }
    }
#endif
