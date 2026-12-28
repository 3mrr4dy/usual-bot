import { Archive, ArchiveRestore, ArrowUp, Check, ChevronDown, ChevronLeft, LoaderCircle, Pencil, Pin, PinOff, Plus, SquarePen, X } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { WorkspaceRow } from './SessionSidebar'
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
  onRename: (name: string) => void
  onPin: (pinned: boolean) => void
  onArchive: () => void
  children: ReactNode
}

export function SessionPane({ row, recent, phone, onSelect, onBack, onNew, firstMessage, onFirstMessage, onStart, creating, onRename, onPin, onArchive, children }: SessionPaneProps) {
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
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-10 sm:px-10">
          <div className="m-auto flex w-full max-w-[720px] flex-col">
            <h1 className="text-center text-[30px] leading-9 font-semibold tracking-[-0.02em] sm:text-[38px] sm:leading-[46px] text-balance">What are you working on?</h1>
            <form
              className="mt-8 flex w-full flex-col gap-3 rounded-[28px] bg-surface p-3 sm:mt-10 shadow-float ring-1 ring-ink/10 ring-inset focus-within:ring-ink/30 motion-safe:transition-shadow"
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
                className="thin-scroll max-h-60 min-h-[68px] w-full resize-none bg-transparent px-3 pt-2 text-start text-[17px] leading-[26px] text-ink outline-none [field-sizing:content] placeholder:text-secondary-ink"
              />
              <button type="submit" disabled={creating} aria-label={writing ? 'Send first message' : 'New session'}
                className="ui-press ms-auto grid size-10 shrink-0 pointer-coarse:size-11 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                {creating ? <LoaderCircle className="size-4 motion-safe:animate-spin" /> : writing ? <ArrowUp size={18} /> : <Plus size={18} />}
              </button>
            </form>
            {recent.length > 0 && (
              <section aria-label="Recent sessions" className="mt-10 sm:mt-14">
                <h2 className="px-4 pb-2 text-[14px] text-secondary-ink">Pick up where you left off</h2>
                {recent.map((item) => {
                  const title = item.title.trim() || 'Untitled session'
                  return (
                    <button key={item.id} type="button" onClick={() => onSelect(item.id)} className="flex min-h-16 w-full cursor-pointer items-center gap-6 rounded-2xl px-4 py-3 text-start outline-none hover:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-colors">
                      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                        <span dir={textDirection(title)} className="max-w-full truncate text-[16px] leading-6 font-medium">{title}</span>
                        {item.preview && item.preview !== title && <span dir={textDirection(item.preview)} className="max-w-full truncate text-[14px] leading-5 text-secondary-ink">{item.preview}</span>}
                      </span>
                      <span className="shrink-0 text-[14px] text-secondary-ink tabular-nums">{item.running ? 'Working' : lastUsed(item.updatedAt)}</span>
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
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(undefined, today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' })
}

type SessionTitleProps = Pick<SessionPaneProps, 'phone' | 'onRename' | 'onPin' | 'onArchive'> & { row: WorkspaceRow }

function SessionTitle({ row, phone, onRename, onPin, onArchive }: SessionTitleProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const editing = draft !== null
  const wasEditing = useRef(false)
  useLayoutEffect(() => {
    if (editing) {
      field.current?.focus()
      field.current?.select()
    } else if (wasEditing.current) {
      trigger.current?.focus({ preventScroll: true })
    }
    wasEditing.current = editing
  }, [editing])

  if (draft !== null) {
    const name = draft.trim()
    return (
      <form
        className="flex w-full max-w-md items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          if (!name) return
          if (name !== row.title) onRename(name)
          setDraft(null)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          setDraft(null)
        }}
      >
        <Input ref={field} aria-label="Session name" dir={textDirection(draft)} value={draft} onChange={(event) => setDraft(event.target.value)} className="flex-1" />
        <IconButton label="Cancel rename" icon={X} look="plain" size={phone ? 44 : 36} onClick={() => setDraft(null)} />
        <IconButton type="submit" label="Save name" icon={Check} look="plain" size={phone ? 44 : 36} disabled={!name} />
      </form>
    )
  }

  const title = row.title.trim() || 'Untitled session'
  const status = [row.running && 'Working', row.archived && 'Archived'].filter(Boolean).join(' · ')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={`Session actions for ${title}`}
          aria-description={status || undefined}
          title={title}
          onKeyDown={(event) => {
            if (event.key === 'F2') {
              event.preventDefault()
              setDraft(row.title)
            }
          }}
          className={cn('group/title flex min-w-0 cursor-pointer items-center gap-2 rounded-[10px] outline-none hover:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:bg-ink/5 motion-safe:transition-colors', phone ? 'h-11 px-2' : 'h-10 px-3')}
        >
          <span dir={textDirection(title)} className="min-w-0 truncate text-[17px] leading-7 font-semibold">{title}</span>
          {row.running && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-online" />}
          {row.archived && <span aria-hidden="true" className="shrink-0 text-[13px] text-secondary-ink">Archived</span>}
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink/70 group-hover/title:text-ink" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          // The inline editor has already claimed focus when Rename closes this menu.
          if (field.current) event.preventDefault()
        }}
      >
        <DropdownMenuItem onSelect={() => setDraft(row.title)}><Pencil /> Rename</DropdownMenuItem>
        {!row.archived && (
          <DropdownMenuItem onSelect={() => onPin(!row.pinned)}>
            {row.pinned ? <PinOff /> : <Pin />}{row.pinned ? 'Unpin' : 'Pin'}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onArchive}>
          {row.archived ? <ArchiveRestore /> : <Archive />}{row.archived ? 'Restore' : 'Archive'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
