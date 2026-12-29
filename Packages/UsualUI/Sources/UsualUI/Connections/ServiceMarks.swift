#if os(macOS)
    import AppKit
    import SwiftUI

    /// Source of truth is Web/src/features/apps/serviceMarks.tsx. Only the packaged assets
    /// are decoded. Rendering an app must never tell an outside server what's connected.
    @MainActor enum ServiceMarks {
        private struct Mark: Decodable {
            let also: [String]
            let words: String
            let svg: String
        }

        private static let marks: [String: Mark] = {
            guard let url = Bundle.module.url(forResource: "ServiceMarks", withExtension: "json"),
                let data = try? Data(contentsOf: url),
                let catalog = try? JSONDecoder().decode([String: Mark].self, from: data)
            else { return [:] }
            return catalog
        }()

        private static let aliases: [String: String] = {
            var result: [String: String] = [:]
            for (name, mark) in marks {
                result[name] = name
                for alias in mark.also { result[alias] = name }
            }
            return result
        }()

        private static var cache: [String: NSImage] = [:]

        static func key(_ raw: String) -> String? {
            let parts = raw.lowercased().split { !$0.isASCII || (!$0.isLetter && !$0.isNumber) }
                .filter { !["mcp", "api", "official", "server"].contains($0) }
            if let key = aliases[parts.joined()] { return key }
            guard parts.count > 1, let first = parts.first, first != "x" else { return nil }
            return aliases[String(first)]
        }

        static func keywords(_ raw: String) -> String {
            guard let id = key(raw), let mark = marks[id] else { return "" }
            return ([id, mark.words] + mark.also).joined(separator: " ")
        }

        static func image(_ raw: String, dark: Bool) -> NSImage? {
            guard let id = key(raw), let mark = marks[id] else { return nil }
            let key = dark ? id + "-dark" : id
            if let image = cache[key] { return image }
            let svg = mark.svg.replacingOccurrences(of: "currentColor", with: dark ? "#f0f0f0" : "#111111")
            guard let image = NSImage(data: Data(svg.utf8)) else { return nil }
            cache[key] = image
            return image
        }
    }
#endif
