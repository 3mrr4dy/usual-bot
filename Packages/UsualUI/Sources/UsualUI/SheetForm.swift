import SwiftUI

/// A sheet's main button: Create, Add, Save, Done or Delete.
struct SheetAction {
    let title: LocalizedStringKey
    var role: ButtonRole? = nil
    /// Off until the form is filled in.
    var isEnabled = true
    /// Return presses it on the Mac. Off where pressing it by accident would lose something.
    var isDefault = true
    let perform: () -> Void
}

/// A way back to the sheet's previous page, such as the routine templates.
struct SheetBack {
    /// What VoiceOver says for Back, naming where it goes.
    let label: Text
    let perform: () -> Void
}

/// A Mac dialog keeps its actions visible while the form scrolls. The iPhone sheet keeps its
/// navigation bar. Disable interactive dismissal while saving on both.
struct SheetForm<Content: View, Extra: View>: View {
    let title: Text
    var back: SheetBack? = nil
    /// `nil` leaves Cancel out, for a sheet whose action only closes it (Done).
    var cancel: (() -> Void)? = nil
    var action: SheetAction? = nil
    var busy: LocalizedStringKey? = nil
    /// Mac only, at the bottom left: a secondary action such as Remove. On iPhone the content holds it.
    @ViewBuilder var extra: () -> Extra
    @ViewBuilder var content: () -> Content

    var body: some View {
        #if os(macOS)
            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    if let back { backButton(back).labelStyle(.iconOnly).buttonStyle(DesktopPillStyle()) }
                    title.desktopType(.heading).lineLimit(1).accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 14)
                DesktopRule()
                content().clientForm()
                if cancel != nil || action != nil || hasExtra || busy != nil {
                    DesktopRule()
                    HStack(spacing: 8) {
                        if hasExtra { extra().disabled(busy != nil) }
                        Spacer(minLength: 0)
                        // Beside the buttons it holds up, which stay where they are.
                        if let busy {
                            HStack(spacing: 6) {
                                ProgressView().controlSize(.small)
                                Text(busy).scaledFont(size: 12.5).foregroundStyle(Theme.secondaryInk)
                            }
                            .padding(.trailing, 4)
                            .accessibilityElement(children: .combine)
                        }
                        if let cancel {
                            cancelButton(cancel).buttonStyle(DesktopFilledButtonStyle(tone: .soft))
                                .desktopFocusRing(in: Capsule())
                        }
                        if let action {
                            mainButton(action)
                                .buttonStyle(DesktopFilledButtonStyle(tone: .primary))
                                .desktopFocusRing(in: Capsule())
                        }
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 12)
                    .background(DesktopTokens.dialogSurface)
                }
            }
            .desktopSheet()
            // All of it: the title and the buttons grow with the form.
            .keepsWindowZoom()
            .interactiveDismissDisabled(busy != nil)
            .onExitCommand {
                guard busy == nil else { return }
                if let cancel {
                    cancel()
                } else if let back {
                    back.perform()
                } else if let action, action.isEnabled && action.isDefault && action.role != .destructive {
                    action.perform()
                }
            }
        #else
            NavigationStack {
                content()
                    .formStyle(.grouped)
                    .thinScroller()
                    .navigationTitle(title)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            if let back { backButton(back) } else if let cancel { cancelButton(cancel) }
                        }
                        if let action {
                            ToolbarItem(placement: .confirmationAction) {
                                if busy != nil { ProgressView() } else { mainButton(action) }
                            }
                        }
                    }
            }
            .tint(Theme.ink)
            .interactiveDismissDisabled(busy != nil)
        #endif
    }

    private func backButton(_ back: SheetBack) -> some View {
        Button("Back", systemImage: "chevron.backward", action: back.perform)
            .clickable()
            .accessibilityLabel(back.label)
            // Esc goes back where there's no Cancel to take it.
            .keyboardShortcut(cancel == nil ? .cancelAction : nil)
            .disabled(busy != nil)
    }

    /// iPhone's is the system's ✕; the Mac's says Cancel.
    private func cancelButton(_ cancel: @escaping () -> Void) -> some View {
        #if os(iOS)
            Button(role: .cancel, action: cancel)
                .disabled(busy != nil)
        #else
            // The bar's buttons don't take the window's `.clickable` style, so each has its hand,
            // inside `disabled` so a disabled one keeps the arrow.
            Button("Cancel", role: .cancel, action: cancel)
                .clickable()
                .keyboardShortcut(.cancelAction)
                .disabled(busy != nil)
        #endif
    }

    /// Keeps its word (Create, Add, Delete Bot): a checkmark wouldn't say which. On iPhone the bar
    /// draws it as a plain glass button, so it's made prominent here; a destructive one stays
    /// plain, its role colouring it red.
    @ViewBuilder private func mainButton(_ action: SheetAction) -> some View {
        let button = Button(action.title, role: action.role, action: action.perform)
            .clickable()
            .keyboardShortcut(action.isDefault ? .defaultAction : nil)
            .disabled(!action.isEnabled || busy != nil)
        #if os(iOS)
            if action.role == .destructive {
                button
            } else {
                // Glass picks a label that reads on the ink, unlike `.borderedProminent`.
                button.buttonStyle(.clickable(.glassProminent))
            }
        #else
            // A destructive one stays red when it can't be pressed: faded, so you see it change.
            button.tint(Theme.prominent)
                .opacity(action.role == .destructive && !action.isEnabled ? 0.45 : 1)
        #endif
    }

    private var hasExtra: Bool { Extra.self != EmptyView.self }
}

extension SheetForm where Extra == EmptyView {
    init(
        title: Text, back: SheetBack? = nil, cancel: (() -> Void)? = nil, action: SheetAction? = nil,
        busy: LocalizedStringKey? = nil, @ViewBuilder content: @escaping () -> Content
    ) {
        self.init(
            title: title, back: back, cancel: cancel, action: action, busy: busy, extra: { EmptyView() },
            content: content)
    }
}

#if os(macOS)
    extension View {
        /// A sheet's size at the window's zoom, never taller than the screen: its form scrolls.
        func sheetFrame(width: CGFloat, height: CGFloat) -> some View {
            modifier(SheetFrame(width: width, height: height))
        }
    }

    private struct SheetFrame: ViewModifier {
        @Zoomed private var width: CGFloat
        @Zoomed private var height: CGFloat

        init(width: CGFloat, height: CGFloat) {
            _width = Zoomed(wrappedValue: width)
            _height = Zoomed(wrappedValue: height)
        }

        func body(content: Content) -> some View {
            let room = (NSScreen.main?.visibleFrame.height ?? .infinity) - 48
            content.frame(width: width, height: min(height, room))
        }
    }
#endif
