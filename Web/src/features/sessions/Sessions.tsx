/**
 * A Bot's chats in one place: the one in use, and the earlier ones, to search, read, name, pin and
 * archive. Names, pins and archiving are this browser's own (`sessionLabels`); nothing here writes
 * to the gateway but New Chat, which asks first (`askNewChat`).
 */
import { Archive, ArchiveRestore, Ellipsis, LoaderCircle, Pencil, Pin, PinOff, Search, SquarePen } from 'lucide-react'
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { showContinueSession } from '@/features/sessions/ContinueSession'
import { proseOf } from '@/features/sessions/sessionContext'
import { toast } from 'sonner'
import { HistorySearch } from '@/features/sessions/HistorySearch'
import { sessionGroups, sessionRow, type SessionRow } from '@/features/sessions/sessionList'
import type { ShellUI } from '@/features/shell/ShellContext'
import { dateText } from '@/features/thread/dateLabels'
import { askNewChat, showEarlierChat } from '@/features/thread/NewChat'
import { describeError } from '@/gateway/errors'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { freshChats, newChatUnavailable, offersNewChat } from '@/model/chat/freshChat'
import { readSessionList, type SessionEntry, sessionListLimit } from '@/model/chat/sessionCatalog'
import { type SessionLabel, sessionLabels } from '@/model/chat/sessionLabels'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** Opens the Bot's chats. */
export function showSessions(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const show = (start: Start) =>
    shell.showDialog((close) => <SessionsDialog shell={shell} gateway={gateway} contact={contact} thread={thread} opener={opener} start={start} reopen={show} close={close} />)
  show({ query: '', archivedOnly: false, listed: null, focusId: null })
}

/** Where the dialog starts: as it was left, when it comes back after reading a chat. */
interface Start {
  query: string
  archivedOnly: boolean
  listed: SessionEntry[] | null
  focusId: string | null
}

interface SessionsProps {
  shell: ShellUI
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
  opener: HTMLElement | null
  start: Start
  reopen: (start: Start) => void
  close: () => void
}

function SessionsDialog({ shell, gateway, contact, thread, opener, start, reopen, close }: SessionsProps) {
  useModel(gateway)
  useModel(thread)
  useModel(freshChats(gateway))
  const labels = useModel(sessionLabels(gateway))
  const { entries, listed, loading, online, problem, reload } = useSessions(gateway, contact, thread, start.listed)
  const leave = useLeave(opener, close)
  const [query, setQuery] = useState(start.query)
  const [archivedOnly, setArchivedOnly] = useState(start.archivedOnly)
  const [renaming, setRenaming] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  const rows = entries.map((entry) => sessionRow(entry, labels.get(contact.id, entry.id)))
  const groups = sessionGroups(rows, { query, archivedOnly })
  const archivedCount = rows.filter((row) => row.archived).length
  const isPartial = (listed?.length ?? 0) >= sessionListLimit
  const offered = offersNewChat(contact, thread)
  const reason = offered ? newChatUnavailable(gateway, thread, contact.name) : null

  const setLabel = (row: SessionRow, change: SessionLabel, said: string) => {
    labels.set(contact.id, row.entry.id, change)
    announce(said)
    if (change.archived) {
      toast('Hidden in this browser. The chat stays in Hermes.', {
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
  /** Reads a chat in this one's place, and comes back to it after. */
  const read = (entry: SessionEntry, find = '') => {
    const back: Start = { query, archivedOnly, listed, focusId: entry.id }
    let excerpt: string | undefined
    const returning: ShellUI = {
      ...shell,
      showDialog: (render) =>
        shell.showDialog((closeReader) =>
          render(() => {
            closeReader()
            if (excerpt) showContinueSession(shell, gateway, contact, thread, entry, excerpt)
            else reopen(back)
          })
        )
    }
    leave(() => showEarlierChat(returning, gateway, contact, entry, {
      find,
      onUseContext: (text) => {
        const clean = proseOf(text)
        if (clean) excerpt = clean
        else toast('Select some message text. Files and code blocks are left out.')
      }
    }))
  }
  const moveFocus = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>('[data-session-open]') ?? [])]
    const at = buttons.indexOf(event.target as HTMLElement)
    const inSearch = event.target === search.current
    if (at < 0 && !(inSearch && event.key === 'ArrowDown')) return
    event.preventDefault()
    const next = at + (event.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) search.current?.focus()
    else buttons[Math.min(next, buttons.length - 1)]?.focus()
  }

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && close()}>
      <DialogContent
        className="flex max-h-[min(640px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden rounded-card bg-floating p-0 shadow-float sm:max-w-[560px]"
        onKeyDown={moveFocus}
        onOpenAutoFocus={(event) => {
          if (start.focusId !== null && focusRow(list.current, start.focusId)) {
            event.preventDefault()
            return
          }
          // On a phone the keyboard would cover the list before you asked to search.
          if (shell.isPhone) {
            event.preventDefault()
            ;(event.currentTarget as HTMLElement).focus()
          }
        }}
        onEscapeKeyDown={(event) => {
          if (renaming === null) return
          event.preventDefault()
          endRename(renaming)
        }}
      >
        <header className="flex items-center gap-2 px-5 pt-4 pr-12 pb-3">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-[15px] font-semibold text-ink">Sessions</DialogTitle>
            <DialogDescription className="mt-1 truncate text-[12.5px] text-secondary-ink">
              Your chats with <bdi>{contact.name}</bdi>
            </DialogDescription>
          </div>
          {offered && (
            <Button
              type="button"
              size="sm"
              className="max-sm:h-11"
              disabled={reason !== null}
              aria-describedby={reason ? 'sessions-new-chat-reason' : undefined}
              onClick={() => leave(() => askNewChat(shell, gateway, contact, thread))}
            >
              <SquarePen aria-hidden="true" />
              New Chat…
            </Button>
          )}
        </header>
        {reason && (
          <p id="sessions-new-chat-reason" className="px-5 pb-3 text-[12.5px] text-secondary-ink">
            {reason}
          </p>
        )}
        <div className="flex items-center gap-2 border-b border-border px-5 pb-3">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-secondary-ink" aria-hidden="true" />
            <Input
              ref={search}
              type="search"
              aria-label="Search sessions"
              placeholder="Search sessions"
              value={query}
              dir={query ? textDirection(query) : undefined}
              onChange={(event) => setQuery(event.target.value)}
              className="px-9 max-sm:h-11"
            />
          </div>
          <Toggle variant="outline" className="max-sm:h-11" pressed={archivedOnly} onPressedChange={setArchivedOnly} aria-label={`Show archived, ${archivedCount}`}>
            <Archive aria-hidden="true" />
            Archived{archivedCount > 0 && <span className="text-secondary-ink">{archivedCount}</span>}
          </Toggle>
        </div>
        {problem && (
          <div role="alert" className="flex items-center gap-3 border-b border-border px-5 py-2.5 text-[12.5px] text-secondary-ink">
            <p className="min-w-0 flex-1">Only chats kept in this browser may show here. {problem}</p>
            <Button type="button" variant="outline" size="sm" onClick={reload} disabled={loading}>
              Try Again
            </Button>
          </div>
        )}
        {!online && !problem && (
          <p role="status" className="border-b border-border px-5 py-2.5 text-[12.5px] text-secondary-ink">
            You’re offline. Only chats kept in this browser show until the gateway reconnects.
          </p>
        )}
        <div ref={list} className="thin-scroll min-h-0 overflow-y-auto px-2.5 py-2" aria-busy={loading}>
          {groups.map((group) => (
            <section key={group.id} aria-label={group.title} className="pb-2">
              <h3 className="px-2.5 pt-2 pb-1 text-[12px] font-medium text-secondary-ink">{group.title}</h3>
              <ul className="flex flex-col gap-0.5">
                {group.rows.map((row) => (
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
                        open={() => (row.entry.current ? close() : read(row.entry))}
                        rename={() => setRenaming(row.entry.id)}
                        setLabel={(change, said) => setLabel(row, change, said)}
                        proceed={() => leave(() => showContinueSession(shell, gateway, contact, thread, row.entry))}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {loading && (
            <p role="status" className="flex items-center justify-center gap-2 py-4 text-[12.5px] text-secondary-ink">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              Loading sessions…
            </p>
          )}
          {!loading && groups.length === 0 && (
            <p role="status" className="px-5 py-4 text-center text-[13px] text-secondary-ink">
              {query.trim()
                ? 'No session’s name or preview matches.'
                : archivedOnly
                  ? 'No archived sessions. Archive one from its menu to move it here.'
                  : 'No sessions yet. Send a message to start one.'}
            </p>
          )}
          {query.trim() !== '' && (
            <HistorySearch gateway={gateway} contact={contact} entries={rows.map(({ entry, title }) => ({ ...entry, title }))} query={query} onOpen={(entry) => read(entry, query)} />
          )}
          {isPartial && (
            <div className="flex flex-col gap-1 px-2.5 py-3 text-[12px] text-secondary-ink">
              <p>Only the {sessionListLimit} most recent sessions show here. Older ones aren’t deleted.</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SessionRowView({
  row,
  open,
  rename,
  setLabel,
  proceed
}: {
  row: SessionRow
  open: () => void
  rename: () => void
  setLabel: (change: SessionLabel, said: string) => void
  /** Continue…, on an earlier chat. */
  proceed: () => void
}) {
  const { entry, title, preview, pinned, archived } = row
  const when = entry.endedAt > 0 ? dateText(new Date(entry.endedAt)) : null
  const items: MenuEntry[] = [{ kind: 'item', label: 'Rename…', icon: Pencil, onSelect: rename }]
  if (!entry.current) {
    if (!archived) {
      items.push(
        pinned
          ? { kind: 'item', label: 'Unpin', icon: PinOff, onSelect: () => setLabel({ pinned: false }, 'Unpinned') }
          : { kind: 'item', label: 'Pin', icon: Pin, onSelect: () => setLabel({ pinned: true }, 'Pinned') }
      )
    }
    items.push(
      archived
        ? { kind: 'item', label: 'Restore', icon: ArchiveRestore, onSelect: () => setLabel({ archived: false }, 'Restored') }
        : { kind: 'item', label: 'Archive', icon: Archive, onSelect: () => setLabel({ archived: true }, 'Archived') }
    )
  }
  items.push({ kind: 'note', label: 'Saved in this browser only' })
  return (
    <div className={cn('flex items-center gap-1 rounded-md pr-1.5', entry.current ? 'bg-selection' : 'hover:bg-selection')}>
      <button
        type="button"
        data-session-open={entry.id}
        aria-current={entry.current || undefined}
        aria-description={entry.current ? 'Goes back to this chat' : 'Opens it read-only'}
        onClick={open}
        className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col justify-center gap-0.5 rounded-md px-2.5 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span className="flex w-full items-center gap-2">
          {pinned && !entry.current && <Pin className="size-3 shrink-0 text-secondary-ink" aria-label="Pinned" />}
          <span dir={textDirection(title)} className="min-w-0 flex-1 truncate text-start text-[14px] text-ink">
            {title}
          </span>
          {entry.current && (
            <span className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-ink">
              <span className="size-1.5 rounded-full bg-online" aria-hidden="true" />
              Current
            </span>
          )}
        </span>
        {(preview || (when && !entry.current)) && (
          <span className="flex w-full gap-1.5 text-[12.5px] text-secondary-ink">
            {when && !entry.current && <span className="shrink-0">{when}</span>}
            {preview && when && !entry.current && <span aria-hidden="true">·</span>}
            {preview && (
              <span dir={textDirection(preview)} className="min-w-0 flex-1 truncate text-start">
                {preview}
              </span>
            )}
          </span>
        )}
      </button>
      {!entry.current && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          title="Adds words from this chat to your current one, for you to edit first"
          aria-label={`Continue… ${title}`}
          aria-description="Prepares words from this chat for you to edit and add to the current chat’s message box. Nothing is sent."
          onClick={proceed}
        >
          Continue…
        </Button>
      )}
      {/* A chat the gateway hasn't stored yet has no ID to keep a name under. */}
      {entry.id && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" className="text-secondary-ink max-sm:size-11" aria-label={`More for ${title}`} data-session-menu={entry.id}>
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-floating shadow-float">
            <DropdownMenuEntries entries={items} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

function RenameForm({ row, save, cancel }: { row: SessionRow; save: (name: string) => void; cancel: () => void }) {
  const [name, setName] = useState(row.title)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // After the menu that opened this has let go of focus.
    const timer = setTimeout(() => {
      field.current?.focus()
      field.current?.select()
    }, 0)
    return () => clearTimeout(timer)
  }, [])
  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-md bg-selection p-2"
      onSubmit={(event) => {
        event.preventDefault()
        const next = name.trim()
        // An unchanged name isn't kept: it may be the chat's last message, which moves on.
        if (next === row.title) cancel()
        else save(next)
      }}
    >
      <Input
        ref={field}
        aria-label="Session name"
        placeholder="Leave empty for its own name"
        maxLength={120}
        value={name}
        dir={textDirection(name)}
        onChange={(event) => setName(event.target.value)}
        className="min-w-[180px] flex-1 max-sm:h-11"
      />
      <Button type="button" variant="outline" size="sm" className="max-sm:h-11" onClick={cancel}>
        Cancel
      </Button>
      <Button type="submit" size="sm" className="max-sm:h-11">
        Save
      </Button>
    </form>
  )
}

function focusRow(list: HTMLElement | null, id: string): boolean {
  const button = [...(list?.querySelectorAll<HTMLElement>('[data-session-open]') ?? [])].find((found) => found.dataset.sessionOpen === id)
  button?.focus()
  return button !== undefined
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
  return (then: () => void) => {
    next.current = then
    close()
  }
}

function focusMenu(list: HTMLElement | null, id: string): boolean {
  const button = [...(list?.querySelectorAll<HTMLElement>('[data-session-menu]') ?? [])].find((found) => found.dataset.sessionMenu === id)
  button?.focus()
  return button !== undefined
}

/**
 * The gateway's list, with what this browser holds beside it: the chat in use and the earlier chats
 * it kept show until the gateway answers, and stay when it can't. Once it answers its list stands: it
 * holds the kept chats too. Read again when the link
 * returns or the chat starts over.
 */
function useSessions(gateway: GatewayModel, contact: Contact, thread: ChatThread, start: SessionEntry[] | null) {
  const [listed, setListed] = useState(start)
  const [loading, setLoading] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const kept = useModel(chatKeeps(gateway)).earlier(contact.id)
  // An empty history returns a fresh array. It mustn't schedule another request every render.
  const keptVersion = kept.length ? kept : null
  const online = gateway.isDemo || gateway.onlineLink !== null
  const stored = thread.storedSessionId
  const asked = useRef(0)
  const reload = useCallback(() => {
    const ask = ++asked.current
    setLoading(true)
    readSessionList(gateway, contact).then(
      ({ sessions, problem }) => {
        if (ask !== asked.current) return
        setListed(sessions)
        setProblem(problem === 'unsupported' ? 'Update your Usual Bot server to sync session history.' : problem ? 'Couldn’t sync session history.' : null)
        setLoading(false)
      },
      (error: unknown) => {
        if (ask !== asked.current) return
        setProblem(describeError(error))
        setLoading(false)
      }
    )
  }, [gateway, contact])
  useEffect(() => {
    reload()
    const asks = asked
    return () => void asks.current++
  }, [reload, online, stored, keptVersion])

  const line = thread.sidebar.line
  const lineText = line?.text ?? null
  const lineDate = line?.date ?? null
  const entries = useMemo(() => {
    const all = [...(listed ?? [])]
    if (!all.some((entry) => entry.current)) {
      const id = stored ?? ''
      const at = all.findIndex((entry) => entry.id === id)
      if (at >= 0) all[at] = { ...all[at], current: true }
      else all.unshift({ id, endedAt: lineDate ?? 0, startedAt: null, preview: lineText, current: true, source: 'local' })
    }
    if (listed === null) for (const chat of kept) all.push({ ...chat, current: false, source: 'local' })
    return all
  }, [listed, kept, stored, lineText, lineDate])
  return { entries, listed, loading, online, problem, reload }
}
