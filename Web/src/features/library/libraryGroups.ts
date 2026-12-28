/** The Library's items under the days they were sent, newest first. */
import type { LibraryItem } from '@/model/library/library'

export interface LibraryGroup {
  title: string
  items: LibraryItem[]
}

export interface LibraryOptions {
  sort: 'Date' | 'Name'
  order: 'Ascending' | 'Descending'
  period: 'All dates' | 'Today' | 'Last 7 days' | 'Older'
}

export const defaults: LibraryOptions = { sort: 'Date', order: 'Descending', period: 'All dates' }
const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/** Keep the library's original order on ties, including items in the same message. */
export function librarySelection(items: readonly LibraryItem[], options: LibraryOptions, now = Date.now()): LibraryItem[] {
  const selected = items.filter(({ date }) => {
    if (options.period === 'All dates') return true
    const day = titleOf(date, now)
    return options.period === 'Last 7 days' ? day !== 'Older' : day === options.period
  })
  const direction = options.order === 'Ascending' ? 1 : -1
  return selected.sort((a, b) => {
    if (options.sort === 'Name') return direction * names.compare(a.title, b.title)
    if (a.date === null || b.date === null) return a.date === b.date ? 0 : a.date === null ? -direction : direction
    return direction * (a.date - b.date)
  })
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

function titleOf(date: number | null, now: number): string {
  if (date === null) return 'Older'
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(new Date(date))) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return days < 7 ? 'Last 7 Days' : 'Older'
}

/** `items` stay in their order; neighbours of one time share a title. */
export function libraryGroups(items: readonly LibraryItem[], now = Date.now()): LibraryGroup[] {
  const groups = new Map<string, LibraryItem[]>()
  for (const item of items) {
    const title = titleOf(item.date, now)
    const group = groups.get(title)
    if (group) group.push(item)
    else groups.set(title, [item])
  }
  return [...groups].map(([title, items]) => ({ title, items }))
}
