import HermesKit
import SwiftUI

extension View {
    /// The chat's model list over this view while `isPresented`, as a failed reply's Switch Model
    /// and the limit notice open it: a popover on the Mac, a sheet on iPhone. The list loads
    /// again as it opens, and a pick that needs a yes or fails asks here. Whether there's a list to
    /// open is `ChatThread.modelSwitchUnavailable`.
    /// `edge` and `alignment`: where the Mac's goes (`desktopPopover`).
    func modelListPopover(
        isPresented: Binding<Bool>, thread: ChatThread, agentName: String, edge: Edge = .bottom,
        alignment: HorizontalAlignment = .center
    ) -> some View {
        modifier(
            ModelListPopover(
                isPresented: isPresented, thread: thread, agentName: agentName, edge: edge, alignment: alignment))
    }
}

private struct ModelListPopover: ViewModifier {
    @Binding var isPresented: Bool
    let thread: ChatThread
    let agentName: String
    let edge: Edge
    let alignment: HorizontalAlignment
    @State private var picking = ModelPicking()

    func body(content: Content) -> some View {
        content
            .desktopPopover(isPresented: $isPresented, edge: edge, alignment: alignment) {
                ModelList(thread: thread, agentName: agentName, agentDefault: nil, picking: picking) {
                    isPresented = false
                }
                #if os(iOS)
                    .presentationDetents([.medium, .large])
                #endif
                .task { await thread.loadModels() }
            }
            .modelPickingAlerts(picking, thread: thread)
    }
}
