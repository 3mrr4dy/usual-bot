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

export function sessionMatches(row: SessionRow, query: string): boolean {
  const words = searchWords(query)
  const text = foldForSearch([row.title, row.entry.title, row.entry.preview].filter(Boolean).join('\n'))
  return words.every((word) => text.includes(word))
}

/**
 * The current chat, then pinned ones, then the rest by when they were last used. Archived chats have
 * their own view, but a search finds them from either.
 */
export function sessionGroups(rows: readonly SessionRow[], options: { query: string; archivedOnly: boolean; now?: Date; locale?: string }): SessionGroup[] {
  const { query, archivedOnly, now = new Date(), locale } = options
  const found = rows.filter((row) => sessionMatches(row, query)).sort((a, b) => b.entry.endedAt - a.entry.endedAt)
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
  if (!archivedOnly && query.trim()) for (const row of found) if (row.archived) add('archived', 'Archived', row)
  return [...groups.values()]
}

function period(time: number, now: Date, locale?: string): [id: string, title: string] {
  if (!Number.isFinite(time) || time <= 0) return ['undated', 'No date']
  const date = new Date(time)
  const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / 86_400_000
  const days = day(now) - day(date)
  if (days <= 0) return ['today', 'Today']
  if (days === 1) return ['yesterday', 'Yesterday']
  if (days < 7) return ['week', 'Previous 7 days']
  if (days < 30) return ['month', 'Previous 30 days']
  return [`${date.getFullYear()}-${date.getMonth()}`, date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })]
}
