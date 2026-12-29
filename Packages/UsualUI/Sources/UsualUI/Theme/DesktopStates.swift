#if os(macOS)
    import SwiftUI

    /// Labels stay in the accessibility tree. A true progress value never becomes a spinner.
    struct DesktopProgressStyle: ProgressViewStyle {
        @Environment(\.controlSize) private var controlSize
        @Environment(\.accessibilityReduceMotion) private var reduce
        @Environment(\.motionPaused) private var paused
        @Environment(\.colorSchemeContrast) private var contrast
        @Environment(\.windowZoom) private var zoom
        private var diameter: CGFloat {
            Theme.zoomed(ownDiameter, for: zoom)
        }
        private var ownDiameter: CGFloat {
            switch controlSize {
            case .mini: 12
            case .small: 14
            case .large, .extraLarge: 24
            default: 18
            }
        }

        func makeBody(configuration: Configuration) -> some View {
            Group {
                if let progress = configuration.fractionCompleted {
                    let fraction = min(1, max(0, progress))
                    VStack(alignment: .leading, spacing: 6) {
                        configuration.label
                        Capsule()
                            .fill(Theme.ink.opacity(contrast == .increased ? 0.26 : 0.1))
                            .zoomedFrame(height: controlSize == .small ? 4 : 6)
                            .overlay {
                                GeometryReader { bounds in
                                    Capsule().fill(Theme.ink).frame(width: bounds.size.width * fraction)
                                        .animation(reduce || paused ? nil : DesktopMotion.reveal(), value: fraction)
                                }
                            }
                            .accessibilityHidden(true)
                        configuration.currentValueLabel
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityValue(Text(fraction, format: .percent.precision(.fractionLength(0))))
                } else {
                    HStack(spacing: 8) {
                        if reduce || paused {
                            arc(angle: 0)
                        } else {
                            TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { frame in
                                arc(
                                    angle: frame.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1)
                                        * 360)
                            }
                        }
                        configuration.label
                        configuration.currentValueLabel
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityValue(Text("In progress"))
                }
            }
            .desktopType(.detail)
        }

        private func arc(angle: Double) -> some View {
            let width = (contrast == .increased ? 2.5 : 1.75) * Zoom.factor(zoom)
            return Circle()
                .stroke(Theme.ink.opacity(0.13), lineWidth: width)
                .overlay {
                    Circle().trim(from: 0, to: 0.66)
                        .stroke(Theme.secondaryInk, style: StrokeStyle(lineWidth: width, lineCap: .round))
                        .rotationEffect(.degrees(angle))
                }
                .frame(width: diameter - width, height: diameter - width)
                .frame(width: diameter, height: diameter)
                .accessibilityHidden(true)
        }
    }

    /// A small placeholder for lists. Geometry is stable even when motion is disabled.
    struct DesktopSkeleton: View {
        var rows = 3
        var icon = true
        @Environment(\.accessibilityReduceMotion) private var reduce
        @Environment(\.motionPaused) private var paused
        @Environment(\.colorSchemeContrast) private var contrast
        var body: some View {
            Group {
                if reduce || paused {
                    bodyRows(alpha: 0.09)
                } else {
                    TimelineView(.animation(minimumInterval: 1.0 / 16.0)) { time in
                        let wave = cos(time.date.timeIntervalSinceReferenceDate * .pi)
                        bodyRows(alpha: 0.082 + 0.027 * wave)
                    }
                }
            }
            .allowsHitTesting(false)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Loading"))
        }

        private func bodyRows(alpha: Double) -> some View {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(0..<rows, id: \.self) { row in
                    HStack(spacing: 10) {
                        if icon { Circle().zoomedFrame(width: 30, height: 30) }
                        VStack(alignment: .leading, spacing: 7) {
                            Capsule().zoomedFrame(height: 9).fractionalWidth(row % 2 == 0 ? 0.43 : 0.6)
                            Capsule().zoomedFrame(height: 8).fractionalWidth(row % 2 == 0 ? 0.82 : 0.72)
                        }
                    }
                }
            }
            .foregroundStyle(Theme.ink.opacity(contrast == .increased ? 0.25 : alpha))
            .padding(.vertical, 8)
        }
    }

    extension View {
        fileprivate func fractionalWidth(_ fraction: CGFloat) -> some View {
            hidden().frame(maxWidth: .infinity).overlay {
                GeometryReader { frame in self.frame(width: frame.size.width * fraction) }
            }
        }
    }

    /// Empty, offline and failure messages can share the same geometry without displacing rows.
    struct DesktopState: View {
        let symbol: String
        let title: Text
        var detail: Text?
        var retry: (() -> Void)?
        var body: some View {
            VStack(spacing: 8) {
                Image(systemName: symbol)
                    .scaledFont(size: 26, weight: .light)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
                title.desktopType(.heading).accessibilityAddTraits(.isHeader)
                if let detail { detail.desktopType(.detail) }
                if let retry {
                    Button("Try Again", action: retry).buttonStyle(DesktopPillStyle(tone: .soft))
                }
            }
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .zoomedFrame(maxWidth: 360)
            .padding(20)
            .accessibilityElement(children: .contain)
        }
    }

    /// In-window notices use the same contrast, outline and semantics for every non-modal error.
    struct DesktopNotice: View {
        let text: Text
        var symbol: String = "exclamationmark.circle"
        var isProblem = true
        var dismiss: (() -> Void)?
        @Zoomed private var radius: CGFloat = DesktopTokens.radius
        @Environment(\.accessibilityReduceMotion) private var reduce
        var body: some View {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: symbol).scaledFont(size: 14).foregroundStyle(isProblem ? Theme.danger : Theme.secondaryInk)
                    .accessibilityHidden(true)
                text.desktopType(.body).naturalTextDirection().textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let dismiss {
                    Button("Dismiss", systemImage: "xmark", action: dismiss)
                        .labelStyle(.iconOnly)
                        .buttonStyle(DesktopPillStyle())
                        .tip("Dismiss", hint: false)
                }
            }
            .padding(.horizontal, 14).padding(.vertical, dismiss == nil ? 12 : 6)
            .desktopLayer(.inset, in: RoundedRectangle(cornerRadius: radius))
            .accessibilityElement(children: .contain)
            .transition(DesktopMotion.transition(reduced: reduce))
        }
    }
#endif
