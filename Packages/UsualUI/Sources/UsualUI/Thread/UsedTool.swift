import Foundation
import HermesKit

/// One kind of tool a turn used, in words, for the Simple view: "Searched the web", and how often.
/// It reads a step's name and state only. What a tool was given and what came of it can hold paths,
/// commands and secrets, so those stay in the Advanced view. The web's `usedTools.ts` says the same.
struct UsedTool: Equatable, Identifiable {
    /// One thing a service was asked to do: "Search site catalog".
    struct Action: Equatable, Identifiable {
        let label: String
        var count = 0
        var failed = 0

        var id: String { label }
        /// It reads the same whether it worked or not, so it always says when it didn't.
        var note: String? {
            guard failed == count else { return UsedTool.note(count: count, failed: failed) }
            return count == 1
                ? String(localized: "didn’t work") : String(localized: "tried \(count) times, none worked")
        }
    }

    /// What it did, or that it couldn't when no call worked.
    let label: String
    let symbol: String
    /// A service's tools are one kind; this is what it was asked to do.
    let actions: [Action]
    let count: Int
    let failed: Int

    var id: String { label }

    /// After a label that says "Couldn’t …" itself when no call worked.
    static func note(count: Int, failed: Int) -> String? {
        if count == 1 { return nil }
        if failed == count { return String(localized: "tried \(count) times") }
        return failed > 0
            ? String(localized: "\(failed) of \(count) didn’t work") : String(localized: "\(count) times")
    }

    /// Each kind once, in the order they were first used. Without reasoning that comes as a tool
    /// call, and without the search for a tool once one was used.
    static func all(in steps: [ToolStep]) -> [UsedTool] {
        struct Calls {
            let name: Name
            var actions: [Action] = []
            var count = 0
            var failed = 0
        }
        let named = steps.filter { !isReasoning($0.name) }.map { (name: Name($0.name), failed: $0.state == .failed) }
        let used = named.filter { !$0.name.isDiscovery }
        var kinds: [Calls] = []
        for (name, failed) in (used.isEmpty ? named : used) {
            let index = kinds.firstIndex { $0.name.did == name.did } ?? kinds.endIndex
            if index == kinds.endIndex { kinds.append(Calls(name: name)) }
            kinds[index].count += 1
            if failed { kinds[index].failed += 1 }
            guard let action = name.action else { continue }
            let asked = kinds[index].actions.firstIndex { $0.label == action } ?? kinds[index].actions.endIndex
            if asked == kinds[index].actions.endIndex { kinds[index].actions.append(Action(label: action)) }
            kinds[index].actions[asked].count += 1
            if failed { kinds[index].actions[asked].failed += 1 }
        }
        return kinds.map { kind in
            let none = kind.failed == kind.count
            // Looking for tools is one thing, however many looks it took.
            let once = kind.name.isDiscovery
            return UsedTool(
                label: none && kind.actions.isEmpty ? kind.name.couldNot : kind.name.did, symbol: kind.name.symbol,
                actions: kind.actions, count: once ? 1 : kind.count, failed: once ? (none ? 1 : 0) : kind.failed)
        }
    }

    private static func isReasoning(_ tool: String) -> Bool {
        ["think", "thinking", "reason", "reasoning", "sequentialthinking", "sequential_thinking"]
            .contains(tool.lowercased())
    }
}

/// A tool in words. The first words say what was tried, not that it came off: "Worked on files", not
/// "Edited files". Hermes's history leaves out which calls failed, so in a chat loaded afresh a failed
/// one looks done.
private struct Name {
    let did: String
    let couldNot: String
    let symbol: String
    var action: String? = nil
    var isDiscovery = false

    init(_ tool: String) {
        if let known = Self.known(tool) {
            (did, couldNot, symbol) = known
            isDiscovery = tool == "tool_search" || tool == "tool_describe"
            return
        }
        let plain =
            tool.count <= 96
            && tool.unicodeScalars.allSatisfy {
                $0.isASCII && ($0.properties.isAlphabetic || $0 == "_" || $0 == "-" || ("0"..."9").contains($0))
            }
        // An MCP server's tool, as Hermes names it: the server, then what the tool does.
        if plain, tool.lowercased().hasPrefix("mcp__") {
            let rest = tool.dropFirst(5)
            if let split = rest.range(of: "__") {
                let service = Self.words(rest[..<split.lowerBound])
                var does = Self.words(rest[split.upperBound...])
                if !service.isEmpty {
                    // Many servers say their own name again in each tool's.
                    if does.count > service.count, does.starts(with: service) { does.removeFirst(service.count) }
                    let title = service.map(Self.capitalized).joined(separator: " ")
                    let asked = does.joined(separator: " ")
                    did = String(localized: "Used \(title)")
                    couldNot = String(localized: "Couldn’t use \(title)")
                    symbol = Self.plug
                    action = asked.isEmpty ? nil : Self.capitalized(asked)
                    return
                }
            }
        }
        let isServer = tool.lowercased().hasPrefix("mcp_")
        let does = plain ? Self.words(isServer ? tool.dropFirst(4) : tool[...]).joined(separator: " ") : ""
        symbol = isServer ? Self.plug : "wrench.and.screwdriver"
        if does.isEmpty {
            did = String(localized: "Used another tool")
            couldNot = String(localized: "Couldn’t use another tool")
        } else {
            did = String(localized: "Used \(does)")
            couldNot = String(localized: "Couldn’t use \(does)")
        }
    }

    private static let plug = "powerplug"

    private static func capitalized(_ words: String) -> String {
        words.prefix(1).uppercased() + String(words.dropFirst())
    }

    /// `search_siteCatalog` as words, "search site catalog", without the parts that are an account's
    /// or a connection's ID, or a key.
    private static func words(_ name: Substring) -> [String] {
        name.split { $0 == "_" || $0 == "-" }.filter { !looksLikeID($0) }.flatMap { part -> [String] in
            var spaced = ""
            var last: Character?
            for character in part {
                if character.isUppercase, let last, last.isLowercase || last.isNumber { spaced.append(" ") }
                spaced.append(character)
                last = character
            }
            return spaced.lowercased().split(separator: " ").map(String.init)
        }
    }

    private static func looksLikeID(_ part: Substring) -> Bool {
        let hasDigits = part.contains(where: \.isNumber)
        return part.count > 24 || (part.count >= 6 && part.allSatisfy(\.isNumber))
            || (part.count >= 8 && hasDigits && part.contains(where: \.isLetter))
    }

    private static func known(_ tool: String) -> (String, String, String)? {
        switch tool {
        case "read_file": (String(localized: "Looked at files"), String(localized: "Couldn’t read files"), "doc.text")
        case "write_file", "patch":
            (String(localized: "Worked on files"), String(localized: "Couldn’t edit files"), "pencil")
        case "search_files":
            (String(localized: "Searched files"), String(localized: "Couldn’t search files"), "magnifyingglass")
        case "terminal": (String(localized: "Ran commands"), String(localized: "Couldn’t run commands"), "terminal")
        case "read_terminal":
            (String(localized: "Looked at the terminal"), String(localized: "Couldn’t read the terminal"), "terminal")
        case "close_terminal":
            (String(localized: "Used the terminal"), String(localized: "Couldn’t close the terminal"), "terminal")
        case "process_manage":
            (
                String(localized: "Managed a running command"),
                String(localized: "Couldn’t manage a running command"), "terminal"
            )
        case "execute_code": (String(localized: "Ran code"), String(localized: "Couldn’t run code"), "curlybraces")
        case "skill_view": (String(localized: "Used a skill"), String(localized: "Couldn’t use a skill"), "book")
        case "skills_list": (String(localized: "Checked skills"), String(localized: "Couldn’t check skills"), "book")
        case "skill_manage":
            (String(localized: "Worked on a skill"), String(localized: "Couldn’t update a skill"), "book")
        case "session_search":
            (
                String(localized: "Searched earlier chats"), String(localized: "Couldn’t search earlier chats"),
                "magnifyingglass"
            )
        case "web_search":
            (String(localized: "Searched the web"), String(localized: "Couldn’t search the web"), "globe")
        case "web_extract":
            (String(localized: "Looked at web pages"), String(localized: "Couldn’t read web pages"), "globe")
        case "x_search": (String(localized: "Searched X"), String(localized: "Couldn’t search X"), "globe")
        case "delegate_task":
            (String(localized: "Asked a helper"), String(localized: "Couldn’t ask a helper"), "person.2")
        case "memory", "hindsight_retain", "hindsight_recall":
            (String(localized: "Used memory"), String(localized: "Couldn’t use memory"), "brain")
        case "todo", "todo_list":
            (
                String(localized: "Kept a to-do list"), String(localized: "Couldn’t update its to-do list"),
                "checklist"
            )
        case "cronjob":
            (String(localized: "Worked on routines"), String(localized: "Couldn’t change routines"), "alarm")
        case "text_to_speech", "fish_speak":
            (String(localized: "Worked on audio"), String(localized: "Couldn’t make audio"), "waveform")
        case "vision_analyze":
            (String(localized: "Looked at an image"), String(localized: "Couldn’t look at an image"), "photo")
        case "image_generate":
            (String(localized: "Worked on an image"), String(localized: "Couldn’t make an image"), "photo")
        case "tool_search", "tool_describe":
            (String(localized: "Looked for tools"), String(localized: "Couldn’t look for tools"), "magnifyingglass")
        // Runs a tool that `tool_search` found. Which one is in what it was given, which isn't shown.
        case "tool_call":
            (String(localized: "Used a connected tool"), String(localized: "Couldn’t use a connected tool"), plug)
        case _ where tool.hasPrefix("browser_"):
            (String(localized: "Used the browser"), String(localized: "Couldn’t use the browser"), "globe")
        // Hermes Mobile's tools, answered by the iPhone (Phone access).
        case _ where tool.hasPrefix("mobile_"):
            (String(localized: "Used your iPhone"), String(localized: "Couldn’t use your iPhone"), "iphone")
        default: nil
        }
    }
}
