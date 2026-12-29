import Foundation
import Testing

@testable import HermesKit

struct PromptBlanksTests {
    @Test func namesEachOnceInOrder() {
        #expect(
            PromptBlanks.names(in: "{{الموقع}} {{domain}}{{اسم العميل}} {{الموقع}} {{due_date-2}}")
                == ["الموقع", "domain", "اسم العميل", "due_date-2"])
    }

    @Test func oneArabicLetterTypedTwoWaysIsOneBlank() {
        #expect(PromptBlanks.names(in: "{{\u{0622}خر}} {{\u{0627}\u{0653}خر}}").count == 1)
    }

    @Test(arguments: [
        "{{ domain }}", "{{user.name}}", "{{#if}}", "{{/if}}", "{{a | upper}}", "{{f()}}", "{{1}}", "{{}}",
        "{{a\nb}}", "{{a  b}}", "{domain}", "{{{domain}}}", "${{domain}}", "\\{{domain}}", "{{domain", "{{",
        "{{" + String(repeating: "a", count: 41) + "}}",
    ])
    func leavesOtherBracesAlone(_ text: String) {
        #expect(PromptBlanks.names(in: text).isEmpty)
        #expect(PromptBlanks.fill(text, with: ["domain": "x", "a": "y"]) == text)
    }

    @Test func theLongestNameIsStillABlank() {
        #expect(PromptBlanks.names(in: "{{" + String(repeating: "a", count: 40) + "}}").count == 1)
    }

    @Test func valuesGoInAsTyped() {
        let filled = PromptBlanks.fill(" {{a}}\n{{b}} {{a}} {{ c }}\n", with: ["a": "$& {{b}}", "b": "B"])
        #expect(filled == " $& {{b}}\nB $& {{b}} {{ c }}\n")
        #expect(PromptBlanks.fill("{{a}} {{b}}", with: ["a": ""]) == "{{a}} {{b}}")
    }
}

struct PromptInsertionTests {
    @Test func goesAtTheCursorWithSpacesRoundIt() {
        let joined = PromptInsertion("NEW", into: "one two", at: 3)
        #expect(joined.text == "one NEW two")
        #expect(joined.cursor == 7)
        #expect(PromptInsertion("NEW", into: "onetwo", at: 3).text == "one NEW two")
        #expect(PromptInsertion("NEW ", into: "onetwo", at: 3).text == "one NEW two")
    }

    @Test func goesAfterEverythingWithoutACursor() {
        #expect(PromptInsertion("NEW", into: "draft", at: nil).text == "draft\n\nNEW")
        #expect(PromptInsertion("NEW", into: "draft\n", at: nil).text == "draft\nNEW")
        #expect(PromptInsertion("NEW", into: "", at: nil) == PromptInsertion("NEW", into: "", at: 0))
    }

    @Test func neverSplitsAQuoteOrAnEmoji() {
        let quoted = PromptInsertion("NEW", into: "a [quote] b", at: 5, keepingWhole: [NSRange(location: 2, length: 7)])
        #expect(quoted.text == "a [quote] NEW b")
        #expect(PromptInsertion("NEW", into: "👩‍👩‍👧", at: 3).text == "NEW 👩‍👩‍👧")
        #expect(PromptInsertion("NEW", into: "a", at: 99).text == "a NEW")
    }
}

@MainActor
struct SavedPromptLibraryTests {
    private let defaults = UserDefaults(suiteName: UUID().uuidString)!

    @Test func keepsTheLastUsedFirstAndTheTextAsTyped() throws {
        let library = SavedPromptLibrary(gateway: "one", defaults: defaults)
        let first = try #require(library.save(nil, title: " First ", text: " text \n"))
        let second = try #require(library.save(nil, title: "", text: "Second line\nmore"))
        #expect(first.title == "First")
        #expect(first.text == " text \n")
        #expect(second.displayTitle == "Second line")
        #expect(library.prompts.map(\.id) == [second.id, first.id])
        library.used(first.id)
        // Read again, as after a relaunch.
        #expect(SavedPromptLibrary(gateway: "one", defaults: defaults).prompts.map(\.id) == [first.id, second.id])
    }

    @Test func changesAndDeletesInPlace() throws {
        let library = SavedPromptLibrary(gateway: "one", defaults: defaults)
        let prompt = try #require(library.save(nil, title: "", text: "before"))
        library.save(prompt.id, title: "Name", text: "after")
        #expect(library.prompts.map(\.text) == ["after"])
        #expect(library.save(prompt.id, title: "Name", text: " \n") == nil)
        #expect(library.prompts.map(\.text) == ["after"])
        #expect(library.remove(prompt.id))
        #expect(SavedPromptLibrary(gateway: "one", defaults: defaults).prompts.isEmpty)
    }

    @Test func eachGatewayHasItsOwn() {
        SavedPromptLibrary(gateway: "one", defaults: defaults).save(nil, title: "", text: "secret")
        #expect(SavedPromptLibrary(gateway: "two", defaults: defaults).prompts.isEmpty)
    }

    @Test func signingOutDeletesThemForGood() {
        let library = SavedPromptShelf.library(for: "one", defaults: defaults, isKept: true)
        let other = SavedPromptShelf.library(for: "two", defaults: defaults, isKept: true)
        library.save(nil, title: "", text: "secret")
        other.save(nil, title: "", text: "kept")
        SavedPromptShelf.tidy(keeping: ["two"], defaults: defaults)
        // An editor still open can't bring them back.
        #expect(library.save(nil, title: "", text: "again") == nil)
        #expect(SavedPromptShelf.library(for: "one", defaults: defaults, isKept: true).prompts.isEmpty)
        #expect(SavedPromptShelf.library(for: "two", defaults: defaults, isKept: true) === other)
        #expect(other.prompts.map(\.text) == ["kept"])
    }

    @Test func theDemosAreNeverWritten() {
        let library = SavedPromptShelf.library(for: "demo", defaults: defaults, isKept: false)
        library.save(nil, title: "", text: "made up")
        #expect(library.prompts.count == 1)
        #expect(defaults.data(forKey: SavedPromptLibrary.keyPrefix + "demo") == nil)
    }

    @Test func searchFindsEveryWordAndPutsTitlesFirst() {
        func prompt(_ title: String, _ text: String) -> SavedPrompt {
            SavedPrompt(title: title, text: text, usedAt: .now)
        }
        let prompts = [
            prompt("Notes", "review the site"),
            prompt("Site review", "check it"),
            prompt("مراجعة", "اِفحص المَوقع"),
        ]
        #expect(SavedPrompt.matching(prompts, "REVIEW site").map(\.title) == ["Site review", "Notes"])
        #expect(SavedPrompt.matching(prompts, "الموقع").map(\.title) == ["مراجعة"])
        #expect(SavedPrompt.matching(prompts, " ").count == 3)
        #expect(SavedPrompt.matching(prompts, "review nowhere").isEmpty)
    }
}
