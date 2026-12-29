import { Archive, ArchiveRestore, Check, ChevronRight, Ellipsis, Pencil, Pin, PinOff, Plus, Search, X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/IconButton'
import { useScrollEdges } from '@/features/sidebar/scrollEdges'
import { cn } from '@/lib/utils'
import '@/features/sidebar/sidebar.css'
import './session.css'

import { textDirection } from '@/lib/bidi'
import { foldForSearch as searchable } from '@/lib/arabicSearch'
import type { WorkspaceRow } from '@/model/chat/workspace'
export type { WorkspaceRow } from '@/model/chat/workspace'

interface SessionSidebarProps {
  /** What starts the top row: the Bots and Sessions switch. */
  lead: ReactNode
  /** Which profile the next session uses, beside New session. */
  profilePicker?: ReactNode
  phone: boolean
  rows: WorkspaceRow[]
  selected: string | null
  loading: boolean
  error: string | null
  onNew: () => void
  onSelect: (id: string) => void
  onRetry: () => void
  onRename: (id: string, name: string) => void
  onPin: (id: string, pinned: boolean) => void
  onArchive: (id: string, archived: boolean) => void
}

/** A profile's name, only when it isn't the one every session uses. */
export const otherProfile = (row: WorkspaceRow) => (row.profile === 'default' ? '' : row.profileLabel?.trim() || row.profile)

/** Rename, pin and archive: the same from a row's ⋯, a right-click or touch and hold, and the open session's title. */
export function sessionMenu(row: WorkspaceRow, actions: { rename: () => void; pin: (pinned: boolean) => void; archive: (archived: boolean) => void }): MenuEntry[] {
  const profile = otherProfile(row)
  const entries: MenuEntry[] = [{ kind: 'item', label: 'Rename', icon: Pencil, onSelect: actions.rename }]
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

const iconButton = 'grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:bg-ink/5 hover:text-ink focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11'

const sessionRows = (list: Element | null | undefined) =>
  [...(list?.querySelectorAll<HTMLButtonElement>('[data-session-row]') ?? [])].filter(row => !row.closest('details:not([open])'))

export function SessionSidebar(props: SessionSidebarProps) {
  const { lead, profilePicker, phone, rows, selected, loading, error, onNew, onRetry } = props
  const [search, setSearch] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const edges = useScrollEdges()
  const query = searchable(search).trim()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const { groups, archived, open, count } = sections(rows, query, now, selected)
  // Matches in the archive show at once. Folding it is remembered apart for browsing and searching.
  const [browseArchive, setBrowseArchive] = useState<boolean | null>(null)
  const [searchArchive, setSearchArchive] = useState(true)
  const archiveOpen = query ? searchArchive : browseArchive ?? archived.some(row => row.id === selected)
  const blank = !rows.length && !loading && !error
  const clear = () => {
    setSearch('')
    field.current?.focus()
  }
  const item = (row: WorkspaceRow) => (
    <SessionItem key={row.id} row={row} active={row.id === selected} now={now} actions={props} />
  )

  /** The arrows walk the rows, and Up from the first returns to the search. */
  const walk = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const list = sessionRows(event.currentTarget)
    const index = list.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: list.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    if (next < 0) field.current?.focus()
    else list[Math.min(next, list.length - 1)].focus()
  }

  return (
    <>
      <header className={cn('group/head flex shrink-0 items-center gap-2 px-3', phone ? 'h-[60px]' : 'h-[58px]')}>
        {lead}
        {/* Nothing to search until there is a session. */}
        {!blank && <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-ink/5 ps-3 focus-within:ring-2 focus-within:ring-ring/50 motion-safe:transition-shadow pointer-coarse:h-11">
          <Search size={15} strokeWidth={1.75} className="shrink-0 text-secondary-ink" aria-hidden="true" />
          <input
            ref={field}
            dir="auto"
            data-session-search=""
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
                const first = sessionRows(event.currentTarget.closest('header')?.parentElement?.querySelector('nav[aria-label="Sessions"]'))[0]
                if (!first) return
                event.preventDefault()
                first.focus()
              } else if (event.key === 'Enter' && query) {
                // The first match on show, never the open session kept above them.
                const id = groups[0]?.rows[0]?.id ?? (archiveOpen ? archived[0]?.id : undefined)
                if (!id) return
                event.preventDefault()
                props.onSelect(id)
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent pe-3 text-base outline-none placeholder:text-secondary-ink sm:text-sm"
          />
          {search && <button type="button" aria-label="Clear search" className={iconButton} onClick={clear}><X size={15} /></button>}
        </div>}
        <div className="ms-auto flex shrink-0 items-center gap-1">
          {/* It gives its room to the search while you type there. */}
          {profilePicker && <div className={cn('flex shrink-0 items-center group-has-[[data-session-search]:focus]/head:hidden', search && 'hidden')}>{profilePicker}</div>}
          <IconButton label="New session" icon={Plus} look="plain" className="bg-ink/5 text-ink hover:bg-ink/10 pointer-coarse:size-11!" onClick={() => { setSearch(''); onNew() }} />
        </div>
      </header>
      <span role="status" className="sr-only">{query && count ? `${count} matching ${count === 1 ? 'session' : 'sessions'}` : ''}</span>
      <nav ref={edges} aria-label="Sessions" onKeyDown={walk} className="scroll-edges thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        {error && (
          <div role="alert" className="mx-2 my-3 text-sm text-secondary-ink">
            <p dir="auto" className="wrap-anywhere">{error}</p>
            <button type="button" disabled={loading} onClick={onRetry} className="py-2 font-medium text-ink underline underline-offset-4">
              {loading ? 'Retrying…' : 'Try again'}
            </button>
          </div>
        )}
        {open && (
          <section>
            <h3 className="px-3 pt-4 pb-1.5 text-[12px] text-secondary-ink">Open now</h3>
            {item(open)}
          </section>
        )}
        {(!error || (query && rows.length > 0)) && !groups.length && !archived.length && (!blank || phone) && (
          <div role="status" className="px-4 py-8 text-center text-sm text-secondary-ink">
            {loading && !rows.length ? 'Loading sessions…' : query ? (
              <>
                <p>No matching sessions</p>
                <button type="button" onClick={clear} className="py-2 font-medium text-ink underline underline-offset-4">Show all sessions</button>
              </>
            ) : (
              <>
                {/* Beside the list on a wider screen, the pane's start page says this instead. */}
                <p className="mt-[18vh] text-[22px] leading-7 font-semibold tracking-tight text-ink">Start a conversation</p>
                <p className="mt-1.5 text-[15px] leading-[22px]">Sessions are separate from your Bots.</p>
                <Button type="button" className="mt-6 h-11 px-5" onClick={onNew}>Start a session</Button>
              </>
            )}
          </div>
        )}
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
      </nav>
    </>
  )
}

/** A name being edited in its row. Leaving the field keeps a changed name; Escape and Cancel drop it. */
export function SessionNameForm({ name, className, buttonClass, onSave, onClose }: {
  name: string
  className?: string
  buttonClass?: string
  onSave: (name: string) => void
  /** `refocus`: it was closed from the keyboard or its buttons, so focus goes back to what opened it. */
  onClose: (refocus: boolean) => void
}) {
  const [draft, setDraft] = useState(name)
  const field = useRef<HTMLInputElement>(null)
  // A menu that opened this may still pull focus back as it closes: that is not leaving the field.
  const ready = useRef(false)
  const done = useRef(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== field.current) field.current?.focus()
      ready.current = true
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const close = (save: boolean, refocus: boolean) => {
    if (done.current) return
    done.current = true
    const next = draft.trim()
    if (save && next && next !== name.trim()) onSave(next)
    onClose(refocus)
  }
  // Safari doesn't focus a button it clicks, so without this the field would save before Cancel is heard.
  const holdFocus = (event: { preventDefault: () => void }) => event.preventDefault()
  return (
    <form
      className={cn('flex items-center rounded-[10px] bg-field ps-3 pe-0.5 ring-1 ring-ring ring-inset', className)}
      onSubmit={event => {
        event.preventDefault()
        if (draft.trim()) close(true, true)
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        close(false, true)
      }}
      onBlur={event => {
        // Switching to another window isn't leaving the field either.
        if (!ready.current || !document.hasFocus() || event.currentTarget.contains(event.relatedTarget)) return
        close(true, false)
      }}
    >
      <input
        ref={field}
        autoFocus
        onFocus={event => event.target.select()}
        aria-label="Session name"
        autoComplete="off"
        enterKeyHint="done"
        dir={textDirection(draft)}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        className="h-9 min-w-0 flex-1 bg-transparent text-base outline-none pointer-coarse:h-11 sm:text-sm"
      />
      <button type="submit" aria-label="Save name" disabled={!draft.trim()} onMouseDown={holdFocus} className={cn(iconButton, 'disabled:cursor-default disabled:opacity-40', buttonClass)}><Check size={16} /></button>
      <button type="button" aria-label="Cancel rename" onMouseDown={holdFocus} onClick={() => close(false, true)} className={cn(iconButton, buttonClass)}><X size={16} /></button>
    </form>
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

function SessionItem({ row, active, now, actions }: { row: WorkspaceRow; active: boolean; now: number; actions: SessionSidebarProps }) {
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

  const entries = sessionMenu(row, { rename, pin: pinned => actions.onPin(row.id, pinned), archive: archived => actions.onArchive(row.id, archived) })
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
            data-session-row=""
            aria-current={active ? 'true' : undefined}
            title={profile ? `${title} · ${profile}` : title}
            aria-label={`Open session: ${title}`}
            aria-description={description || undefined}
            onClick={() => actions.onSelect(row.id)}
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
              {profile && <bdi className="max-w-full truncate pb-0.5 text-[12px] leading-4 text-secondary-ink">{profile}</bdi>}
            </span>
            {/* As wide as the menu button that takes its place, so nothing moves on hover. */}
            <span aria-hidden="true" className="flex min-w-6 shrink-0 items-center justify-end text-[12px] leading-5 text-secondary-ink tabular-nums motion-safe:transition-opacity motion-safe:duration-100 pointer-fine:group-hover/session:opacity-0 pointer-fine:group-has-focus-visible/session:opacity-0 pointer-fine:group-has-[[aria-expanded=true]]/session:opacity-0">
              {row.running && !row.unavailable ? <span className="me-1 size-2 rounded-full bg-online" /> : note}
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
