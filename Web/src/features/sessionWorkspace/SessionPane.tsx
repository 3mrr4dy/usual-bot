import { ArrowUp, ChevronDown, ChevronLeft, LoaderCircle, Plus, SquarePen, Wrench } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenuEntries } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useShell } from '@/features/shell/ShellContext'
import { showSessionTools } from '@/features/thread/SessionTools'
import { sessionContact } from '@/model/chat/workspace'
import { useActiveGateway } from '@/model/react'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { otherProfile, sessionMenu, SessionNameForm, type WorkspaceRow } from './SessionSidebar'
import './session.css'

interface SessionPaneProps {
  row: WorkspaceRow | null
  /** The latest few, to pick up from the start page. */
  recent: WorkspaceRow[]
  phone: boolean
  onSelect: (id: string) => void
  onBack: () => void
  onNew: () => void
  firstMessage: string
  onFirstMessage: (value: string) => void
  onStart: () => void
  creating: boolean
  /** Which profile the first message goes to, in the start page's composer. */
  profilePicker?: ReactNode
  onRename: (name: string) => void
  onPin: (pinned: boolean) => void
  onArchive: () => void
  children: ReactNode
}

export function SessionPane({ row, recent, phone, onSelect, onBack, onNew, firstMessage, onFirstMessage, onStart, creating, profilePicker, onRename, onPin, onArchive, children }: SessionPaneProps) {
  const writing = firstMessage.trim().length > 0
  return (
    <section aria-label={row?.title || 'Sessions'} className="session-pane flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-clip bg-pane text-ink">
      {(row || phone) && (
        <header className={cn('relative z-[5] flex shrink-0 items-center gap-1 px-3', phone ? 'h-[60px]' : 'h-[58px]')}>
          {phone && <IconButton label="Back to sessions" icon={ChevronLeft} size={44} look="plain" className="-ms-1.5 text-ink rtl:[&_svg]:scale-x-[-1]" onClick={onBack} />}
          {/* Only the header's draft and open menu belong to a particular row. */}
          <div className="flex min-w-0 flex-1">{row && <SessionTitle key={row.id} row={row} phone={phone} onRename={onRename} onPin={onPin} onArchive={onArchive} />}</div>
          {/* Beside the list, its own New session is already in view. */}
          {phone && row && <IconButton label="New session" icon={SquarePen} size={44} look="plain" className="-me-1.5 text-ink" onClick={onNew} />}
        </header>
      )}
      {row ? (
        <div className="relative min-h-0 min-w-0 flex-1">{children}</div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-10 sm:px-6">
          <div className="m-auto flex w-full max-w-[600px] flex-col">
            <h1 className="text-center text-[24px] leading-8 font-semibold tracking-tight text-balance">What are you working on?</h1>
            <form
              className="mt-6 flex w-full items-end gap-2 rounded-[26px] bg-surface p-2 ps-5 shadow-float ring-1 ring-ink/10 ring-inset focus-within:ring-ink/30 motion-safe:transition-shadow"
              onSubmit={event => {
                event.preventDefault()
                if (!creating) onStart()
              }}
            >
              <textarea
                rows={1}
                aria-label="First message"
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
                className="thin-scroll max-h-44 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-start text-base leading-6 text-ink outline-none [field-sizing:content] placeholder:text-secondary-ink"
              />
              {profilePicker && <div className="flex h-9 shrink-0 items-center">{profilePicker}</div>}
              <button type="submit" disabled={creating} aria-busy={creating} aria-label={writing ? 'Send first message' : 'New session'}
                className="ui-press grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                {creating ? <LoaderCircle className="size-4 motion-safe:animate-spin" /> : writing ? <ArrowUp size={18} /> : <Plus size={18} />}
              </button>
            </form>
            {recent.length > 0 && (
              <section aria-label="Recent sessions" className="mt-8">
                <h2 className="px-3 pb-1.5 text-[13px] text-secondary-ink">Pick up where you left off</h2>
                {recent.map((item) => {
                  const title = item.title.trim() || 'Untitled session'
                  return (
                    <button key={item.id} type="button" title={otherProfile(item) ? `${title} · ${otherProfile(item)}` : title} onClick={() => onSelect(item.id)} className="flex min-h-9 w-full cursor-pointer items-center gap-4 rounded-[10px] px-3 pointer-coarse:min-h-11 text-start outline-none hover:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-colors">
                      <span className="flex min-w-0 flex-1"><span dir={textDirection(title)} className="max-w-full truncate text-[14px] leading-6">{title}</span></span>
                      <span className="shrink-0 text-[13px] text-secondary-ink tabular-nums">{item.unavailable ? 'Unavailable' : item.running ? 'Working' : item.draft ? 'Draft' : lastUsed(item.updatedAt)}</span>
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

type SessionTitleProps = Pick<SessionPaneProps, 'phone' | 'onRename' | 'onPin' | 'onArchive'> & { row: WorkspaceRow }

function SessionTitle({ row, phone, onRename, onPin, onArchive }: SessionTitleProps) {
  const shell = useShell()
  const gateway = useActiveGateway()
  const [editing, setEditing] = useState(false)
  const renaming = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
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
  return (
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
          {row.running && !row.unavailable && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-online" />}
          {(row.unavailable || row.archived) && <span aria-hidden="true" className="shrink-0 text-[13px] text-secondary-ink">{row.unavailable ? 'Unavailable' : 'Archived'}</span>}
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink/70 group-hover/title:text-ink" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          // The inline editor has already claimed focus when Rename closes this menu.
          if (renaming.current) event.preventDefault()
        }}
      >
        {gateway && <DropdownMenuEntries entries={[{ kind: 'item', label: 'Tools and profile', icon: Wrench, onSelect: () => showSessionTools(shell, gateway, sessionContact(row.id)) }]} />}
        <DropdownMenuEntries entries={sessionMenu(row, { rename, pin: onPin, archive: onArchive })} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
