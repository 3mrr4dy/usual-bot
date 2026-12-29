import SwiftUI

/// The geometry of a Bot's glyph, as the web draws it (`glyphShape.ts`): one flat, rounded shape
/// with two short slanted eyes set close together and off centre, as if it's glancing at something.
/// The main Bot is the round one; the others take theirs from their ID, so a Bot looks the same
/// everywhere.
enum GlyphForm: String, CaseIterable {
    /// In the web's order, which the ID picks from.
    case circle, hexagon, square, pentagon, pick, arch, drop

    /// The outlines are drawn in a box this wide, and reach this far from its middle.
    static let box: CGFloat = 48
    static let reach: CGFloat = 23.25

    init(id: String) {
        self = Self.allCases[Int(AvatarStyle.fnv1a(id) >> 24) % Self.allCases.count]
    }

    /// Where the middle of the face sits, off the box's middle.
    var face: CGPoint {
        switch self {
        case .circle: CGPoint(x: 4.2, y: -4)
        case .hexagon: CGPoint(x: 3.6, y: -1.6)
        case .square: CGPoint(x: 4, y: -3.4)
        case .pentagon: CGPoint(x: 3, y: -1)
        case .pick: CGPoint(x: 2.6, y: -5.4)
        case .arch: CGPoint(x: 4, y: -2.6)
        case .drop: CGPoint(x: 3, y: -2.4)
        }
    }

    /// The main Bot's, a circle too.
    static let mainFace = CGPoint(x: 4.6, y: -5.2)

    var outline: Path { Self.outlines[self]! }

    private static let outlines = Dictionary(uniqueKeysWithValues: allCases.map { ($0, $0.drawn()) })

    /// A corner of a shape: where it is, and how far round it's cut.
    private struct Corner {
        var at: CGPoint
        let radius: CGFloat
    }

    /// Degrees the shape leans.
    private var lean: CGFloat {
        switch self {
        case .hexagon: 10
        case .square: -9
        case .pentagon: -7
        case .pick: 176
        case .circle, .arch, .drop: 0
        }
    }

    private var corners: [Corner] {
        switch self {
        case .circle: []
        case .hexagon: Self.regular(6, radius: 0.3)
        case .pentagon: Self.regular(5, radius: 0.34)
        case .pick: Self.regular(3, radius: 0.27)
        case .square: Self.square(0.54, 0.54, 0.54, 0.54)
        case .arch: Self.square(1, 1, 0.38, 0.38)
        case .drop: Self.square(1, 0.3, 1, 1)
        }
    }

    private static func regular(_ sides: Int, radius: CGFloat) -> [Corner] {
        (0..<sides).map { index in
            let angle = (-90 + CGFloat(index) * 360 / CGFloat(sides)) * .pi / 180
            return Corner(at: CGPoint(x: cos(angle), y: sin(angle)), radius: radius)
        }
    }

    /// Its corners' radii from the top left, clockwise.
    private static func square(_ a: CGFloat, _ b: CGFloat, _ c: CGFloat, _ d: CGFloat) -> [Corner] {
        [
            Corner(at: CGPoint(x: -1, y: -1), radius: a), Corner(at: CGPoint(x: 1, y: -1), radius: b),
            Corner(at: CGPoint(x: 1, y: 1), radius: c), Corner(at: CGPoint(x: -1, y: 1), radius: d),
        ]
    }

    /// Leaned, centred and scaled to fill the box.
    private func drawn() -> Path {
        let middle = Self.box / 2
        guard self != .circle else {
            return Path(
                ellipseIn: CGRect(
                    x: middle - Self.reach, y: middle - Self.reach, width: 2 * Self.reach, height: 2 * Self.reach))
        }
        let turn = CGAffineTransform(rotationAngle: lean * .pi / 180)
        let corners = corners.map { Corner(at: $0.at.applying(turn), radius: $0.radius) }
        // Every corner is an arc and the sides join them, so the arcs' own reach is the shape's.
        var bounds = CGRect.null
        var start = CGPoint.zero
        for (index, corner) in corners.enumerated() {
            let back = Self.direction(from: corner.at, to: corners[(index + corners.count - 1) % corners.count].at)
            let on = Self.direction(from: corner.at, to: corners[(index + 1) % corners.count].at)
            let half = acos(back.x * on.x + back.y * on.y) / 2
            let deep = corner.radius / sin(half) / hypot(back.x + on.x, back.y + on.y)
            let centre = CGPoint(
                x: corner.at.x + (back.x + on.x) * deep, y: corner.at.y + (back.y + on.y) * deep)
            bounds = bounds.union(
                CGRect(
                    x: centre.x - corner.radius, y: centre.y - corner.radius, width: 2 * corner.radius,
                    height: 2 * corner.radius))
            if index == 0 {
                let cut = corner.radius / tan(half)
                start = CGPoint(x: corner.at.x + back.x * cut, y: corner.at.y + back.y * cut)
            }
        }
        let scale = 2 * Self.reach / max(bounds.width, bounds.height)
        let placed = { (point: CGPoint) in
            CGPoint(x: (point.x - bounds.midX) * scale + middle, y: (point.y - bounds.midY) * scale + middle)
        }
        var path = Path()
        path.move(to: placed(start))
        for (index, corner) in corners.enumerated() {
            path.addArc(
                tangent1End: placed(corner.at), tangent2End: placed(corners[(index + 1) % corners.count].at),
                radius: corner.radius * scale)
        }
        path.closeSubpath()
        return path
    }

    private static func direction(from: CGPoint, to: CGPoint) -> CGPoint {
        let length = hypot(to.x - from.x, to.y - from.y)
        return CGPoint(x: (to.x - from.x) / length, y: (to.y - from.y) / length)
    }
}

/// An eye's size and how far apart the two are, in the box's units: bolder on a small glyph, where
/// a true-to-scale eye would blur to a grey hair, and finer on a large one.
struct GlyphEyes: Equatable {
    let width: CGFloat
    let length: CGFloat
    let apart: CGFloat
    static let slant: CGFloat = -24

    /// `size`: the avatar's, at actual size.
    init(size: CGFloat) {
        let measures: (CGFloat, CGFloat, CGFloat) =
            switch size {
            case ...20: (6.6, 14, 14.4)
            case ...26: (6, 13.6, 13.8)
            case ...40: (5.6, 13.2, 13.2)
            case ...64: (5.2, 12.8, 12.6)
            default: (4.8, 12.4, 12.2)
            }
        (width, length, apart) = measures
    }

    /// The left eye's middle, then the right's, in the box.
    func centres(face: CGPoint) -> [CGPoint] {
        [-1, 1].map { side in
            CGPoint(
                x: GlyphForm.box / 2 + face.x + side * apart / 2, y: GlyphForm.box / 2 + face.y - side * 1.3)
        }
    }
}

/// How a Bot's glyph looks: its shape and its two colours.
struct BotGlyphStyle: Equatable {
    let form: GlyphForm
    let face: CGPoint
    let body: RGB
    let eyes: RGB

    static let mainColor = RGB(0xFF6B2C)
    /// The web's colours for Bots whose profile doesn't set one (`agentColors` there).
    static let palette = Theme.agentColors

    init(id: String, tint: String?, isMain: Bool) {
        form = isMain ? .circle : GlyphForm(id: id)
        face = isMain ? GlyphForm.mainFace : form.face
        let own = Self.palette[AvatarStyle(seed: id, paletteCount: Self.palette.count).paletteIndex]
        body = isMain ? Self.mainColor : tint.flatMap { RGB(css: $0) } ?? own
        // Dark eyes, or pale ones on a colour too dark to show them.
        let light = 0.299 * body.red + 0.587 * body.green + 0.114 * body.blue
        eyes = RGB(light < 0.3 ? 0xFFF8F0 : 0x1B1411)
    }
}
