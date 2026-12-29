import Foundation

/// Duplicate Session: Hermes copies a stored session, tool results and all, into a new one on the
/// same profile. Nothing is sent, and the original isn't touched. Not Branch from Here, which starts
/// an empty session with some of the words in its message box (`openBranch`).
extension AppModel {
    /// Whether a session can be duplicated now.
    public enum SessionCopyState: Equatable, Sendable {
        /// There's nothing to copy.
        case unavailable
        /// It can't be for the moment, and why.
        case blocked(String)
        case ready
    }

    public func copyState(of row: SessionRow) -> SessionCopyState {
        guard !isDemo, !row.isNew, row.messages != 0 else { return .unavailable }
        guard let channel, case .online(let dialect) = link else {
            return .blocked(String(localized: "Reconnect first"))
        }
        if dialect != .canonical || sessions.copiesMissing === channel {
            return .blocked(String(localized: "Needs a newer Hermes"))
        }
        return row.isRunning ? .blocked(String(localized: "Available when it's done working")) : .ready
    }

    /// Copies the session, and answers the copy's ID. Throws in words for the reader.
    public func duplicateSession(_ id: Contact.ID) async throws -> Contact.ID {
        guard let row = sessionRows.first(where: { $0.id == id }) else {
            throw Self.said(String(localized: "This session is no longer on the gateway."))
        }
        switch copyState(of: row) {
        case .unavailable: throw Self.said(String(localized: "This session has no saved messages to duplicate."))
        case .blocked(let reason):
            throw Self.said(String(localized: "Can't duplicate this session yet. \(reason)."))
        case .ready: break
        }
        guard let channel else { throw GatewayError.disconnected }
        guard sessions.copying.insert(id).inserted else {
            throw Self.said(String(localized: "This session is already being duplicated."))
        }
        defer { sessions.copying.remove(id) }
        let ref = row.ref

        // The list can be behind: another app may have started work in it.
        let live: JSONValue
        do {
            live = try await channel.call(
                "session.list",
                params: [
                    "profile": .string(ref.profile), "scope": "live", "picker": true, "include_hidden": false,
                    "limit": 200,
                ])
        } catch {
            throw Self.said(String(localized: "Nothing was duplicated. \(Self.describe(error))"))
        }
        let isWorking = CanonicalProtocol.rows(live["sessions"]).contains { session in
            (session["resolved_id"]?.stringValue?.nonBlank ?? session["id"]?.stringValue) == ref.storedID
                && session["running"]?.boolValue == true
        }
        if isWorking { throw Self.said(String(localized: "This session is working. Duplicate it when it's done.")) }
        guard self.channel === channel else {
            throw Self.said(String(localized: "The connection changed. Nothing was duplicated. Try again."))
        }

        let key = sessionMarks.copyKey(for: id, messages: row.messages)
        let copy: (storedID: String, messages: Int)?
        do {
            copy = try await channel.copyStored(profile: ref.profile, sessionID: ref.storedID, key: key)
        } catch let refusal as CanonicalRefusal {
            if self.channel === channel { sessionMarks.forgetCopy(of: id) }
            throw refusal.gatewayError
        } catch GatewayError.rpc(code: -32601, _) {
            if self.channel === channel {
                sessionMarks.forgetCopy(of: id)
                sessions.copiesMissing = channel
            }
            throw Self.said(
                String(
                    localized:
                        "This gateway's Hermes can't duplicate sessions. Update Hermes, then try again. Nothing was duplicated."
                ))
        } catch {
            throw Self.said(
                String(
                    localized:
                        "Couldn't confirm the copy. \(Self.describe(error)) Trying again won't make a second one."))
        }
        // Signed out or on another link: the same key finds this copy again.
        guard self.channel === channel else {
            throw Self.said(
                String(
                    localized:
                        "The connection changed before the copy could open. Trying again won't make a second one."))
        }
        sessionMarks.forgetCopy(of: id)
        // Never shown as a duplicate unless it has the history.
        guard let copy, copy.messages > 0, copy.storedID != ref.storedID,
            let made = SessionRef(profile: ref.profile, storedID: copy.storedID),
            !botChats(of: ref.profile).contains(copy.storedID)
        else {
            throw Self.said(
                String(
                    localized:
                        "Hermes didn't return a copy with this session's history, so it wasn't opened. The original is unchanged."
                ))
        }
        let name = SessionNaming.copy(of: row.name, taken: sessionRows.map(\.name))
        sessions.add(
            SessionRow(
                ref: made, title: name, preview: row.preview, lastActive: .now, isNew: true, messages: copy.messages))
        if sessionMarks.name(made.id) == nil { sessionMarks.rename(made.id, to: name) }
        return made.id
    }

    static func said(_ words: String) -> GatewayError { .rpc(code: 0, message: words) }
}

/// Names for sessions made from another: `Trip (copy)`, then `Trip (copy 2)`. At the end, so an
/// Arabic name still reads from the right.
enum SessionNaming {
    static func copy(of name: String, taken: [String]) -> String { next(name, "copy", taken) }
    static func branch(of name: String, taken: [String]) -> String { next(name, "branch", taken) }

    private static func next(_ name: String, _ word: String, _ taken: [String]) -> String {
        let plain = name.replacingOccurrences(of: " \\(\(word)( \\d+)?\\)$", with: "", options: .regularExpression)
        let base = plain.prefix(80).trimmingCharacters(in: .whitespaces)
        var number = 1
        while true {
            let made = "\(base) (\(word)\(number > 1 ? " \(number)" : ""))"
            if !taken.contains(made) { return made }
            number += 1
        }
    }
}

extension JSONRPCChannel {
    /// A long history takes a while to copy.
    private static let copyWait: Duration = .seconds(90)

    /// `session.mutate`'s `branch` with nothing cut: a copy of the whole stored session. `nil` when
    /// the receipt names none. The same `key` always answers the same copy. A stale fence isn't
    /// tried again here: the session changed, so you're asked first.
    func copyStored(
        profile: String, sessionID: String, key: String
    ) async throws -> (storedID: String, messages: Int)? {
        let known = canonical.session(sessionID)
        let isAttached = known?.profile == profile && known?.subscriptionID != nil
        var revision = isAttached ? known?.revision : nil
        var generation = isAttached ? known?.generation : nil
        var temporary: String?
        if revision == nil || generation == nil {
            // One chosen from the sidebar may not be open: attached only for its fences.
            let snapshot = try await send(
                "session.resume",
                params: ["session_id": .string(sessionID), "profile": .string(profile), "omit_messages": true],
                timeout: Self.copyWait)
            if !isAttached {
                temporary = snapshot["subscription_id"]?.stringValue
                // Not the chat's own place in the events, should it open meanwhile.
                canonical.forget(sessionID)
            }
            do {
                guard snapshot["session_id"]?.stringValue == sessionID else { throw GatewayError.invalidResponse }
                if snapshot["running"]?.boolValue == true {
                    throw CanonicalRefusal(code: 4001, reason: "session_busy", message: "session_busy", detail: nil)
                }
            } catch {
                await dropCopyLink(temporary, sessionID: sessionID, profile: profile)
                throw error
            }
            revision = snapshot["revision"]?.intValue
            generation = snapshot["execution_generation"]?.intValue
        }
        do {
            guard let revision, let generation else { throw GatewayError.invalidResponse }
            let receipt = try await send(
                "session.mutate",
                params: [
                    "session_id": .string(sessionID), "profile": .string(profile), "request_id": .string(key),
                    "operation": "branch", "payload": [:], "expected_revision": .number(Double(revision)),
                    "expected_generation": .number(Double(generation)),
                ], timeout: Self.copyWait)
            await dropCopyLink(temporary, sessionID: sessionID, profile: profile)
            guard let copy = receipt["branched_session_id"]?.stringValue?.nonBlank else { return nil }
            return (copy, receipt["copied_messages"]?.intValue ?? 0)
        } catch {
            await dropCopyLink(temporary, sessionID: sessionID, profile: profile)
            throw error
        }
    }

    /// Lets go of the link made for the copy, unless the chat opened meanwhile and uses the same one.
    private func dropCopyLink(_ temporary: String?, sessionID: String, profile: String) async {
        guard let temporary else { return }
        let current = canonical.session(sessionID)?.subscriptionID
        guard current != temporary else { return }
        if current == nil { canonical.forget(sessionID) }
        _ = try? await send(
            "session.detach",
            params: [
                "session_id": .string(sessionID), "profile": .string(profile), "subscription_id": .string(temporary),
            ], timeout: .seconds(5))
    }
}
