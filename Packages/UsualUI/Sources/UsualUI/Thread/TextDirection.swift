import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// The direction a paragraph reads in: its first strong letter's, as Apple's natural writing
/// direction (Unicode's P2 and P3). Worked out here for TextKit 1, which aligns `.natural` by the
/// app's language, and for the marker and bar SwiftUI draws beside a paragraph.
enum TextDirection {
    /// `.natural` for words with no strong letter: a number, an emoji, a shortened link alone.
    static func of(_ text: some StringProtocol) -> NSWritingDirection {
        // Isolated words (a shortened link's label) don't decide.
        var isolates = 0
        for scalar in text.unicodeScalars {
            switch scalar.value {
            case 0x0A, 0x0D, 0x2029: isolates = 0
            case 0x2066...0x2068: isolates += 1
            case 0x2069: isolates = max(isolates - 1, 0)
            case _ where isolates > 0: continue
            case 0x200E: return .leftToRight
            case 0x200F, 0x061C: return .rightToLeft
            default:
                guard scalar.properties.isAlphabetic else { continue }
                return isRightToLeft(scalar) ? .rightToLeft : .leftToRight
            }
        }
        return .natural
    }

    static func isRightToLeft(_ text: AttributedString) -> Bool {
        of(String(text.characters)) == .rightToLeft
    }

    /// The blocks Unicode sets aside for right-to-left scripts.
    private static func isRightToLeft(_ letter: Unicode.Scalar) -> Bool {
        switch letter.value {
        case 0x0590...0x08FF, 0xFB1D...0xFDFF, 0xFE70...0xFEFF, 0x10800...0x10FFF, 0x1E800...0x1EFFF: true
        default: false
        }
    }

    /// Gives each paragraph of `text` its own direction in a copy of `style`.
    static func apply(_ style: NSParagraphStyle, to text: NSMutableAttributedString) {
        let string = text.string as NSString
        var start = 0
        while start < string.length {
            let range = string.paragraphRange(for: NSRange(location: start, length: 0))
            let paragraph = NSMutableParagraphStyle()
            paragraph.setParagraphStyle(style)
            paragraph.baseWritingDirection = of(string.substring(with: range))
            text.addAttribute(.paragraphStyle, value: paragraph, range: range)
            start = NSMaxRange(range)
        }
    }
}

extension View {
    /// Each paragraph of the text inside reads from, and lines up with, its own side. The layout
    /// around it stays as it is.
    func naturalTextDirection() -> some View {
        writingDirection(strategy: .contentBased).multilineTextAlignment(strategy: .writingDirectionBased)
    }

    /// A list item or quote that reads right to left: its marker or bar on the right, from the
    /// right edge of the reply.
    @ViewBuilder func mirrored(_ rightToLeft: Bool) -> some View {
        if rightToLeft {
            frame(maxWidth: .infinity, alignment: .leading).environment(\.layoutDirection, .rightToLeft)
        } else {
            self
        }
    }
}
