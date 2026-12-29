import Foundation

/// How the Library is sorted, and which days it shows, as on the web (`libraryGroups.ts`).
public struct LibraryOrder: Equatable, Sendable {
    public enum Sort: CaseIterable, Sendable { case date, name }
    public enum Period: CaseIterable, Sendable { case all, today, lastWeek, older }
    /// The heading an item goes under. Something with no time counts as older.
    public enum Day: Hashable, Sendable { case today, yesterday, lastWeek, older }

    public var sort = Sort.date
    public var ascending = false
    public var period = Period.all

    public init() {}

    /// Items under the days they were sent; under no day when sorted by name.
    public struct Group: Equatable, Sendable {
        public let day: Day?
        public let items: [LibraryItem]
    }

    /// `items` sorted. Ties keep the order they came in, such as two items of one message.
    public func sorted(_ items: [LibraryItem]) -> [LibraryItem] {
        items.enumerated().sorted { a, b in
            let order = ascending ? compare(a.element, b.element) : compare(b.element, a.element)
            return order == .orderedSame ? a.offset < b.offset : order == .orderedAscending
        }.map(\.element)
    }

    private func compare(_ a: LibraryItem, _ b: LibraryItem) -> ComparisonResult {
        switch sort {
        case .name: return a.title.localizedStandardCompare(b.title)
        case .date:
            let (first, second) = (a.date ?? .distantPast, b.date ?? .distantPast)
            return first == second ? .orderedSame : first < second ? .orderedAscending : .orderedDescending
        }
    }

    /// Those of `sorted` in the chosen period, under their days.
    public func groups(_ sorted: [LibraryItem], now: Date = .now, calendar: Calendar = .current) -> [Group] {
        let days = Days(now: now, calendar: calendar)
        let kept = sorted.filter { includes(days.day(of: $0.date)) }
        guard !kept.isEmpty else { return [] }
        guard sort == .date else { return [Group(day: nil, items: kept)] }
        var groups: [Group] = []
        var start = 0
        for index in 1...kept.count {
            let day = days.day(of: kept[start].date)
            if index == kept.count || days.day(of: kept[index].date) != day {
                groups.append(Group(day: day, items: Array(kept[start..<index])))
                start = index
            }
        }
        return groups
    }

    private func includes(_ day: Day) -> Bool {
        switch period {
        case .all: true
        case .today: day == .today
        case .lastWeek: day != .older
        case .older: day == .older
        }
    }

    /// Where each day starts, worked out once for a whole list.
    private struct Days {
        let today: Date
        let yesterday: Date
        let week: Date

        init(now: Date, calendar: Calendar) {
            today = calendar.startOfDay(for: now)
            yesterday = calendar.date(byAdding: .day, value: -1, to: today) ?? today
            week = calendar.date(byAdding: .day, value: -6, to: today) ?? today
        }

        func day(of date: Date?) -> Day {
            guard let date, date >= week else { return .older }
            return date >= today ? .today : date >= yesterday ? .yesterday : .lastWeek
        }
    }
}

/// Moving with the arrow keys through pictures laid out in rows, each day starting a new one.
public enum LibraryGrid {
    public enum Step: Sendable { case back, forward, up, down }

    /// The place reached from `index` in groups of these sizes, `columns` to a row; the ends stay put.
    public static func index(from index: Int, _ step: Step, groups: [Int], columns: Int) -> Int {
        let count = groups.reduce(0, +)
        guard count > 0, columns > 0, index >= 0, index < count else { return 0 }
        switch step {
        case .back: return max(0, index - 1)
        case .forward: return min(count - 1, index + 1)
        case .up, .down:
            var rows: [Range<Int>] = []
            var start = 0
            for size in groups {
                for first in stride(from: start, to: start + size, by: columns) {
                    rows.append(first..<min(first + columns, start + size))
                }
                start += size
            }
            guard let row = rows.firstIndex(where: { $0.contains(index) }) else { return index }
            let next = step == .up ? row - 1 : row + 1
            guard rows.indices.contains(next) else { return index }
            return min(rows[next].lowerBound + index - rows[row].lowerBound, rows[next].upperBound - 1)
        }
    }
}
