import Foundation

/// The parts of a saved prompt that change each time, typed as `{{domain}}`. The web app reads the
/// same prompts by the same rules (`promptVariables.ts`): anything else in braces is left as it is,
/// so a template of another tool's goes out as written.
public enum PromptBlanks {
    public enum Part: Equatable, Sendable {
        case text(String)
        /// `written` is the blank with its braces, for one that's left as it is.
        case blank(name: String, written: String)
    }

    static let longestName = 40

    /// The prompt cut at its blanks. Put back together, the parts are the prompt again.
    public static func parts(of prompt: String) -> [Part] {
        let letters = Array(prompt.unicodeScalars)
        var parts: [Part] = []
        var textStart = 0
        var at = 0
        while at < letters.count {
            guard let end = blankEnd(in: letters, from: at) else {
                at += 1
                continue
            }
            if textStart < at { parts.append(.text(string(letters[textStart..<at]))) }
            // The same Arabic letter can be typed two ways: they're one blank.
            let name = string(letters[(at + 2)..<(end - 2)]).precomposedStringWithCanonicalMapping
            parts.append(.blank(name: name, written: string(letters[at..<end])))
            at = end
            textStart = end
        }
        if textStart < letters.count { parts.append(.text(string(letters[textStart...]))) }
        return parts
    }

    /// Each blank's name once, in the order they come.
    public static func names(in prompt: String) -> [String] {
        var names: [String] = []
        for case .blank(let name, _) in parts(of: prompt) where !names.contains(name) { names.append(name) }
        return names
    }

    /// The prompt with its blanks filled. One without a value stays as written, and a value goes in
    /// as typed: a blank inside it isn't filled.
    public static func fill(_ prompt: String, with values: [String: String]) -> String {
        parts(of: prompt).map { part in
            switch part {
            case .text(let text): return text
            case .blank(let name, let written):
                guard let value = values[name], !value.isEmpty else { return written }
                return value
            }
        }.joined()
    }

    /// Where the blank starting at `start` ends, past its braces; `nil` when none starts there.
    private static func blankEnd(in letters: [Unicode.Scalar], from start: Int) -> Int? {
        guard start + 1 < letters.count, letters[start] == "{", letters[start + 1] == "{" else { return nil }
        if start > 0, letters[start - 1] == "{" || letters[start - 1] == "$" || letters[start - 1] == "\\" {
            return nil
        }
        let first = start + 2
        var at = first
        while at < letters.count, letters[at] != "{", letters[at] != "}" {
            guard at - first < longestName else { return nil }
            at += 1
        }
        guard at + 1 < letters.count, letters[at] == "}", letters[at + 1] == "}", isName(letters[first..<at]) else {
            return nil
        }
        if at + 2 < letters.count, letters[at + 2] == "}" { return nil }
        return at + 2
    }

    /// A letter first, then letters, digits, `_` and `-`, in words with one space between them.
    private static func isName(_ letters: ArraySlice<Unicode.Scalar>) -> Bool {
        guard let first = letters.first, isLetter(first), letters.last != " " else { return false }
        var afterSpace = false
        for letter in letters {
            if letter == " " {
                if afterSpace { return false }
                afterSpace = true
            } else {
                guard isLetter(letter) || isMarkOrNumber(letter) || letter == "_" || letter == "-" else {
                    return false
                }
                afterSpace = false
            }
        }
        return true
    }

    private static func isLetter(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter: true
        default: false
        }
    }

    private static func isMarkOrNumber(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .nonspacingMark, .spacingMark, .enclosingMark, .decimalNumber, .letterNumber, .otherNumber: true
        default: false
        }
    }

    private static func string(_ letters: ArraySlice<Unicode.Scalar>) -> String {
        var view = String.UnicodeScalarView()
        view.append(contentsOf: letters)
        return String(view)
    }
}
