import CoreText
import SwiftUI

#if canImport(AppKit)
    import AppKit
    typealias PlatformFont = NSFont
    private typealias PlatformFontDescriptor = NSFontDescriptor
#else
    import UIKit
    typealias PlatformFont = UIFont
    private typealias PlatformFontDescriptor = UIFontDescriptor
#endif

/// The typeface a build may supply for Arabic in chats (`Resources/whatsapp-sans.woff2`, which
/// isn't in the repository). It goes behind the system font as a fallback, so letters the system
/// font has stay in it, typed text needs no restyling, and nothing is registered with the system.
/// Without the file every font comes back as it was, and Arabic is SF Arabic.
final class ArabicTypeface: @unchecked Sendable {
    /// `nil` in a build without the file.
    static let shared: ArabicTypeface? = Bundle.module.url(forResource: "whatsapp-sans", withExtension: "woff2")
        .flatMap { try? Data(contentsOf: $0) }.flatMap(ArabicTypeface.init(data:))

    /// Lightest to heaviest: Apple's weights, whose places are 100 to 900 on a font's own scale.
    private static let weights: [PlatformFont.Weight] = [
        .ultraLight, .thin, .light, .regular, .medium, .semibold, .bold, .heavy, .black,
    ]

    private let face: CTFontDescriptor
    private let lock = NSLock()
    /// The fallbacks for each of `weights` asked for so far.
    private var fallbacks: [Int: [CTFontDescriptor]] = [:]

    /// `nil` for data that isn't a font with Arabic in it.
    init?(data: Data) {
        guard let found = CTFontManagerCreateFontDescriptorsFromData(data as CFData) as? [CTFontDescriptor],
            let face = found.first
        else { return nil }
        guard Self.hasArabic(face) else { return nil }
        self.face = face
    }

    /// `font` with this behind it for Arabic, at the font's own size and weight.
    func behind(_ font: PlatformFont) -> PlatformFont {
        let descriptor = font.fontDescriptor.addingAttributes([
            .cascadeList: fallbacks(for: font).map { $0 as PlatformFontDescriptor }
        ])
        #if canImport(AppKit)
            return NSFont(descriptor: descriptor, size: font.pointSize) ?? font
        #else
            return UIFont(descriptor: descriptor, size: font.pointSize)
        #endif
    }

    private func fallbacks(for font: PlatformFont) -> [CTFontDescriptor] {
        let traits = CTFontCopyTraits(font as CTFont) as NSDictionary
        let weight = (traits[kCTFontWeightTrait] as? NSNumber)?.doubleValue ?? 0
        let place =
            Self.weights.indices.min {
                abs(Double(Self.weights[$0].rawValue) - weight) < abs(Double(Self.weights[$1].rawValue) - weight)
            } ?? 3
        lock.lock()
        defer { lock.unlock() }
        if let known = fallbacks[place] { return known }
        let weightAxis = 0x7767_6874 as CFNumber  // "wght"
        let made =
            Self.systemFallbacks(at: Self.weights[place])
            + [CTFontDescriptorCreateCopyWithVariation(face, weightAxis, CGFloat((place + 1) * 100))]
        fallbacks[place] = made
        return made
    }

    /// The system's own fallbacks, but for its Arabic ones. They go before the typeface, which has
    /// Hebrew, Thai and more: CoreText ignores a fallback's `kCTFontCharacterSetAttribute`, so only
    /// a font ahead of it keeps those letters. All of them, in order: Chinese and Japanese share
    /// letters, and the first font with one draws it.
    private static func systemFallbacks(at weight: PlatformFont.Weight) -> [CTFontDescriptor] {
        let system = PlatformFont.systemFont(ofSize: PlatformFont.systemFontSize, weight: weight) as CTFont
        let usual = CTFontCopyDefaultCascadeListForLanguages(system, Locale.preferredLanguages as CFArray)
        return (usual as? [CTFontDescriptor] ?? []).filter { !hasArabic($0) }
    }

    private static func hasArabic(_ descriptor: CTFontDescriptor) -> Bool {
        var letter: [UniChar] = [0x0628]
        var glyph: [CGGlyph] = [0]
        return CTFontGetGlyphsForCharacters(CTFontCreateWithFontDescriptor(descriptor, 0, nil), &letter, &glyph, 1)
    }
}

extension PlatformFont {
    /// This font, with the supplied typeface for Arabic. For AppKit and UIKit text: set any italic
    /// first, as a font made from this one's descriptor by traits may drop its fallbacks.
    func withArabic(_ typeface: ArabicTypeface? = .shared) -> PlatformFont {
        typeface?.behind(self) ?? self
    }
}

extension Font {
    /// The system font at exactly `size` points, with the supplied typeface for Arabic. For chat
    /// text SwiftUI draws or edits. Without the file it's plain `.system`.
    static func chat(
        size: CGFloat, weight: Font.Weight = .regular, italic: Bool = false,
        arabic typeface: ArabicTypeface? = .shared
    ) -> Font {
        guard let typeface else {
            let font = Font.system(size: size, weight: weight)
            return italic ? font.italic() : font
        }
        var font = PlatformFont.systemFont(ofSize: size, weight: weight.platform)
        if italic {
            #if canImport(AppKit)
                let slanted = font.fontDescriptor.withSymbolicTraits(.italic)
                font = NSFont(descriptor: slanted, size: size) ?? font
            #else
                if let slanted = font.fontDescriptor.withSymbolicTraits(.traitItalic) {
                    font = UIFont(descriptor: slanted, size: size)
                }
            #endif
        }
        return Font(typeface.behind(font) as CTFont)
    }
}

extension View {
    /// `scaledFont(size:weight:)` with the supplied typeface for Arabic: for the message box.
    func chatFont(size: CGFloat, weight: Font.Weight = .regular) -> some View {
        modifier(ChatFont(size: size, weight: weight))
    }
}

private struct ChatFont: ViewModifier {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    let size: CGFloat
    let weight: Font.Weight

    func body(content: Content) -> some View {
        content.font(.chat(size: Theme.scaled(size, for: dynamicTypeSize), weight: weight))
    }
}

extension Font.Weight {
    fileprivate var platform: PlatformFont.Weight {
        switch self {
        case .ultraLight: .ultraLight
        case .thin: .thin
        case .light: .light
        case .medium: .medium
        case .semibold: .semibold
        case .bold: .bold
        case .heavy: .heavy
        case .black: .black
        default: .regular
        }
    }
}
