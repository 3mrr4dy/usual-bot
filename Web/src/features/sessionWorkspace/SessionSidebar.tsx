import { Archive, ArchiveRestore, Check, ChevronRight, Ellipsis, Pencil, Pin, PinOff, Plus, Search, X } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/IconButton'
import { useScrollEdges } from '@/features/sidebar/scrollEdges'
import { cn } from '@/lib/utils'
import '@/features/sidebar/sidebar.css'

import { textDirection } from '@/lib/bidi'
import { foldForSearch as searchable } from '@/lib/arabicSearch'
import type { WorkspaceRow } from '@/model/chat/workspace'
export type { WorkspaceRow } from '@/model/chat/workspace'

interface SessionSidebarProps {
  /** What starts the top row: the Bots and Sessions switch. */
  lead: ReactNode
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

function sections(rows: WorkspaceRow[], query: string) {
  const now = new Date()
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
    const text = searchable([row.title, row.preview, row.profile].join(' '))
    return words.every(word => text.includes(word))
  })
  for (const row of matches.sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (row.archived) archived.push(row)
    else if (row.pinned) pinned.push(row)
    else groups.find(group => row.updatedAt >= group.since)?.rows.push(row)
  }
  return { groups: [{ label: 'Pinned', rows: pinned }, ...groups].filter(group => group.rows.length), archived }
}

const iconButton = 'grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:bg-ink/5 hover:text-ink focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11'

export function SessionSidebar(props: SessionSidebarProps) {
  const { lead, phone, rows, selected, loading, error, onNew, onRetry } = props
  const [search, setSearch] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const edges = useScrollEdges()
  const query = searchable(search).trim()
  const { groups, archived } = sections(rows, query)
  const blank = !rows.length && !loading && !error
  const clear = () => {
    setSearch('')
    field.current?.focus()
  }
  const item = (row: WorkspaceRow) => (
    <SessionItem key={row.id} row={row} active={row.id === selected} actions={props} />
  )

  return (
    <>
      <header className={cn('flex shrink-0 items-center gap-2 px-3', phone ? 'h-[60px]' : 'h-[58px]')}>
        {lead}
        {/* Nothing to search until there is a session. */}
        {!blank && <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-ink/5 ps-3 focus-within:ring-2 focus-within:ring-ring/50 motion-safe:transition-shadow pointer-coarse:h-11">
          <Search size={15} strokeWidth={1.75} className="shrink-0 text-secondary-ink" aria-hidden="true" />
          <input
            ref={field}
            dir="auto"
            aria-label="Search sessions"
            placeholder="Search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape' && search && !event.nativeEvent.isComposing) {
                event.stopPropagation()
                clear()
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent pe-2 text-base outline-none placeholder:text-secondary-ink sm:text-sm"
          />
          {search && <button type="button" aria-label="Clear search" className={iconButton} onClick={clear}><X size={15} /></button>}
        </div>}
        <IconButton label="New session" icon={Plus} look="plain" className="ms-auto bg-ink/5 text-ink hover:bg-ink/10 pointer-coarse:size-11!" onClick={() => { setSearch(''); onNew() }} />
      </header>
      <nav ref={edges} aria-label="Sessions" className="scroll-edges thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        {error && (
          <div role="alert" className="mx-2 my-3 text-sm text-secondary-ink">
            <p dir="auto" className="wrap-anywhere">{error}</p>
            <button type="button" disabled={loading} onClick={onRetry} className="py-2 font-medium text-ink underline underline-offset-4">
              {loading ? 'Retrying…' : 'Try again'}
            </button>
          </div>
        )}
        {!error && !groups.length && !archived.length && (!blank || phone) && (
          <div role="status" className="px-4 py-8 text-center text-sm text-secondary-ink">
            {loading ? 'Loading sessions…' : query ? (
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
            <h3 className="px-3 pt-3 pb-1.5 text-[12px] text-secondary-ink">{group.label}</h3>
            {group.rows.map(item)}
          </section>
        ))}
        {archived.length > 0 && (
          <details className="group/archive mt-4" open={!!query || archived.some(row => row.id === selected)}>
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-[13px] px-3 text-[12px] text-secondary-ink outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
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

function SessionItem({ row, active, actions }: { row: WorkspaceRow; active: boolean; actions: SessionSidebarProps }) {
  const [draft, setDraft] = useState<string | null>(null)
  const select = useRef<HTMLButtonElement>(null)
  const title = row.title.trim() || 'Untitled session'
  const rename = () => setDraft(row.title)
  const finish = () => {
    setDraft(null)
    requestAnimationFrame(() => select.current?.focus({ preventScroll: true }))
  }

  if (draft !== null) {
    return (
      <form
        className="flex items-center rounded-[13px] bg-field ps-3 pe-1 ring-1 ring-inset ring-ring"
        onSubmit={event => {
          event.preventDefault()
          const name = draft.trim()
          if (!name) return
          if (name !== row.title) actions.onRename(row.id, name)
          finish()
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            finish()
          }
        }}
      >
        <input
          autoFocus
          onFocus={event => event.target.select()}
          aria-label="Session name"
          dir="auto"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
        />
        <button type="submit" aria-label="Save name" disabled={!draft.trim()} className={cn(iconButton, 'disabled:opacity-40')}><Check size={16} /></button>
        <button type="button" aria-label="Cancel rename" onClick={finish} className={iconButton}><X size={16} /></button>
      </form>
    )
  }

  return (
    <div className={cn('group/session relative mb-0.5 rounded-[13px] motion-safe:transition-colors motion-safe:duration-100', active ? 'bg-selection' : 'hover:bg-ink/4')}>
      <button
        ref={select}
        type="button"
        aria-current={active ? 'true' : undefined}
        title={title}
        aria-label={`Open session: ${title}`}
        aria-description={row.running ? 'Reply in progress' : undefined}
        onClick={() => actions.onSelect(row.id)}
        onKeyDown={event => {
          if (event.key === 'F2') {
            event.preventDefault()
            rename()
          }
        }}
        className="flex min-h-11 w-full cursor-pointer flex-col justify-center gap-0.5 rounded-[13px] ps-3 pe-10 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:pe-16"
      >
        {/* Each line sits at the list's edge and shortens at its own end, whichever way it reads. The room after it is the dot's and the menu's, so nothing moves on hover. */}
        <span className="flex w-full"><span dir={textDirection(title)} className="max-w-full truncate text-[17px] leading-[25px] font-medium sm:text-[14px] sm:leading-[22px]">{title}</span></span>
        {row.preview && row.preview !== title && (
          <span className="flex w-full"><span dir={textDirection(row.preview)} className="max-w-full truncate text-[15px] leading-5 text-secondary-ink sm:text-[13px] sm:leading-[18px]">{row.preview}</span></span>
        )}
      </button>
      {row.running && <span aria-hidden="true" className="pointer-events-none absolute end-4 top-1/2 size-2 -translate-y-1/2 rounded-full bg-online motion-safe:transition-opacity pointer-fine:group-hover/session:opacity-0 pointer-fine:group-has-focus-visible/session:opacity-0 pointer-coarse:end-12" />}
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Actions for ${title}`}
          className={cn(iconButton, 'absolute end-1 top-1/2 -translate-y-1/2 pointer-fine:opacity-0 motion-safe:transition-opacity motion-safe:duration-100 group-hover/session:opacity-100 group-has-focus-visible/session:opacity-100 aria-expanded:opacity-100')}
        >
          <Ellipsis size={17} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={rename}><Pencil /> Rename</DropdownMenuItem>
          {!row.archived && (
            <DropdownMenuItem onSelect={() => actions.onPin(row.id, !row.pinned)}>
              {row.pinned ? <PinOff /> : <Pin />} {row.pinned ? 'Unpin' : 'Pin'}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => actions.onArchive(row.id, !row.archived)}>
            {row.archived ? <ArchiveRestore /> : <Archive />} {row.archived ? 'Restore' : 'Archive'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
