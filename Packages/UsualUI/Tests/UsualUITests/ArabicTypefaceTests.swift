#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// Stand-ins from macOS: the real file isn't in the repository, so CI doesn't have it.
    @MainActor struct ArabicTypefaceTests {
        /// Has Arabic, and Hebrew, which must stay the system's.
        private static let arial = "/System/Library/Fonts/Supplemental/Arial.ttf"
        private static let latinOnly = "/System/Library/Fonts/Supplemental/Georgia.ttf"

        private static let otherScripts = ["Hello 123", "Привет", "שלום", "สวัสดี", "हिन्दी", "中文", "かな", "한글", "😀", "❤"]

        private func typeface(_ path: String) throws -> ArabicTypeface? {
            ArabicTypeface(data: try Data(contentsOf: URL(fileURLWithPath: path)))
        }

        /// The font CoreText draws `words` in, one script at a time.
        private func drawn(_ words: String, in font: NSFont) throws -> CTFont {
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: words, attributes: [.font: font]))
            let run = try #require((CTLineGetGlyphRuns(line) as? [CTRun])?.first)
            let attributes = CTRunGetAttributes(run) as NSDictionary
            return try #require(attributes[kCTFontAttributeName] as? NSFont) as CTFont
        }

        private func name(_ words: String, in font: NSFont) throws -> String {
            CTFontCopyPostScriptName(try drawn(words, in: font)) as String
        }

        @Test(arguments: [NSFont.Weight.regular, .semibold])
        func onlyArabicLeavesTheSystemFont(weight: NSFont.Weight) throws {
            let system = NSFont.systemFont(ofSize: 15, weight: weight)
            let supplied = try typeface(Self.arial)
            let font = system.withArabic(try #require(supplied))

            #expect(try name("مرحبا", in: font).hasPrefix("Arial"))
            #expect(CTFontGetSize(try drawn("مرحبا", in: font)) == 15)
            for words in Self.otherScripts {
                #expect(try name(words, in: font) == name(words, in: system), "\(words)")
            }
        }

        @Test func withoutATypefaceTheFontIsUnchanged() throws {
            let system = NSFont.systemFont(ofSize: 15, weight: .semibold)
            #expect(system.withArabic(nil) === system)
            #expect(Font.chat(size: 15, weight: .semibold, arabic: nil) == .system(size: 15, weight: .semibold))
        }

        @Test func dataWithoutArabicIsRefused() throws {
            #expect(ArabicTypeface(data: Data("not a font".utf8)) == nil)
            #expect(try typeface(Self.latinOnly) == nil)
        }

        /// SwiftUI hands the font, fallbacks and all, to the AppKit field you type in.
        @Test func aTypedFieldKeepsTheTypeface() throws {
            let supplied = try typeface(Self.arial)
            let typeface = try #require(supplied)
            let host = NSHostingView(
                rootView: TextField("Message", text: .constant("مرحبا"), axis: .vertical)
                    .font(.chat(size: 18, arabic: typeface)))
            host.frame = CGRect(x: 0, y: 0, width: 200, height: 60)
            host.layoutSubtreeIfNeeded()

            let field = try #require(Self.field(in: host))
            let font = try #require(field.font)
            #expect(font.pointSize == 18)
            #expect(try name("مرحبا", in: font).hasPrefix("Arial"))
        }

        @Test(.enabled(if: ArabicTypeface.shared != nil, "this build has no Arabic typeface"))
        func theSuppliedTypefaceFollowsTheWeightAndDrawsOnlyArabic() throws {
            let system = NSFont.systemFont(ofSize: 15).withArabic()
            let bold = NSFont.systemFont(ofSize: 15, weight: .bold).withArabic()
            #expect(try name("مرحبا", in: system) != name("مرحبا", in: .systemFont(ofSize: 15)))
            #expect(try name("مرحبا", in: bold) != name("مرحبا", in: system))
            for words in Self.otherScripts {
                #expect(try name(words, in: system) == name(words, in: .systemFont(ofSize: 15)), "\(words)")
            }
        }

        private static func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField { return field }
            for child in view.subviews {
                if let found = field(in: child) { return found }
            }
            return nil
        }
    }
#endif
