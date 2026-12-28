/** How the Sessions dialog names, finds and groups a Bot's chats. The labels are this browser's own. */
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import { earlierChatTitle } from '@/model/chat/earlierChat'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import type { SessionLabel } from '@/model/chat/sessionLabels'

export interface SessionRow {
  entry: SessionEntry
  title: string
  /** Its last message, unless that's already the title. */
  preview: string | null
  pinned: boolean
  archived: boolean
}

export interface SessionGroup {
  id: string
  title: string
  rows: SessionRow[]
}

const oneLine = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

export function sessionRow(entry: SessionEntry, label: SessionLabel): SessionRow {
  const preview = oneLine(entry.preview)
  const saved = oneLine(entry.title)
  // Hermes calls every Bot's chat in use "Bot Chat", which tells none of them apart.
  const named = oneLine(label.name) || (saved.toLowerCase() === 'bot chat' ? '' : saved)
  const title = named || preview || (entry.current ? 'New chat' : earlierChatTitle(entry))
  return {
    entry,
    title,
    preview: preview && preview !== title ? preview : null,
    pinned: label.pinned === true,
    // The chat in use is always in sight.
    archived: label.archived === true && !entry.current
  }
}

/** What people type for a day, past the page's own language. */
const dayWords: Array<{ days: number; words: string }> = [
  { days: 0, words: 'today اليوم النهارده' },
  { days: 1, words: 'yesterday أمس امبارح إمبارح' }
]

/** The words a chat's date answers to: "yesterday", its weekday within the week, its month and year, here and in Arabic. */
function whenWords(time: number, now: Date, locale?: string): Set<string> {
  if (!Number.isFinite(time) || time <= 0) return new Set()
  const date = new Date(time)
  const ago = daysAgo(date, now)
  const said = dayWords.filter((day) => day.days === Math.max(0, ago)).map((day) => day.words)
  for (const language of new Set([locale, 'en', 'ar'])) {
    if (ago < 7) said.push(date.toLocaleDateString(language, { weekday: 'long' }))
    said.push(date.toLocaleDateString(language, { month: 'long', year: 'numeric', numberingSystem: 'latn' }))
  }
  return new Set(searchWords(said.join(' ')))
}

/** A whole date word, or enough of one that it can't be meant as part of another ("yest", not "mar"). */
const isWhen = (word: string, when: ReadonlySet<string>) => when.has(word) || (word.length > 3 && [...when].some((known) => known.startsWith(word)))

export function sessionMatches(row: SessionRow, query: string, now = new Date(), locale?: string): boolean {
  const words = searchWords(query)
  if (words.length === 0) return true
  const text = foldForSearch([row.title, row.entry.title, row.entry.preview].filter(Boolean).join('\n'))
  const when = whenWords(row.entry.endedAt, now, locale)
  return words.every((word) => text.includes(word) || isWhen(word, when))
}

/**
 * The current chat, then pinned ones, then the rest by when they were last used. Archived chats have
 * their own view. A search is one list, newest first, and finds archived chats from either view.
 */
export function sessionGroups(rows: readonly SessionRow[], options: { query: string; archivedOnly: boolean; now?: Date; locale?: string }): SessionGroup[] {
  const { query, archivedOnly, now = new Date(), locale } = options
  const found = rows.filter((row) => sessionMatches(row, query, now, locale)).sort((a, b) => b.entry.endedAt - a.entry.endedAt)
  if (query.trim()) {
    const shown = found.filter((row) => row.archived || !archivedOnly)
    return shown.length ? [{ id: 'found', title: 'Chats', rows: shown }] : []
  }
  const groups = new Map<string, SessionGroup>()
  const add = (id: string, title: string, row: SessionRow) => {
    const group = groups.get(id)
    if (group) group.rows.push(row)
    else groups.set(id, { id, title, rows: [row] })
  }
  if (!archivedOnly) {
    for (const row of found) if (row.entry.current) add('current', 'Current chat', row)
    for (const row of found) if (!row.entry.current && !row.archived && row.pinned) add('pinned', 'Pinned', row)
  }
  for (const row of found) {
    if (row.archived !== archivedOnly || (!archivedOnly && (row.entry.current || row.pinned))) continue
    const [id, title] = period(row.entry.endedAt, now, locale)
    add(id, title, row)
  }
  return [...groups.values()]
}

/** When a chat ended, as short as it can be said beside its name: the time today, "Yesterday", a weekday, then the date. */
export function shortWhen(time: number, now = new Date(), locale?: string): string | null {
  if (!Number.isFinite(time) || time <= 0) return null
  const date = new Date(time)
  const ago = daysAgo(date, now)
  if (ago <= 0) return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  if (ago === 1) return 'Yesterday'
  if (ago < 7) return date.toLocaleDateString(locale, { weekday: 'long' })
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

/** Calendar days from `date` to `now`, whatever the hour. */
function daysAgo(date: Date, now: Date): number {
  const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / 86_400_000
  return day(now) - day(date)
}

function period(time: number, now: Date, locale?: string): [id: string, title: string] {
  if (!Number.isFinite(time) || time <= 0) return ['undated', 'No date']
  const date = new Date(time)
  const days = daysAgo(date, now)
  if (days <= 0) return ['today', 'Today']
  if (days === 1) return ['yesterday', 'Yesterday']
  if (days < 7) return ['week', 'Previous 7 days']
  if (days < 30) return ['month', 'Previous 30 days']
  return [`${date.getFullYear()}-${date.getMonth()}`, date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })]
}
