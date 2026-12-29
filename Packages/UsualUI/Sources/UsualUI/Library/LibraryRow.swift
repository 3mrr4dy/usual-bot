import HermesKit
import SwiftUI

/// One Library item: a picture or an icon, its name, and where and when it was sent.
struct LibraryRow: View {
    let item: LibraryItem
    /// The chat or room it's in.
    let chat: Contact
    /// Its copy is coming down to open.
    var opening = false
    /// A room file's bytes, for its picture.
    var roomFile: (@MainActor (LibraryItem) async throws -> Data)?

    var body: some View {
        HStack(spacing: 12) {
            LibraryThumbnail(item: item, roomFile: roomFile)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title)
                    .scaledFont(size: 14, weight: .medium)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(verbatim: detail)
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            if opening { ProgressView().controlSize(.small) }
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: spokenLabel))
    }

    /// "docs.example.com · Atlas · Yesterday", or "Launch crew · Scribe · 10:42".
    private var detail: String {
        var parts: [String] = []
        if let host = item.host, item.title != item.address { parts.append(host) }
        parts.append(chat.name)
        if let author { parts.append(author) }
        if let date = item.date { parts.append(ContactRow.stamp(for: date)) }
        return parts.joined(separator: " · ")
    }

    /// Who sent it, where the chat's name doesn't say: you, or a room's member.
    private var author: String? {
        switch item.author {
        case .you: String(localized: "You")
        case .agent: nil
        case .member(let name): name
        }
    }

    fileprivate var spokenLabel: String {
        let kind =
            switch item.kind {
            case .image: String(localized: "Image")
            case .file: String(localized: "File")
            case .link: String(localized: "Link")
            }
        return "\(kind), \(item.title), \(detail)"
    }
}

#if os(macOS)
    /// A picture among pictures: only itself, square; its name shows on hover and to VoiceOver.
    struct LibraryTile: View {
        let item: LibraryItem
        let chat: Contact
        /// As shown, zoom included.
        let side: CGFloat
        var opening = false
        var roomFile: (@MainActor (LibraryItem) async throws -> Data)?

        var body: some View {
            LibraryThumbnail(item: item, roomFile: roomFile, side: side)
                .overlay {
                    if opening {
                        ProgressView().controlSize(.small)
                            .padding(8)
                            .background(.regularMaterial, in: Circle())
                    }
                }
                .tip(item.title, hint: false)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: LibraryRow(item: item, chat: chat).spokenLabel))
        }
    }
#endif

/// A small picture of an image, or an icon for what a file or link is.
struct LibraryThumbnail: View {
    let item: LibraryItem
    var roomFile: (@MainActor (LibraryItem) async throws -> Data)?
    /// A tile's side as shown; a row's picture has its own.
    var side: CGFloat?

    @Environment(\.media) private var store
    @State private var image: Image?
    @Zoomed private var size: CGFloat = 40
    @Zoomed private var radius: CGFloat = 8

    private var fills: Bool { side != nil }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius)
        // The square is the layout and the picture only an overlay: one that fills a square is
        // larger than it, and in a stack it made the stack, and so the clip, as large as itself.
        shape.fill(Theme.selection)
            .frame(width: side ?? size, height: side ?? size)
            .overlay { picture.allowsHitTesting(false) }
            .clipShape(shape)
            .overlay(shape.strokeBorder(Theme.border))
            .accessibilityHidden(true)
            .task(id: item.id) { await load() }
    }

    @ViewBuilder private var picture: some View {
        if let image {
            image.resizable().scaledToFill()
        } else {
            VStack(spacing: 6) {
                Image(systemName: symbol).scaledFont(size: fills ? 20 : 16)
                // A tile with no picture says which it is.
                if fills {
                    Text(item.title).scaledFont(size: 11.5).lineLimit(2).truncationMode(.middle)
                        .multilineTextAlignment(.center)
                }
            }
            .foregroundStyle(Theme.secondaryInk)
            .padding(.horizontal, fills ? 6 : 0)
        }
    }

    private var symbol: String {
        switch item.kind {
        case .image: return "photo"
        case .link: return "link"
        case .file:
            switch MediaLoading.kind(of: item.title) {
            case .audio: return "waveform"
            case .video: return "film"
            case .image: return "photo"
            case .file: return FileKind(path: item.title)?.symbol ?? "doc"
            }
        }
    }

    /// A picture's small copy, when it can be read; the icon stays otherwise, offline included. One
    /// on the web keeps its icon: a picture of it would fetch from a site before you chose to.
    private func load() async {
        guard item.kind == .image, image == nil else { return }
        if case .web = item.source { return }
        let data: Data?
        if item.roomFile != nil {
            data = try? await roomFile?(item)
        } else {
            data = try? await MediaLoading.data(item.source, store: store, profile: item.profile)
        }
        guard let data else { return }
        image = await MediaLoading.image(data, maxPixels: fills ? 480 : 160)
    }
}
