#if os(macOS)
    import SwiftUI

    /// The app's own stacks (`ZoomedLayout`) share SwiftUI's names, which `@testable` lets the tests
    /// see twice. A test's plain stacks are SwiftUI's.
    typealias HStack<Content: View> = SwiftUI.HStack<Content>
    typealias VStack<Content: View> = SwiftUI.VStack<Content>
    typealias LazyVStack<Content: View> = SwiftUI.LazyVStack<Content>
    typealias LazyHStack<Content: View> = SwiftUI.LazyHStack<Content>
#endif
