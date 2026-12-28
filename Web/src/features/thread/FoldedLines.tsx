/**
 * Port of UsualUI/Thread/LiveCards.swift (`FoldedRow`, `ProgressLines`, `TodoLine`, `HelperLine`),
 * (the helpers' line is HelperRows.tsx's), TranscriptView.swift's `NoticeLine` and `CommandOutput`, and
 * ResultLine.swift's `ReportPeek`: the quiet lines between messages. A run of tools is StepLines.tsx's,
 * and what the Bot does now is WorkingLine.tsx's.
 */
import { ChevronRight, Circle, CircleCheck, CircleDashed, ListChecks, type LucideIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper, Todo } from '@/model/chat/liveActivity'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { HelperLine } from '@/features/thread/HelperRows'
import { MessageMarkdown } from '@/features/thread/MessageText'
import '@/features/thread/activity.css'

/**
 * One quiet line that opens onto its rows: an icon, what happened and a chevron. Tool activity,
 * to-do lists, helpers and Hermes's own results all fold this way, so they look and open alike. The
 * rows hang off a thin rail under the icon, so they read as belonging to their line.
 */
export function FoldedRow({
  icon: Icon,
  danger = false,
  opens = true,
  startsOpen = false,
  onOpen,
  label,
  spoken,
  children
}: {
  /** What a screen reader says for the line, when `label` isn't plain words. */
  spoken?: string
  icon: LucideIcon
  danger?: boolean
  /** `false` for a line with nothing behind it: no chevron, and it doesn't open. */
  opens?: boolean
  /** Open already, as you left it elsewhere, and told when you change that. */
  startsOpen?: boolean
  onOpen?: (open: boolean) => void
  label: ReactNode
  children?: ReactNode
}) {
  const [open, setOpen] = useState(startsOpen)
  const expanded = opens && open
  const line = (
    <span className="flex min-w-0 items-center gap-2 text-[13px] text-secondary-ink transition-colors group-hover/head:text-ink motion-reduce:transition-none">
      <Icon aria-hidden="true" className={cn('mt-[3px] size-3.5 shrink-0 self-start', danger && 'text-danger')} />
      <span className="min-w-0 truncate">{label}</span>
      {opens && <ChevronRight aria-hidden="true" className="activity-chevron size-3 shrink-0 opacity-70" />}
    </span>
  )
  return (
    <div data-open={expanded} data-whole={expanded || !opens} className="activity-line flex w-full min-w-0 flex-col gap-1">
      {opens ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={spoken}
          onClick={() => {
            setOpen(!expanded)
            onOpen?.(!expanded)
          }}
          className="activity-head group/head relative -ms-1.5 flex w-fit max-w-[calc(100%+0.375rem)] cursor-pointer rounded-lg px-1.5 py-1 text-start outline-none hover:bg-bubble focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:inset-x-0"
        >
          {line}
        </button>
      ) : (
        <div className="activity-head py-1">{line}</div>
      )}
      {expanded && <div className="activity-rows flex min-w-0 flex-col gap-1.5 py-0.5 ps-3.5">{children}</div>}
    </div>
  )
}

export function Caption({ text }: { text: string }) {
  return <p dir="auto" className="text-[12.5px] font-medium [overflow-wrap:anywhere] text-secondary-ink">{text}</p>
}

export function NoticeLine({ text }: { text: string }) {
  return <p dir="auto" className="w-full text-center text-[13px] text-secondary-ink">{text}</p>
}

/** What a Hermes command printed: terminal text, so monospaced and never wrapped (its columns line up); wide output scrolls sideways. */
export function CommandOutput({ text }: { text: string }) {
  return (
    <pre dir="ltr" tabIndex={0} className="thin-scroll max-w-full overflow-x-auto rounded-[12px] bg-selection/60 p-3 font-mono text-[12.5px] text-ink outline-none select-text focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {text}
    </pre>
  )
}

const peekLines = 8
/** Helpers write paragraphs on one line each, so lines alone don't keep the peek short. */
const peekCharacters = 700

/** The start of `text` the peek shows, or `text` itself when it's short enough to show whole. Cut at a line, or at a word when the first line alone runs long. */
export function peekOf(text: string): string {
  const lines = text.split('\n')
  if (!(lines.length > peekLines + 2 || [...text].length > peekCharacters + 200)) return text
  const kept: string[] = []
  let characters = 0
  for (const line of lines.slice(0, peekLines)) {
    if (kept.length > 0 && characters + line.length > peekCharacters) break
    kept.push(line)
    characters += line.length + 1
  }
  let peek = kept.join('\n')
  if (peek.length > peekCharacters) {
    const cut = peek.slice(0, peekCharacters)
    const space = cut.lastIndexOf(' ')
    peek = (space > 0 ? cut.slice(0, space) : cut) + '…'
  }
  return peek
}

/** A report's first lines, fading out, with Show All under them, so a long one doesn't scroll in a box of its own inside the chat. */
export function ReportPeek({ text, style }: { text: string; style: 'code' | 'markdown' }) {
  const [all, setAll] = useState(false)
  const peek = peekOf(text)
  const folds = peek !== text
  const faded = folds && !all
  const shown = faded ? peek : text
  const lines = text.split('\n').length
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className={cn('min-w-0', faded && '[mask-image:linear-gradient(to_bottom,black_70%,transparent)]')}>
        {style === 'code' ? <pre dir="ltr" className="thin-scroll overflow-x-auto rounded-[12px] bg-code-fill p-3 font-mono text-[12.5px] text-ink select-text">{shown}</pre> : <MessageMarkdown text={shown} />}
      </div>
      {folds && (
        <button type="button" onClick={() => setAll(!all)} className="w-fit cursor-pointer text-[12.5px] font-medium text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {all ? 'Show Less' : `Show All ${lines} Lines`}
        </button>
      )}
    </div>
  )
}

/** A to-do list and helpers: the running turn's, or those a finished turn kept in its place. `thread`: the chat whose live ones these are, for the helpers' controls. */
export function ProgressLines({ todos, helpers, thread = null }: { todos: readonly Todo[]; helpers: readonly Helper[]; thread?: ChatThread | null }) {
  // Nothing at all, so the row it's in takes no room.
  if (todos.length === 0 && helpers.length === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {todos.length > 0 && <TodoLine todos={todos} />}
      {helpers.length > 0 && <HelperLine helpers={helpers} thread={thread} />}
    </div>
  )
}

const todoState: Record<Todo['status'], string> = { done: 'Done', active: 'In progress', pending: 'To do', cancelled: 'To do' }

function TodoLine({ todos }: { todos: readonly Todo[] }) {
  const done = todos.filter((todo) => todo.status === 'done').length
  const active = todos.find((todo) => todo.status === 'active')
  const summary = (
    <>
      <span aria-hidden="true" className="activity-progress me-2 inline-block h-[3px] w-9 overflow-hidden rounded-full bg-secondary-ink/25 align-middle">
        <span className="block h-full rounded-full bg-ink/75" style={{ transform: `scaleX(${done / todos.length})` }} />
      </span>
      {`${done} of ${todos.length} done`}
      {active && (
        <>
          {' · '}
          <bdi className="text-ink">{active.text}</bdi>
        </>
      )}
    </>
  )
  return (
    <FoldedRow icon={ListChecks} label={summary}>
      <div role="list" className="flex min-w-0 flex-col gap-1.5">
        {todos.map((todo) => (
          <LiveRow key={todo.id} icon={todo.status === 'done' ? CircleCheck : todo.status === 'active' ? CircleDashed : Circle} muted={todo.status !== 'active'} text={todo.text} spoken={`${todoState[todo.status]}: ${todo.text}`} />
        ))}
      </div>
    </FoldedRow>
  )
}

export function LiveRow({ icon: Icon, muted = false, danger = false, text, detail, spoken }: { icon: LucideIcon; muted?: boolean; danger?: boolean; text: string; detail?: string; spoken: string }) {
  return (
    <div role="listitem" aria-label={spoken} className="flex items-baseline gap-2 text-[13px]">
      <Icon aria-hidden="true" className={cn('size-3.5 shrink-0 translate-y-0.5', danger ? 'text-danger' : muted ? 'text-secondary-ink' : 'text-ink')} />
      <span className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
        <span dir={textDirection(text)} className={cn(muted ? 'text-secondary-ink' : 'text-ink')}>{text}</span>
        {detail && <span dir={textDirection(detail)} className="text-[12px] text-secondary-ink">{detail}</span>}
      </span>
    </div>
  )
}
