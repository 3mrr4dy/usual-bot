import HermesKit
import SwiftUI

/// Stop didn't reach Hermes, so the reply runs on. Retry asks again; the bar goes once the reply
/// ends, however it ends.
struct StopFailedBar: View {
    let thread: ChatThread

    var body: some View {
        if let failure = thread.stopFailure {
            HStack(spacing: 8) {
                Image(systemName: "exclamationmark.circle.fill")
                    .zoomedFont(size: 12)
                    .foregroundStyle(Theme.danger)
                    .accessibilityHidden(true)
                Text("Couldn't stop the reply: \(failure)")
                    .scaledFont(size: StatusLook.words)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(2)
                    .padding(.vertical, 9)
                Spacer(minLength: 0)
                Button("Retry") { thread.stop() }
                    .statusAction()
                    .disabled(!thread.canSend)
                    .accessibilityLabel(Text("Retry Stop"))
                    .accessibilityHint(Text("Tries to stop the reply again"))
            }
            .padding(.leading, 14)
            .zoomedPadding(.trailing, StatusLook.actionInset)
            .zoomedFrame(minHeight: StatusLook.strip)
            .frame(maxWidth: .infinity, alignment: .leading)
            .statusSurface()
            .accessibilityElement(children: .contain)
        }
    }
}
