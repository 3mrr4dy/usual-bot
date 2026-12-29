import { ArrowUp, ChevronDown, ChevronLeft, ListTree, LoaderCircle, Search, Share, ShieldCheck, SlidersHorizontal, SquarePen, SquarePlus, Wrench, X } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useShell } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { type ChatFinder, useLoadedFinder } from '@/features/thread/chatFinder'
import { showChatOutline } from '@/features/thread/ChatOutline'
import { askExportChat } from '@/features/thread/ExportChatSheet'
import { showApprovalSettings } from '@/features/thread/ApprovalSettings'
import { NotAskingButton } from '@/features/thread/NotAsking'
import { showSessionTools } from '@/features/thread/SessionTools'
import { sessionContact } from '@/model/chat/workspace'
import { botName } from '@/model/chat/approvalModes'
import { offersExport } from '@/model/chat/chatExport'
import { useActiveGateway, useThread } from '@/model/react'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { DuplicateAction } from './DuplicateSession'
import { openHandlers } from './openSession'
import { SessionModel, SessionModelSheet } from './SessionModel'
import { otherProfile, sessionMenu, SessionNameForm, type WorkspaceRow } from './SessionSidebar'
import './session.css'

function SessionNotAsking({ contactId, phone }: { contactId: string; phone: boolean }) {
  const gateway = useActiveGateway()
  const contact = gateway?.contact(contactId)
  return gateway && contact ? <NotAskingButton gateway={gateway} contact={contact} name={botName(gateway, contact)} phone={phone} /> : null
}

interface SessionPaneProps {
  row: WorkspaceRow | null
  /** The latest few, to pick up from the start page. */
  recent: WorkspaceRow[]
  phone: boolean
  onSelect: (id: string) => void
  /** Opens a recent session beside the open ones. */
  onOpenTab: (id: string) => void
  /** Keeps this session's tab and goes to the new session page. */
  onNewTab: () => void
  /** While there is another tab to go to. */
  onCloseTab?: () => void
  /** A phone's open tabs. */
  tabs?: ReactNode
  onBack: () => void
  onNew: () => void
  firstMessage: string
  onFirstMessage: (value: string) => void
  onStart: () => void
  creating: boolean
  /** Why the last session couldn't start. What you wrote stays in the box. */
  startError: string | null
  /** Why the gateway can't be reached, when it can't. */
  offline: string | null
  /** Which profile the first message goes to, in the start page's composer. */
  profilePicker?: ReactNode
  onRename: (name: string) => void
  onPin: (pinned: boolean) => void
  onArchive: () => void
  /** Absent when there's nothing to duplicate. */
  duplicate?: DuplicateAction | null
  children: ReactNode
}

export function SessionPane({ row, recent, phone, onSelect, onOpenTab, onNewTab, onCloseTab, tabs, onBack, onNew, firstMessage, onFirstMessage, onStart, creating, startError, offline, profilePicker, onRename, onPin, onArchive, duplicate, children }: SessionPaneProps) {
  const writing = firstMessage.trim().length > 0
  return (
    <section aria-label={row?.title || 'New session'} className="session-pane flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-clip bg-pane text-ink">
      {(row || phone) && (
        <header className={cn('relative z-[5] flex shrink-0 items-center gap-1 px-3', phone ? 'h-[60px]' : 'h-[58px]')}>
          {phone && <IconButton label="Back to sessions" icon={ChevronLeft} size={44} look="plain" className="-ms-1.5 text-ink rtl:[&_svg]:scale-x-[-1]" onClick={onBack} />}
          {/* Only the header's draft and open menu belong to a particular row. */}
          <div className="flex min-w-0 flex-1">{row && <SessionTitle key={row.id} row={row} phone={phone} onNewTab={onNewTab} onCloseTab={onCloseTab} onRename={onRename} onPin={onPin} onArchive={onArchive} duplicate={duplicate} />}</div>
          {row && <SessionNotAsking key={`asking-${row.id}`} contactId={sessionContact(row.id)} phone={phone} />}
          {/* A phone has the same in the title's menu. */}
          {row && !phone && <SessionModel key={row.id} contactId={sessionContact(row.id)} />}
          {tabs}
          {/* Beside the list, its own New session is already in view. */}
          {phone && row && <IconButton label="New session" icon={SquarePen} size={44} look="plain" className="-me-1.5 text-ink" onClick={onNew} />}
        </header>
      )}
      {row ? (
        <div className="relative min-h-0 min-w-0 flex-1">{children}</div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-10 sm:px-6">
          {/* Held from the top, so the composer stays put when the recent ones arrive or a draft grows. */}
          <div className="mx-auto flex w-full max-w-[600px] flex-col pt-[clamp(2.5rem,22vh,13rem)]">
            <h1 className="text-center text-[24px] leading-8 font-semibold tracking-tight text-balance">What are you working on?</h1>
            <form
              className={cn('mt-6 flex w-full items-end gap-2 rounded-[26px] bg-surface p-2 shadow-float ring-1 ring-ink/10 ring-inset focus-within:ring-ink/30 motion-safe:transition-shadow motion-safe:duration-150', profilePicker ? 'flex-wrap' : 'ps-5')}
              onSubmit={event => {
                event.preventDefault()
                if (writing && !creating) onStart()
              }}
            >
              <textarea
                rows={1}
                data-typing-target=""
                aria-label="First message"
                aria-describedby={startError || offline ? 'session-start-note' : undefined}
                placeholder="Write a message"
                dir={textDirection(firstMessage)}
                value={firstMessage}
                readOnly={creating}
                onChange={event => onFirstMessage(event.target.value)}
                onKeyDown={event => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
                  event.preventDefault()
                  if (writing) event.currentTarget.form?.requestSubmit()
                }}
                className={cn('thin-scroll max-h-44 min-h-9 min-w-0 resize-none bg-transparent py-1.5 text-start text-base leading-6 text-ink outline-none [field-sizing:content] placeholder:text-secondary-ink', profilePicker ? 'basis-full px-3' : 'flex-1')}
              />
              {profilePicker && <div className="flex h-9 min-w-0 items-center ps-1 pointer-coarse:h-11">{profilePicker}</div>}
              {/* Off but still reachable, so sending doesn't drop the focus. */}
              <button type="submit" aria-disabled={!writing || creating || undefined} aria-busy={creating || undefined} aria-label="Send first message"
                className={cn('ui-press ms-auto grid size-9 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface motion-safe:transition-[background-color,color,scale] motion-safe:duration-150 pointer-coarse:size-11',
                  creating ? 'cursor-default bg-primary/60 text-primary-foreground' : writing ? 'cursor-pointer bg-primary text-primary-foreground hover:bg-primary/85' : 'cursor-default bg-ink/8 text-secondary-ink')}>
                {creating ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <ArrowUp size={18} aria-hidden="true" />}
              </button>
            </form>
            {startError ? (
              <p id="session-start-note" role="alert" dir="auto" className="session-fade px-3 pt-3 text-[13px] leading-[18px] wrap-anywhere text-danger">{startError}</p>
            ) : offline && (
              <p id="session-start-note" role="status" dir="auto" className="session-fade px-3 pt-3 text-[13px] leading-[18px] text-secondary-ink">You’re offline. What you write is kept until you can send it.</p>
            )}
            {/* A phone's list is one step back, with all of them. */}
            {!phone && recent.length > 0 && (
              <section aria-label="Recent sessions" className="session-fade mt-8">
                <h2 className="px-3 pb-1.5 text-[13px] text-secondary-ink">Pick up where you left off</h2>
                {recent.map((item) => {
                  const title = item.title.trim() || 'Untitled session'
                  return (
                    <button key={item.id} type="button" title={otherProfile(item) ? `${title} · ${otherProfile(item)}` : title}
                      {...openHandlers(() => onSelect(item.id), item.unavailable ? undefined : () => onOpenTab(item.id))}
                      className="flex min-h-9 w-full cursor-pointer items-center gap-4 rounded-[10px] px-3 pointer-coarse:min-h-11 text-start outline-none hover:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-colors">
                      <span className="flex min-w-0 flex-1"><span dir={textDirection(title)} className="max-w-full truncate text-[14px] leading-6">{title}</span></span>
                      <span className="shrink-0 text-[13px] text-secondary-ink tabular-nums">{item.unavailable ? 'Unavailable' : item.running ? <span className="flex items-center gap-1.5"><span aria-hidden="true" className="session-working size-2 rounded-full bg-online" />Working</span> : item.draft ? 'Draft' : lastUsed(item.updatedAt)}</span>
                    </button>
                  )
                })}
              </section>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

/** The time for today, otherwise the day. */
function lastUsed(at: number) {
  if (!at) return ''
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(undefined, today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' })
}

type SessionTitleProps = Pick<SessionPaneProps, 'phone' | 'onNewTab' | 'onCloseTab' | 'onRename' | 'onPin' | 'onArchive' | 'duplicate'> & { row: WorkspaceRow }

function SessionTitle({ row, phone, onNewTab, onCloseTab, onRename, onPin, onArchive, duplicate }: SessionTitleProps) {
  const shell = useShell()
  const gateway = useActiveGateway()
  const [editing, setEditing] = useState(false)
  const renaming = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const contactId = sessionContact(row.id)
  const thread = useThread(contactId)
  const finder = useLoadedFinder(contactId)
  // Find takes the focus once the menu has closed.
  const finding = useRef<ChatFinder | null>(null)
  const [modelOpen, setModelOpen] = useState(false)
  const exports = () => {
    const contact = gateway?.contact(contactId)
    if (!gateway || !contact || !offersExport(gateway, thread)) return null
    // The file takes the session's name.
    return () => askExportChat(shell, gateway, { ...contact, name: row.title.trim() || contact.name }, thread)
  }
  useShortcut('exportChat', () => {
    const run = exports()
    if (!run) return false
    run()
  })
  const goTo = () => {
    const contact = gateway?.contact(contactId)
    if (!gateway || !contact || !thread || !finder) return false
    showChatOutline(shell, gateway, { ...contact, name: row.title.trim() || contact.name }, thread)
  }
  useShortcut('chatOutline', goTo)
  const rename = () => {
    renaming.current = true
    setEditing(true)
  }

  if (editing) {
    return (
      <SessionNameForm
        name={row.title}
        className={cn('w-full max-w-md', phone && 'h-11')}
        buttonClass={phone ? 'size-11' : undefined}
        onSave={onRename}
        onClose={(refocus) => {
          renaming.current = false
          setEditing(false)
          if (refocus) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
        }}
      />
    )
  }

  const title = row.title.trim() || 'Untitled session'
  const status = [row.unavailable && 'Unavailable', row.running && 'Working', row.archived && 'Archived', otherProfile(row) && `Profile: ${otherProfile(row)}`].filter(Boolean).join(' · ')
  const runExport = exports()
  const chatEntries: MenuEntry[] = []
  if (finder) chatEntries.push({ kind: 'item', label: 'Find in Session', icon: Search, onSelect: () => { finding.current = finder } })
  if (finder && thread) chatEntries.push({ kind: 'item', label: 'Go To…', icon: ListTree, onSelect: () => { goTo() } })
  if (phone && thread?.model) chatEntries.push({ kind: 'item', label: 'Model and context', icon: SlidersHorizontal, onSelect: () => setModelOpen(true) })
  if (gateway) chatEntries.push({ kind: 'item', label: 'Tools and profile', icon: Wrench, onSelect: () => showSessionTools(shell, gateway, contactId) })
  if (gateway) chatEntries.push({ kind: 'item', label: 'Approvals…', icon: ShieldCheck, onSelect: () => showApprovalSettings(shell, gateway, contactId) })
  if (runExport) chatEntries.push({ kind: 'item', label: 'Export Session…', icon: Share, onSelect: runExport })
  const tabEntries: MenuEntry[] = [{ kind: 'item', label: 'New tab', icon: SquarePlus, onSelect: onNewTab }]
  if (onCloseTab) tabEntries.push({ kind: 'item', label: 'Close tab', icon: X, onSelect: onCloseTab })
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`Session actions for ${title}`}
          aria-description={status || undefined}
          title={otherProfile(row) ? `${title} · ${otherProfile(row)}` : title}
          onKeyDown={(event) => {
            if (event.key === 'F2') {
              event.preventDefault()
              rename()
            }
          }}
          className={cn('group/title flex min-w-0 cursor-pointer items-center gap-2 rounded-[10px] outline-none hover:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:bg-ink/5 motion-safe:transition-colors', phone ? 'h-11 px-2' : 'h-9 px-2.5')}
        >
          <span className="flex min-w-0 flex-col items-start">
            <span dir={textDirection(title)} className={cn('max-w-full truncate font-medium', phone ? 'text-[17px]' : 'text-[15px]', otherProfile(row) ? 'leading-5' : 'leading-6')}>{title}</span>
            {otherProfile(row) && <bdi className="max-w-full truncate text-[12px] leading-4 text-secondary-ink">{otherProfile(row)}</bdi>}
          </span>
          {row.running && !row.unavailable && <span aria-hidden="true" className="session-working size-2 shrink-0 rounded-full bg-online" />}
          {(row.unavailable || row.archived) && <span aria-hidden="true" className="shrink-0 text-[13px] text-secondary-ink">{row.unavailable ? 'Unavailable' : 'Archived'}</span>}
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink/70 group-hover/title:text-ink" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          // The inline editor has already claimed focus when Rename closes this menu.
          if (renaming.current) event.preventDefault()
          if (!finding.current) return
          event.preventDefault()
          finding.current.open()
          finding.current = null
        }}
      >
        <DropdownMenuEntries entries={[...chatEntries, separator, ...tabEntries, separator, ...sessionMenu(row, { rename, duplicate, pin: onPin, archive: onArchive })]} />
      </DropdownMenuContent>
    </DropdownMenu>
    {phone && thread?.model && <SessionModelSheet contactId={contactId} open={modelOpen} onOpenChange={setModelOpen} />}
    </>
  )
}
