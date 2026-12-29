import SwiftUI

#if os(macOS)

    /// Native material is opt-in for overlays on media. Data and controls always sit on solid
    /// surfaces, so moving content behind a menu cannot change its contrast.
    enum DesktopLayer {
        case popup, dialog, inset, media

        var color: Color {
            switch self {
            case .popup: DesktopTokens.popoverFloating
            case .dialog: DesktopTokens.dialogFloating
            case .inset: DesktopTokens.dialogSurface
            case .media: .black
            }
        }

        var edge: Color {
            switch self {
            case .popup: DesktopTokens.popoverEdge
            case .dialog: DesktopTokens.dialogEdge
            case .inset: DesktopTokens.dialogBorder
            case .media: .white.opacity(0.18)
            }
        }

        func shadows(dark: Bool) -> (DesktopShadow, DesktopShadow)? {
            switch self {
            case .dialog:
                dark
                    ? (DesktopTokens.dialogDark0, DesktopTokens.dialogDark1)
                    : (DesktopTokens.dialogLight0, DesktopTokens.dialogLight1)
            case .popup, .media:
                dark
                    ? (DesktopTokens.popoverDark0, DesktopTokens.popoverDark1)
                    : (DesktopTokens.popoverLight0, DesktopTokens.popoverLight1)
            case .inset: nil
            }
        }
    }

    enum DesktopMotion {
        static func reveal(_ duration: Double = DesktopTokens.popDuration) -> Animation {
            let ease = DesktopTokens.ease
            return .timingCurve(Double(ease.0), Double(ease.1), Double(ease.2), Double(ease.3), duration: duration)
        }

        static func transition(reduced: Bool) -> AnyTransition {
            reduced
                ? .identity
                : .asymmetric(
                    insertion: .opacity.combined(with: .scale(scale: 0.98)), removal: .opacity)
        }
    }

    struct DesktopSurface<Outline: Shape>: View {
        let layer: DesktopLayer
        let shape: Outline
        var castsShadow = true
        @Environment(\.accessibilityReduceTransparency) private var opaque
        @Environment(\.colorSchemeContrast) private var contrast
        @Environment(\.colorScheme) private var scheme
        @Environment(\.displayScale) private var scale

        var body: some View {
            if let (near, far) = layer.shadows(dark: scheme == .dark), castsShadow, contrast == .standard {
                fill
                    .shadow(color: .black.opacity(near.opacity), radius: near.blur, y: near.y)
                    .shadow(color: .black.opacity(far.opacity), radius: far.blur, y: far.y)
            } else {
                fill
            }
        }

        private var fill: some View {
            ZStack {
                if layer == .media && !opaque && contrast == .standard {
                    shape.fill(.regularMaterial)
                    shape.fill(.black.opacity(0.55))
                } else {
                    shape.fill(layer.color)
                }
                shape.stroke(
                    contrast == .increased ? (layer == .media ? .white : Theme.secondaryInk) : layer.edge,
                    lineWidth: contrast == .increased ? 1.5 : max(0.5, 1 / scale))
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    struct DesktopRule: View {
        var vertical = false
        @Environment(\.colorSchemeContrast) private var contrast
        @Environment(\.displayScale) private var scale
        var body: some View {
            let line = contrast == .increased ? 1 : 1 / max(1, scale)
            Rectangle()
                .fill(contrast == .increased ? Theme.secondaryInk : DesktopTokens.dialogBorder)
                .frame(width: vertical ? line : nil, height: vertical ? nil : line)
                .accessibilityHidden(true).allowsHitTesting(false)
        }
    }

    enum DesktopType {
        case title, heading, body, label, detail, caption
        var points: CGFloat {
            switch self {
            case .title: 17
            case .heading: 15
            case .body, .label: 14
            case .detail: 13
            case .caption: 12
            }
        }
        var weight: Font.Weight {
            switch self {
            case .title, .heading: .semibold
            case .label: .medium
            default: .regular
            }
        }
    }

    extension View {
        func desktopType(_ role: DesktopType) -> some View {
            scaledFont(size: role.points, weight: role.weight)
                .foregroundStyle(role == .caption || role == .detail ? Theme.secondaryInk : Theme.ink)
        }

        func desktopLayer(_ layer: DesktopLayer, in shape: some Shape, shadow: Bool = true) -> some View {
            background { DesktopSurface(layer: layer, shape: shape, castsShadow: shadow) }
        }

        /// The host owns the actual native sheet border, shadow, title buttons and dismissal.
        func desktopSheet() -> some View {
            background(DesktopTokens.dialogFloating.ignoresSafeArea())
                .presentationBackground(DesktopTokens.dialogFloating)
                .foregroundStyle(Theme.ink)
                .tint(Theme.ink)
                .desktopFormDefaults()
                .progressViewStyle(DesktopProgressStyle())
        }
    }
#endif

extension View {
    /// A quiet floating control. Preserve the original material on iPhone.
    @ViewBuilder func controlBacking(in shape: some Shape, interactive: Bool = false) -> some View {
        #if os(macOS)
            desktopLayer(.popup, in: shape)
        #else
            glassEffect(interactive ? .regular.interactive() : .regular, in: shape)
        #endif
    }
}
