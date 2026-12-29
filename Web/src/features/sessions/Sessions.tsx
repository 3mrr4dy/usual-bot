/**
 * A Bot's chats in one place: the one in use, and the earlier ones, to search, read, name, pin and
 * archive. The search looks at names and dates at once and at what was said a moment later. Names,
 * pins and archiving are this browser's own (`sessionLabels`); nothing here writes to the gateway but
 * New Chat, which asks first (`askNewChat`). Where it is, is in the address (`sessionsAddress`).
 */
import { Archive, ChevronLeft, ChevronRight, LoaderCircle, Search, SquarePen, X } from 'lucide-react'
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { VisibleArea } from '@/components/ui/VisibleArea'
import { showContinueSession } from '@/features/sessions/ContinueSession'
import { proseOf } from '@/features/sessions/sessionContext'
import { sessionGroups, sessionRow, type SessionRow } from '@/features/sessions/sessionList'
import { RenameForm, SessionRowView } from '@/features/sessions/SessionRow'
import { useSessionsAddress, useSessionsLink, useSessionsShowing } from '@/features/sessions/sessionsAddress'
import { SearchOlder } from '@/features/search/SearchOlder'
import { useHistorySearch } from '@/features/sessions/useHistorySearch'
import { useSessions } from '@/features/sessions/useSessions'
import type { ShellUI } from '@/features/shell/ShellContext'
import { askNewChat, EarlierChatSheet } from '@/features/thread/NewChat'
import { searchWords } from '@/lib/arabicSearch'
import { textDirection } from '@/lib/bidi'
import type { ChatThread } from '@/model/chat/ChatThread'
import { freshChats, newChatUnavailable, offersNewChat } from '@/model/chat/freshChat'
import { sessionListLimit } from '@/model/chat/sessionCatalog'
import { type SessionLabel, sessionLabels } from '@/model/chat/sessionLabels'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import '@/components/ui/sheets.css'
import './sessions.css'

interface SessionsProps {
  shell: ShellUI
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
  opener: HTMLElement | null
  close: () => void
}

/** Opens the Bot's chats. */
export function showSessions(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  shell.showDialog((close) => <SessionsDialog shell={shell} gateway={gateway} contact={contact} thread={thread} opener={opener} close={close} />)
}

/** Opens them when the address says so: a link, a reload, or Forward. */
export function useSessionsOpening(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread | null) {
  useSessionsLink(() => {
    if (thread) showSessions(shell, gateway, contact, thread)
  }, thread)
}

function SessionsDialog({ shell, gateway, contact, thread, opener, close }: SessionsProps) {
  useSessionsShowing()
  useModel(gateway)
  useModel(thread)
  useModel(freshChats(gateway))
  const labels = useModel(sessionLabels(gateway))
  const { entries, listed, loading, online, problem, reload } = useSessions(gateway, contact, thread)
  const [gone] = useState(() => () => close())
  const address = useSessionsAddress(gone)
  const leave = useLeave(opener, address.leave)
  const [query, setQuery] = useState('')
  const [archivedOnly, setArchivedOnly] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [saysReason, setSaysReason] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  /** The words to find in the chat being read, when a search of messages led to it. */
  const find = useRef('')

  const rows = entries.map((entry) => sessionRow(entry, labels.get(contact.id, entry.id)))
  const archivedCount = rows.filter((row) => row.archived).length
  // The last one restored leaves nothing to look at there.
  const inArchive = archivedOnly && archivedCount > 0
  const searched = query.trim() !== ''
  const words = searchWords(query)
  const groups = sessionGroups(rows, { query, archivedOnly: inArchive })
  const finds = useHistorySearch(gateway, contact, rows.map(({ entry, title }) => ({ ...entry, title })), query)
  const named = new Set(groups.flatMap((group) => group.rows.map((row) => row.entry.id)))
  const said = searched ? rows.filter((row) => finds.hits.has(row.entry.id) && !named.has(row.entry.id) && !row.entry.current && (row.archived || !inArchive)).sort((a, b) => b.entry.endedAt - a.entry.endedAt) : []
  const count = named.size + said.length
  const offered = offersNewChat(contact, thread)
  const reason = offered ? newChatUnavailable(gateway, thread, contact.name) : null

  const { reading, toList } = address
  const readingRow = reading === null ? null : (rows.find((row) => row.entry.id === reading && !row.entry.current) ?? null)
  const missing = reading !== null && !readingRow && !loading
  useEffect(() => {
    if (missing) toList()
  }, [missing, toList])

  const setLabel = (row: SessionRow, change: SessionLabel, words: string) => {
    labels.set(contact.id, row.entry.id, change)
    announce(words)
    if (change.archived) {
      toast('Archived in this browser. The chat stays in Hermes.', {
        action: { label: 'Undo', onClick: () => labels.set(contact.id, row.entry.id, { archived: false }) }
      })
    }
    // The row moves to another group, or out of this view, and takes its menu button with it.
    setTimeout(() => {
      if (!focusMenu(list.current, row.entry.id)) search.current?.focus()
    }, 0)
  }
  const endRename = (id: string) => {
    setRenaming(null)
    setTimeout(() => focusMenu(list.current, id), 0)
  }
  const open = (row: SessionRow) => {
    if (row.entry.current) return address.leave()
    find.current = finds.hits.has(row.entry.id) ? query : ''
    address.read(row.entry.id)
  }
  const bring = (row: SessionRow) => (text: string) => {
    const excerpt = proseOf(text)
    if (excerpt) leave(() => showContinueSession(shell, gateway, contact, thread, row.entry, excerpt))
    else toast('Select some message text. Files and code blocks are left out.')
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const inSearch = event.target === search.current
    if (event.key === 'Enter' && inSearch && searched && !event.nativeEvent.isComposing) {
      event.preventDefault()
      list.current?.querySelector<HTMLElement>('[data-session-open]')?.click()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>('[data-session-open]') ?? [])]
    const at = buttons.indexOf(event.target as HTMLElement)
    if (at < 0 && !(inSearch && event.key === 'ArrowDown')) return
    event.preventDefault()
    const next = at + (event.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) search.current?.focus()
    else buttons[Math.min(next, buttons.length - 1)]?.focus()
  }
  const onEscape = (event: Event) => {
    if (renaming !== null) endRename(renaming)
    else if (query) setQuery('')
    else if (inArchive) setArchivedOnly(false)
    else return
    event.preventDefault()
  }
  const drawn = (row: SessionRow) => (
    <li key={row.entry.id || 'current'}>
      {renaming === row.entry.id ? (
        <RenameForm
          row={row}
          cancel={() => endRename(row.entry.id)}
          save={(name) => {
            labels.set(contact.id, row.entry.id, { name })
            announce(name ? `Renamed to ${name}` : 'Name removed')
            endRename(row.entry.id)
          }}
        />
      ) : (
        <SessionRowView
          row={row}
          words={words}
          hit={searched ? (finds.hits.get(row.entry.id) ?? null) : null}
          agentName={contact.name}
          tellsArchived={searched}
          open={() => open(row)}
          rename={() => setRenaming(row.entry.id)}
          setLabel={(change, words) => setLabel(row, change, words)}
          proceed={() => leave(() => showContinueSession(shell, gateway, contact, thread, row.entry))}
        />
      )}
    </li>
  )

  return (
    <>
      <Dialog open onOpenChange={(isOpen) => !isOpen && address.leave()}>
        <DialogContent
          className="ui-sheet-form sessions-list flex flex-col gap-0 overflow-hidden rounded-card bg-floating p-0 shadow-float"
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(event) => {
            // On a phone the keyboard would cover the list before you asked to search.
            event.preventDefault()
            if (shell.isPhone) (event.currentTarget as HTMLElement).focus()
            else search.current?.focus()
          }}
          onEscapeKeyDown={onEscape}
        >
          <VisibleArea />
          <header className="flex h-12 shrink-0 items-center gap-2 pr-12 pl-5">
            <DialogTitle className="min-w-0 flex-1 truncate text-[15px] leading-5 font-semibold text-ink">Sessions</DialogTitle>
            <DialogDescription className="sr-only">Your chats with {contact.name}</DialogDescription>
            {offered && (
              // Not `disabled`: pressed while it can't start one, it says why.
              <Button
                type="button"
                size="sm"
                className="rounded-full aria-disabled:opacity-50 pointer-coarse:h-11"
                aria-disabled={reason !== null}
                aria-describedby={reason ? 'sessions-new-chat-reason' : undefined}
                title={reason ?? undefined}
                onClick={() => (reason ? setSaysReason(true) : leave(() => askNewChat(shell, gateway, contact, thread)))}
              >
                <SquarePen aria-hidden="true" />
                New Chat
              </Button>
            )}
          </header>
          {reason && (
            <p id="sessions-new-chat-reason" role={saysReason ? 'status' : undefined} className={saysReason ? 'shrink-0 px-5 pb-3 text-[12.5px] text-secondary-ink' : 'sr-only'}>
              {reason}
            </p>
          )}
          <label className="mx-4 mb-2 flex h-10 shrink-0 items-center gap-2.5 rounded-full bg-selection pr-1.5 pl-3.5 focus-within:ring-2 focus-within:ring-ring/50 pointer-coarse:h-11">
            <Search className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
            <input
              ref={search}
              type="search"
              aria-label="Search sessions"
              placeholder={inArchive ? 'Search archived chats' : 'Search names, messages or days'}
              value={query}
              dir={query ? textDirection(query) : undefined}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              onChange={(event) => {
                setQuery(event.target.value)
                if (list.current) list.current.scrollTop = 0
              }}
              className="sessions-search min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-secondary-ink"
            />
            {finds.searching && <LoaderCircle className="ui-busy size-3.5 shrink-0 animate-spin text-secondary-ink" aria-hidden="true" />}
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('')
                  search.current?.focus()
                }}
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-accent hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:size-11"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </label>
          {problem ? (
            <div role="alert" className="flex shrink-0 items-center gap-3 px-5 py-1.5 text-[12.5px] text-secondary-ink">
              <p className="min-w-0 flex-1">Only chats kept in this browser may show. {problem}</p>
              <Button type="button" variant="outline" size="sm" className="pointer-coarse:h-11" onClick={reload} disabled={loading}>
                Try Again
              </Button>
            </div>
          ) : (
            !online && (
              <p role="status" className="shrink-0 px-5 py-1.5 text-[12.5px] text-secondary-ink">
                You’re offline. Only chats kept in this browser show until the gateway reconnects.
              </p>
            )
          )}
          <div ref={list} className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3" aria-busy={loading}>
            {inArchive && !searched && (
              <button
                type="button"
                onClick={() => {
                  setArchivedOnly(false)
                  search.current?.focus()
                }}
                className="flex min-h-9 cursor-pointer items-center gap-1 rounded-full py-1 pr-3 pl-1.5 text-[13px] text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:min-h-11"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                All sessions
              </button>
            )}
            {groups.map((group) => (
              <Group key={group.id} title={group.title}>
                {group.rows.map(drawn)}
              </Group>
            ))}
            {said.length > 0 && (
              <Group title="In messages" label="Messages in earlier chats">
                {said.map(drawn)}
              </Group>
            )}
            {searched ? (
              <SearchNote query={query.trim()} count={count} finds={finds} />
            ) : loading && listed === null ? (
              <p role="status" className="flex items-center justify-center gap-2 py-4 text-[12.5px] text-secondary-ink">
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                Loading sessions…
              </p>
            ) : (
              rows.length < 2 && !problem && <p className="px-8 py-10 text-center text-[13px] text-balance text-secondary-ink">When you start a new chat, this one stays here to read and search.</p>
            )}
            {!searched && !inArchive && archivedCount > 0 && (
              <button
                type="button"
                aria-label={`Show archived, ${archivedCount}`}
                onClick={() => setArchivedOnly(true)}
                className="mt-2 flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[12px] px-3 text-[13.5px] text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <Archive className="size-4" aria-hidden="true" />
                <span className="flex-1 text-start">Archived</span>
                <span className="text-[12px] tabular-nums">{archivedCount}</span>
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            )}
            {(listed?.length ?? 0) >= sessionListLimit && <p className="px-3 pt-3 text-[12px] text-secondary-ink">Only the {sessionListLimit} most recent sessions show here. Older ones aren’t deleted.</p>}
          </div>
        </DialogContent>
      </Dialog>
      {readingRow && (
        <EarlierChatSheet
          key={readingRow.entry.id}
          gateway={gateway}
          contact={contact}
          earlier={readingRow.entry}
          name={readingRow.title}
          close={toList}
          back
          find={find.current}
          onUseContext={bring(readingRow)}
          onContinue={() => leave(() => showContinueSession(shell, gateway, contact, thread, readingRow.entry))}
        />
      )}
    </>
  )
}

function Group({ title, label = title, children }: { title: string; label?: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="pb-1.5">
      <h3 className="px-3 pt-2 pb-1 text-[12px] font-medium text-secondary-ink">{title}</h3>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </section>
  )
}

/** Under the results: that there are none, what wasn't looked at, or why the messages couldn't be. */
function SearchNote({ query, count, finds }: { query: string; count: number; finds: ReturnType<typeof useHistorySearch> }) {
  const { searching, problem, limits, retry, older } = finds
  return (
    <div className="flex flex-col gap-1 px-3 py-2 text-[12.5px] text-secondary-ink">
      <p role="status" className={count > 0 ? 'sr-only' : 'py-8 text-center text-[13px] text-balance'}>
        {searching ? (count ? '' : 'Searching…') : count ? `${count === 1 ? '1 chat' : `${count} chats`} found` : <>No chats match “<bdi>{query}</bdi>”.</>}
      </p>
      {problem && (
        <div role="alert" className="flex items-center gap-3">
          <p className="min-w-0 flex-1">Couldn’t search messages: {problem}</p>
          <Button type="button" variant="outline" size="sm" className="pointer-coarse:h-11" onClick={retry}>
            Try Again
          </Button>
        </div>
      )}
      {limits.map((line) => (
        <p key={line} className="text-[12px]">
          {line}
        </p>
      ))}
      <SearchOlder older={older} noun="chat" />
    </div>
  )
}

/**
 * Closes the dialog, then opens what comes next, so two never overlap. Focus goes back to what opened
 * the dialog first: the next sheet returns it there in turn.
 */
function useLeave(opener: HTMLElement | null, close: () => void) {
  const next = useRef<(() => void) | null>(null)
  useEffect(() => {
    const following = next
    return () => {
      // After Radix's own clean-up, which leaves focus on the body.
      setTimeout(() => {
        const focused = document.activeElement
        if (opener?.isConnected && (!focused || focused === document.body)) opener.focus()
        following.current?.()
        following.current = null
      }, 0)
    }
  }, [opener])
  return useCallback(
    (then: () => void) => {
      next.current = then
      close()
    },
    [close]
  )
}

function focusMenu(list: HTMLElement | null, id: string): boolean {
  const button = [...(list?.querySelectorAll<HTMLElement>('[data-session-menu]') ?? [])].find((found) => found.dataset.sessionMenu === id)
  button?.focus()
  return button !== undefined
}
