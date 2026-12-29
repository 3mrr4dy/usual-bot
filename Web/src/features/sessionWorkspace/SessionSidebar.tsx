import { Archive, ArchiveRestore, ChevronRight, Copy, Ellipsis, LoaderCircle, PanelTop, Pencil, Pin, PinOff, Plus, Search, X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { useScrollEdges } from '@/features/sidebar/scrollEdges'
import { cn } from '@/lib/utils'
import '@/features/sidebar/sidebar.css'
import type { DuplicateAction } from './DuplicateSession'
import { openHandlers } from './openSession'
import { iconButton, textButton } from './sessionLook'
import { SessionListSkeleton } from './SessionStates'
import { SessionMessageResults } from './SessionMessageResults'
import { SessionNameForm } from './SessionNameForm'
import { useSessionMessageSearch } from './useSessionMessageSearch'
import './session.css'

import { textDirection } from '@/lib/bidi'
import { foldForSearch as searchable, searchRanges, searchWords } from '@/lib/arabicSearch'
import type { WorkspaceRow } from '@/model/chat/workspace'
export type { WorkspaceRow } from '@/model/chat/workspace'
export { SessionNameForm }

export interface OlderSessions {
  loading: boolean
  /** The last try didn't work. */
  failed: boolean
  /** Can't run right now: the list is being read, a session is starting or the gateway is out of reach. */
  disabled: boolean
  load: () => void
}

interface SessionSidebarProps {
  /** What starts the top row: the Bots and Sessions switch. */
  lead: ReactNode
  /** Collapses the sidebar, on a wide page. */
  collapse?: ReactNode
  /** Which profile the next session uses, beside New session. */
  profilePicker?: ReactNode
  phone: boolean
  rows: WorkspaceRow[]
  selected: string | null
  loading: boolean
  error: string | null
  /** Why the gateway can't be reached, when it can't. */
  offline: string | null
  creating: boolean
  /** Sessions older than the ones listed, a page at a time. Absent when these are all of them. */
  older?: OlderSessions
  onNew: () => void
  onSelect: (id: string) => void
  /** Opens a session in a tab of its own, leaving the open one where it is. */
  onOpenTab?: (id: string) => void
  /** Opens a session at what a message search found in it. */
  onFind?: (id: string, query: string) => void
  onRetry: () => void
  onRename: (id: string, name: string) => void
  onPin: (id: string, pinned: boolean) => void
  onArchive: (id: string, archived: boolean) => void
  /** Absent, or `null` for a session, when there's nothing to duplicate. */
  duplicate?: (row: WorkspaceRow) => DuplicateAction | null
}

/** A profile's name, only when it isn't the one every session uses. */
export const otherProfile = (row: WorkspaceRow) => (row.profile === 'default' ? '' : row.profileLabel?.trim() || row.profile)

/** Open in new tab, rename, duplicate, pin and archive: the same from a row's ⋯, a right-click or touch and hold, and the open session's title. */
export function sessionMenu(row: WorkspaceRow, actions: { rename: () => void; pin: (pinned: boolean) => void; archive: (archived: boolean) => void; openTab?: () => void; duplicate?: DuplicateAction | null }): MenuEntry[] {
  const profile = otherProfile(row)
  const entries: MenuEntry[] = []
  if (actions.openTab && !row.unavailable) entries.push({ kind: 'item', label: 'Open in new tab', icon: PanelTop, onSelect: actions.openTab }, separator)
  entries.push({ kind: 'item', label: 'Rename', icon: Pencil, onSelect: actions.rename })
  const { duplicate } = actions
  if (duplicate) entries.push({ kind: 'item', label: 'Duplicate session…', icon: Copy, onSelect: duplicate.run, disabled: duplicate.blocked !== '', detail: duplicate.blocked || undefined })
  if (!row.archived) entries.push({ kind: 'item', label: row.pinned ? 'Unpin' : 'Pin', icon: row.pinned ? PinOff : Pin, onSelect: () => actions.pin(!row.pinned) })
  entries.push({ kind: 'item', label: row.archived ? 'Restore' : 'Archive', icon: row.archived ? ArchiveRestore : Archive, onSelect: () => actions.archive(!row.archived) })
  if (profile) entries.push(separator, { kind: 'note', label: `Profile: ${profile}` })
  return entries
}

/** How long ago, in the few letters a row has room for. Older than a week, its day. */
function age(at: number, now: number) {
  if (!at) return ''
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`
  const date = new Date(at)
  const thisYear = date.getFullYear() === new Date(now).getFullYear()
  return date.toLocaleDateString(undefined, thisYear ? { month: 'short', day: 'numeric' } : { month: 'short', year: 'numeric' })
}

function sections(rows: WorkspaceRow[], query: string, at: number, selected: string | null) {
  const now = new Date(at)
  const midnight = (daysAgo: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime()
  const pinned: WorkspaceRow[] = []
  const groups: { label: string; since: number; rows: WorkspaceRow[] }[] = [
    { label: 'Today', since: midnight(0), rows: [] },
    { label: 'Yesterday', since: midnight(1), rows: [] },
    { label: 'Previous 7 days', since: midnight(7), rows: [] },
    { label: 'Previous 30 days', since: midnight(30), rows: [] },
    { label: 'Older', since: -Infinity, rows: [] }
  ]
  const archived: WorkspaceRow[] = []
  const words = query.split(/\s+/)
  const matches = rows.filter(row => {
    if (!query) return true
    const text = searchable([row.title, row.preview, row.profile, row.profileLabel ?? ''].join(' '))
    return words.every(word => text.includes(word))
  })
  for (const row of matches.sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (row.archived) archived.push(row)
    else if (row.pinned) pinned.push(row)
    else groups.find(group => row.updatedAt >= group.since)?.rows.push(row)
  }
  // The open session stays in the list while you search, even when it isn't a match.
  const open = matches.some(row => row.id === selected) ? undefined : rows.find(row => row.id === selected)
  return { groups: [{ label: 'Pinned', rows: pinned }, ...groups].filter(group => group.rows.length), archived, open, count: matches.length }
}

interface Snippet {
  direction: ReturnType<typeof textDirection>
  before: string
  found: string
  after: string
}

/** The preview around the first searched word its name doesn't have, so a row found by what was said shows why. */
function foundWords(row: WorkspaceRow, query: string): Snippet | undefined {
  const name = searchable(row.title)
  const missing = searchWords(query).filter(word => !name.includes(word))
  if (!missing.length) return undefined
  const text = row.preview.replace(/\s+/g, ' ').trim()
  const first = searchRanges(missing, text)[0]
  if (!first) return undefined
  // A few words before it, from the start of one.
  const from = first.start > 24 ? text.indexOf(' ', first.start - 20) + 1 : 0
  const start = from > first.start || (from === 0 && first.start > 24) ? first.start : from
  return { direction: textDirection(text), before: (start ? '…' : '') + text.slice(start, first.start), found: text.slice(first.start, first.end), after: text.slice(first.end, first.end + 160) }
}

const sessionRows = (list: Element | null | undefined) =>
  [...(list?.querySelectorAll<HTMLButtonElement>('[data-session-row], [data-session-hit]') ?? [])].filter(row => !row.closest('details:not([open])'))

export function SessionSidebar(props: SessionSidebarProps) {
  const { lead, collapse, profilePicker, phone, rows, selected, loading, error, offline, creating, older, onNew, onRetry } = props
  const [search, setSearch] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const edges = useScrollEdges()
  const list = useRef<HTMLDivElement>(null)
  const query = searchable(search).trim()
  const messages = useSessionMessageSearch(rows, search)
  const find = (id: string) => (props.onFind ? props.onFind(id, messages.term) : props.onSelect(id))
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const { groups, archived, open, count } = sections(rows, query, now, selected)
  // The open session's own message row marks it: it isn't listed above as well.
  const openInMessages = !!open && messages.hits.some(hit => hit.row.id === open.id)
  const openAbove = openInMessages ? undefined : open
  // Matches in the archive show at once. Folding it is remembered apart for browsing and searching.
  const [browseArchive, setBrowseArchive] = useState<boolean | null>(null)
  const [searchArchive, setSearchArchive] = useState(true)
  const archiveOpen = query ? searchArchive : browseArchive ?? archived.some(row => row.id === selected)
  const blank = !rows.length && !loading && !error && !older
  // The button goes with the last page: the keyboard goes on from the last session.
  const askedOlder = useRef(false)
  const hasOlder = !!older
  useEffect(() => {
    if (hasOlder || !askedOlder.current) return
    askedOlder.current = false
    if (document.activeElement && document.activeElement !== document.body) return
    sessionRows(list.current).at(-1)?.focus({ preventScroll: true })
  }, [hasOlder])
  const clear = () => {
    setSearch('')
    field.current?.focus()
  }
  /** Pin and Archive move a row to another section. Focus goes along, or to the row beside it when it's folded away. */
  const moved = (id: string, move: () => void) => {
    const before = sessionRows(list.current)
    const at = before.findIndex(row => row.dataset.sessionRow === id)
    const beside = (before[at + 1] ?? before[at - 1])?.dataset.sessionRow
    move()
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      const after = sessionRows(list.current)
      const target = after.find(row => row.dataset.sessionRow === id) ?? after.find(row => beside !== undefined && row.dataset.sessionRow === beside)
      target?.focus({ preventScroll: true })
    })
  }
  const actions: SessionSidebarProps = {
    ...props,
    onPin: (id, pinned) => moved(id, () => props.onPin(id, pinned)),
    onArchive: (id, archived) => moved(id, () => props.onArchive(id, archived))
  }
  const item = (row: WorkspaceRow) => (
    <SessionItem key={row.id} row={row} active={row.id === selected} now={now} actions={actions} snippet={query ? foundWords(row, query) : undefined} />
  )

  /** The arrows walk the rows, and Up from the first returns to the search. */
  const walk = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const shown = sessionRows(event.currentTarget)
    const index = shown.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: shown.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    if (next < 0) field.current?.focus()
    else shown[Math.min(next, shown.length - 1)].focus()
  }

  return (
    <>
      <header className="@container shrink-0 px-3 pb-2">
        <div className={cn('flex items-center gap-1.5', phone ? 'h-[60px]' : 'h-[58px]')}>
          {lead}
          <div className="ms-auto flex min-w-0 items-center gap-1">
            {collapse}
            {profilePicker}
            <button
              type="button"
              aria-label="New session"
              title={phone ? undefined : 'New session'}
              aria-busy={creating || undefined}
              onClick={() => { setSearch(''); onNew() }}
              className="ui-press flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-ink/6 ps-2.5 pe-3 text-[13px] font-medium text-ink outline-none hover:bg-ink/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-[background-color,scale] motion-safe:duration-150 pointer-coarse:h-11 pointer-coarse:ps-3.5 pointer-coarse:pe-4 pointer-coarse:text-[15px]"
            >
              {creating ? <LoaderCircle size={15} aria-hidden="true" className="motion-safe:animate-spin" /> : <Plus size={15} aria-hidden="true" />}
              {/* A narrow list keeps the icon alone. */}
              <span className={phone ? undefined : '@max-[264px]:hidden pointer-coarse:@max-[304px]:hidden'}>New session</span>
            </button>
          </div>
        </div>
        {/* Nothing to search until there is a session. */}
        {rows.length > 0 && <div className="flex h-9 items-center gap-2 rounded-full bg-ink/5 ps-3 focus-within:ring-2 focus-within:ring-ring/50 motion-safe:transition-shadow motion-safe:duration-150 pointer-coarse:h-11">
          <Search size={15} strokeWidth={1.75} className="shrink-0 text-secondary-ink" aria-hidden="true" />
          <input
            ref={field}
            dir="auto"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            aria-label="Search sessions"
            placeholder="Search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape' && search) {
                event.preventDefault()
                event.stopPropagation()
                clear()
              } else if (event.key === 'ArrowDown') {
                const first = sessionRows(list.current)[0]
                if (!first) return
                event.preventDefault()
                first.focus()
              } else if (event.key === 'Enter' && query) {
                // The first match on show, never the open session kept above them.
                const id = groups[0]?.rows[0]?.id ?? (archiveOpen ? archived[0]?.id : undefined)
                event.preventDefault()
                if (id) props.onSelect(id)
                else if (messages.hits.length) find(messages.hits[0].row.id)
                else if (!messages.searching) messages.start()
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent pe-3 text-base outline-none placeholder:text-secondary-ink sm:text-sm"
          />
          {search && <button type="button" aria-label="Clear search" className={iconButton} onClick={clear}><X size={15} /></button>}
        </div>}
      </header>
      <span role="status" className="sr-only">{query && count ? `${count} matching ${count === 1 ? 'session' : 'sessions'}` : ''}</span>
      <nav ref={edges} aria-label="Sessions" aria-busy={(loading && !rows.length) || undefined} onKeyDown={walk} className="scroll-edges thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        {/* One child throughout: the fades at the ends measure it as the list grows. */}
        <div ref={list}>
        {error && (
          <div role="alert" className="session-fade mx-1 my-2 rounded-[13px] bg-ink/5 px-3 py-2.5 text-[13px] leading-[18px]">
            <p dir="auto" className="wrap-anywhere text-ink">{error}</p>
            <button type="button" disabled={loading} onClick={onRetry} className={textButton}>
              {loading ? 'Retrying…' : 'Try again'}
            </button>
          </div>
        )}
        {loading && !rows.length && <SessionListSkeleton />}
        {openAbove && (
          <section>
            <h3 className="px-3 pt-4 pb-1.5 text-[12px] text-secondary-ink">Open now</h3>
            {item(openAbove)}
          </section>
        )}
        {/* A message search says what it found, or didn't, for both. */}
        {query && !count && rows.length > 0 && !messages.on && (
          <div role="status" className="px-4 pt-6 pb-2 text-center text-sm text-secondary-ink">
            <p>{older ? 'No matches in the sessions loaded so far' : 'No matching sessions'}</p>
            <button type="button" onClick={clear} className={textButton}>Show all sessions</button>
          </div>
        )}
        {/* Out of reach with nothing kept to show: not the same as having no sessions. */}
        {blank && offline && (
          <div role="status" className="session-fade px-4 py-8 text-center text-sm text-secondary-ink">
            <p>{offline}</p>
            <button type="button" onClick={onRetry} className={textButton}>Try again</button>
          </div>
        )}
        {blank && !offline && (phone ? (
          <div role="status" className="session-fade px-4 pt-[18vh] pb-8 text-center text-secondary-ink">
            <p className="text-[22px] leading-7 font-semibold tracking-tight text-balance text-ink">Start a conversation</p>
            <p className="mt-1.5 text-[15px] leading-[22px]">Sessions are separate from your Bots.</p>
            <Button type="button" className="mt-6 h-11 px-5" onClick={onNew}>Start a session</Button>
          </div>
        ) : (
          // The start page beside it has the way to begin.
          <p role="status" className="session-fade px-3 pt-4 text-[13px] leading-[18px] text-secondary-ink">No sessions yet. The ones you start show here.</p>
        ))}
        {groups.map(group => (
          <section key={group.label}>
            <h3 className="px-3 pt-4 pb-1.5 text-[12px] text-secondary-ink">{group.label}</h3>
            {group.rows.map(item)}
          </section>
        ))}
        {archived.length > 0 && (
          <details className="group/archive mt-4" open={archiveOpen}>
            <summary
              onClick={event => {
                event.preventDefault()
                if (query) setSearchArchive(!archiveOpen)
                else setBrowseArchive(!archiveOpen)
              }}
              className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-[13px] px-3 text-[12px] text-secondary-ink outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
              Archived
              <ChevronRight size={13} className="group-open/archive:rotate-90 motion-safe:transition-transform rtl:not-group-open/archive:rotate-180" aria-hidden="true" />
              <span className="ms-auto tabular-nums">{archived.length}</span>
            </summary>
            {archived.map(item)}
          </details>
        )}
        {query && rows.length > 0 && <SessionMessageResults search={messages} below={count > 0 || !!openAbove} sessionsMatch={count > 0} selected={openInMessages ? selected : null} profileOf={otherProfile} onOpen={find} onOpenTab={props.onOpenTab} />}
        {older && (rows.length > 0 || !loading) && (
          <div className="mt-3 px-1 text-center text-[12px] leading-4 text-secondary-ink">
            {query ? <p className="px-3 pb-1.5 text-balance">Search covers the sessions loaded so far.</p> : !rows.length && !error && <p className="px-3 pt-4 pb-1.5 text-balance">No recent sessions to show. There are older ones.</p>}
            <p role="status" className={older.failed && !older.loading ? 'px-3 pb-1.5' : 'sr-only'}>{older.loading ? 'Loading older sessions' : older.failed ? 'Couldn’t load older sessions.' : ''}</p>
            {/* Not turned off for real while it loads, which would drop the focus. */}
            <button
              type="button"
              aria-disabled={older.disabled || older.loading || undefined}
              aria-busy={older.loading || undefined}
              onClick={() => {
                if (older.disabled || older.loading) return
                askedOlder.current = true
                older.load()
              }}
              className="flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] px-3 text-[13px] text-secondary-ink outline-none hover:bg-ink/4 hover:text-ink focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-default aria-disabled:opacity-60 aria-disabled:hover:bg-transparent aria-disabled:hover:text-secondary-ink motion-safe:transition-colors motion-safe:duration-100 pointer-coarse:min-h-11 pointer-coarse:text-[15px]"
            >
              {older.loading && <LoaderCircle size={14} aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />}
              {older.loading ? 'Loading older sessions…' : 'Load older sessions'}
            </button>
          </div>
        )}
        </div>
      </nav>
    </>
  )
}

/** Scrolls only the list: `scrollIntoView` would also move a phone's sliding pages. */
function reveal(row: HTMLElement | null) {
  const list = row?.closest('nav')
  if (!row || !list) return
  const at = row.getBoundingClientRect()
  const view = list.getBoundingClientRect()
  if (!at.height || !view.height) return
  // Clear of the fade at either end.
  const margin = 32
  if (at.top < view.top + margin) list.scrollTop -= view.top + margin - at.top
  else if (at.bottom > view.bottom - margin) list.scrollTop += at.bottom - view.bottom + margin
}

function SessionItem({ row, active, now, snippet, actions }: { row: WorkspaceRow; active: boolean; now: number; snippet?: Snippet; actions: SessionSidebarProps }) {
  const [editing, setEditing] = useState(false)
  const renaming = useRef(false)
  const select = useRef<HTMLButtonElement>(null)
  const title = row.title.trim() || 'Untitled session'
  const profile = otherProfile(row)
  const rename = () => {
    renaming.current = true
    setEditing(true)
  }
  useEffect(() => {
    if (active) reveal(select.current)
  }, [active])

  if (editing) {
    return (
      <SessionNameForm
        name={row.title}
        className="mb-px"
        onSave={name => actions.onRename(row.id, name)}
        onClose={refocus => {
          renaming.current = false
          setEditing(false)
          if (refocus) requestAnimationFrame(() => select.current?.focus({ preventScroll: true }))
        }}
      />
    )
  }

  const { onOpenTab } = actions
  const openTab = onOpenTab && !row.unavailable ? () => onOpenTab(row.id) : undefined
  const entries = sessionMenu(row, { rename, openTab, duplicate: actions.duplicate?.(row), pin: pinned => actions.onPin(row.id, pinned), archive: archived => actions.onArchive(row.id, archived) })
  // Rename has the focus already: a closing menu mustn't take it back.
  const keepFocus = (event: Event) => {
    if (renaming.current) event.preventDefault()
  }
  // The open session's own composer already shows its draft.
  const note = row.unavailable ? 'Unavailable' : row.draft && !active ? 'Draft' : age(row.updatedAt, now)
  const description = [
    row.unavailable && 'Unavailable', row.running && 'Reply in progress', row.draft && 'Unsent draft', profile && `Profile: ${profile}`,
    row.updatedAt > 0 && `Last active ${new Date(row.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
  ].filter(Boolean).join('. ')

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className={cn('group/session relative mb-px rounded-[10px] motion-safe:transition-colors motion-safe:duration-100', active ? 'bg-selection' : 'hover:bg-ink/4 has-[[aria-expanded=true]]:bg-ink/4 data-[state=open]:bg-ink/4')}>
          <button
            ref={select}
            type="button"
            data-session-row={row.id}
            aria-current={active ? 'true' : undefined}
            title={profile ? `${title} · ${profile}` : title}
            aria-label={`Open session: ${title}`}
            aria-description={description || undefined}
            {...openHandlers(() => actions.onSelect(row.id), openTab)}
            onKeyDown={event => {
              if (event.key === 'F2') {
                event.preventDefault()
                rename()
              }
            }}
            className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-[10px] py-1 ps-3 pe-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:pe-12"
          >
            {/* A session is a subject, not a person, so its name is enough. It sits at the list's edge and shortens at its own end, whichever way it reads. */}
            <span className="flex min-w-0 flex-1 flex-col items-start">
              <span dir={textDirection(title)} className={cn('max-w-full truncate text-[17px] leading-[25px] sm:text-[14px] sm:leading-[22px]', row.unavailable && 'text-secondary-ink')}>{title}</span>
              {snippet && <span dir={snippet.direction} className="max-w-full truncate pb-0.5 text-[12px] leading-4 text-secondary-ink">{snippet.before}<span className="font-medium text-ink">{snippet.found}</span>{snippet.after}</span>}
              {profile && <bdi className="max-w-full truncate pb-0.5 text-[12px] leading-4 text-secondary-ink">{profile}</bdi>}
            </span>
            {/* As wide as the menu button that takes its place, so nothing moves on hover. */}
            <span aria-hidden="true" className="flex min-w-6 shrink-0 items-center justify-end text-[12px] leading-5 text-secondary-ink tabular-nums motion-safe:transition-opacity motion-safe:duration-100 pointer-fine:group-hover/session:opacity-0 pointer-fine:group-has-focus-visible/session:opacity-0 pointer-fine:group-has-[[aria-expanded=true]]/session:opacity-0">
              {row.running && !row.unavailable ? <span className="session-working me-1 size-2 rounded-full bg-online" /> : note}
            </span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Actions for ${title}`}
              className={cn(iconButton, 'absolute end-1 top-1/2 -translate-y-1/2 pointer-fine:opacity-0 motion-safe:transition-opacity motion-safe:duration-100 group-hover/session:opacity-100 group-has-focus-visible/session:opacity-100 aria-expanded:opacity-100')}
            >
              <Ellipsis size={17} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={keepFocus}><DropdownMenuEntries entries={entries} /></DropdownMenuContent>
          </DropdownMenu>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent onCloseAutoFocus={keepFocus}><ContextMenuEntries entries={entries} /></ContextMenuContent>
    </ContextMenu>
  )
}
