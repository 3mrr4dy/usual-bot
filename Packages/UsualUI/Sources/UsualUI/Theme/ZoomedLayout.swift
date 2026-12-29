#if os(macOS)
    import SwiftUI

    /// Space grows with the Mac's zoom as type does (`Zoom`). The zoom rides on the environment,
    /// which SwiftUI's own stacks and padding ignore, so a zoomed window had big words in rows
    /// packed as tight as at 100%. Here the app's stacks and written-out paddings follow it with
    /// nothing to remember at each one:
    ///
    /// - `HStack`, `VStack` and their lazy kin are these, not SwiftUI's. Their `spacing` is at the
    ///   default size, a constant's included, so don't pass one already grown.
    /// - `padding` with a number written out (`.padding(.horizontal, 12)`) is at the default size.
    ///   One worked out in code (a `CGFloat`) is taken as it is, since it's often measured on
    ///   screen: a constant wants `zoomedPadding`.
    ///
    /// `SwiftUI.HStack` and `fixedPadding` stay put, for what lines up with the window's buttons.
    extension Theme {
        /// `zoomed`, in whole points, so text under a gap isn't set between a 1× screen's pixels;
        /// half points up to 3 pt, or those wouldn't change. Exact at 100%.
        static func zoomedSpace(_ length: CGFloat, for size: DynamicTypeSize) -> CGFloat {
            let factor = Zoom.factor(size)
            if factor == 1 { return length }
            let steps: CGFloat = abs(length) <= 3 ? 2 : 1
            return (length * factor * steps).rounded() / steps
        }
    }

    struct HStack<Content: View>: View {
        private let alignment: VerticalAlignment
        private let spacing: CGFloat?
        private let content: Content
        @Environment(\.windowZoom) private var zoom

        init(
            alignment: VerticalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content
        ) {
            self.alignment = alignment
            self.spacing = spacing
            self.content = content()
        }

        var body: some View {
            SwiftUI.HStack(alignment: alignment, spacing: spacing.map { Theme.zoomedSpace($0, for: zoom) }) { content }
        }
    }

    struct VStack<Content: View>: View {
        private let alignment: HorizontalAlignment
        private let spacing: CGFloat?
        private let content: Content
        @Environment(\.windowZoom) private var zoom

        init(
            alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content
        ) {
            self.alignment = alignment
            self.spacing = spacing
            self.content = content()
        }

        var body: some View {
            SwiftUI.VStack(alignment: alignment, spacing: spacing.map { Theme.zoomedSpace($0, for: zoom) }) { content }
        }
    }

    struct LazyVStack<Content: View>: View {
        private let alignment: HorizontalAlignment
        private let spacing: CGFloat?
        private let pinnedViews: PinnedScrollableViews
        private let content: Content
        @Environment(\.windowZoom) private var zoom

        init(
            alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil,
            pinnedViews: PinnedScrollableViews = .init(), @ViewBuilder content: () -> Content
        ) {
            self.alignment = alignment
            self.spacing = spacing
            self.pinnedViews = pinnedViews
            self.content = content()
        }

        var body: some View {
            SwiftUI.LazyVStack(
                alignment: alignment, spacing: spacing.map { Theme.zoomedSpace($0, for: zoom) },
                pinnedViews: pinnedViews
            ) { content }
        }
    }

    struct LazyHStack<Content: View>: View {
        private let alignment: VerticalAlignment
        private let spacing: CGFloat?
        private let content: Content
        @Environment(\.windowZoom) private var zoom

        init(
            alignment: VerticalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content
        ) {
            self.alignment = alignment
            self.spacing = spacing
            self.content = content()
        }

        var body: some View {
            SwiftUI.LazyHStack(alignment: alignment, spacing: spacing.map { Theme.zoomedSpace($0, for: zoom) }) {
                content
            }
        }
    }

    struct ZoomedPadding: ViewModifier {
        let edges: Edge.Set
        let length: CGFloat
        @Environment(\.windowZoom) private var zoom

        func body(content: Content) -> some View {
            content.fixedPadding(edges, Theme.zoomedSpace(length, for: zoom))
        }
    }

    // A written-out number prefers `Int` or `Double` over SwiftUI's `CGFloat`, which is what picks
    // these over its own.
    extension View {
        nonisolated func padding(_ length: Int) -> ModifiedContent<Self, ZoomedPadding> {
            modifier(ZoomedPadding(edges: .all, length: CGFloat(length)))
        }

        nonisolated func padding(_ length: Double) -> ModifiedContent<Self, ZoomedPadding> {
            modifier(ZoomedPadding(edges: .all, length: length))
        }

        nonisolated func padding(_ edges: Edge.Set, _ length: Int) -> ModifiedContent<Self, ZoomedPadding> {
            modifier(ZoomedPadding(edges: edges, length: CGFloat(length)))
        }

        nonisolated func padding(_ edges: Edge.Set, _ length: Double) -> ModifiedContent<Self, ZoomedPadding> {
            modifier(ZoomedPadding(edges: edges, length: length))
        }
    }
#endif

import SwiftUI

extension View {
    /// Padding by a constant at the default size, grown by the Mac's zoom. iPhone keeps it.
    nonisolated func zoomedPadding(_ edges: Edge.Set = .all, _ length: CGFloat) -> some View {
        #if os(macOS)
            modifier(ZoomedPadding(edges: edges, length: length))
        #else
            padding(edges, length)
        #endif
    }

    /// Padding in screen points whatever the zoom, such as beside the window's buttons.
    nonisolated func fixedPadding(_ edges: Edge.Set = .all, _ length: CGFloat) -> some View {
        padding(edges, length)
    }
}
