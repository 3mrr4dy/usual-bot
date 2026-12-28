/**
 * Port of UsualUI/Thread/Bubbles.swift's `cardSurface` and `cardButton`: the parts every card in a
 * conversation is made of. One surface, the Bot's bubble, with hairlines between its parts instead of
 * boxes inside it; one filled button for what the card expects, and quiet words for the rest.
 */
import { ChevronDown, LoaderCircle, TriangleAlert, type LucideIcon } from 'lucide-react'
import { type ComponentProps, type KeyboardEvent, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { CardPlaceContext } from '@/features/thread/cards/cardPlace'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import './cards.css'

/** Reading order for plain words; mixed content is left to the browser. */
const directionOf = (children: ReactNode) => (typeof children === 'string' ? textDirection(children) : 'auto')

/** The message box of the chat on screen (`useTypingFocus`). */
export const messageBox = () => [...document.querySelectorAll<HTMLElement>('[data-typing-target]')].find((box) => box.offsetParent !== null)

export function CardSurface({ label, className, children, onKeyDown }: { label?: string; className?: string; children: ReactNode; onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void }) {
  const place = useContext(CardPlaceContext)
  return (
    <section
      aria-label={label}
      // The next card takes the focus once one is answered: the card, not its button, so a second Return answers nothing.
      tabIndex={-1}
      onKeyDown={(event) => {
        // A menu the card opened is on the page, not in the card: its keys are its own.
        if (event.defaultPrevented || event.nativeEvent.isComposing || !event.currentTarget.contains(event.target as Node)) return
        onKeyDown?.(event)
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        const first = event.target === event.currentTarget && event.key === 'ArrowDown' ? event.currentTarget.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea') : null
        // Esc goes back to the message box. It never answers or skips.
        const next = first ?? (event.key === 'Escape' ? messageBox() : undefined)
        if (!next) return
        event.preventDefault()
        event.stopPropagation()
        next.focus()
      }}
      className={cn('card-surface bubble-incoming flex min-w-0 flex-col rounded-bubble bg-bubble text-ink outline-none', place === null && 'card-alone card-settle bot-side', className)}
    >
      {children}
    </section>
  )
}

/** The top of a card: an icon in the needs-you colour, what the Bot wants, and quieter words under it. `trailing` is its ✕. A question needs no icon: its words say what it is. */
export function CardHeader({ icon: Icon, title, tinted = true, trailing, children }: { icon?: LucideIcon; title: ReactNode; tinted?: boolean; trailing?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-3.5 py-2.5">
      {Icon && (
        // As tall as the title's first line, which is larger on a phone.
        <span aria-hidden="true" className="message-text flex h-[1.5em] shrink-0 items-center">
          <Icon className={cn('size-4', tinted ? 'text-needs-you-ink' : 'text-secondary-ink')} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 dir={directionOf(title)} className="message-text text-start font-medium text-ink">
          {title}
        </h3>
        {children}
      </div>
      {trailing && <div className="-me-1.5 shrink-0">{trailing}</div>}
    </div>
  )
}

/** The words under a title and beside a card's buttons. */
export function CardNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p dir={directionOf(children)} className={cn('text-start text-[13.5px] leading-5 text-secondary-ink max-sm:text-[15px] max-sm:leading-[22px]', className)}>
      {children}
    </p>
  )
}

/** Lines of a command the card shows before it folds. */
const foldedLines = 6

/**
 * Words the gateway gave, as they are: never read as Markdown or links, and left to right wherever
 * they sit. `folds`: a long command shows its first lines and a button for all of it, which says so,
 * so nothing you decide on goes unseen by accident. What you type a password for never folds.
 */
export function CardCode({ children, id, folds = false }: { children: string; id?: string; folds?: boolean }) {
  const code = useRef<HTMLPreElement>(null)
  const [long, setLong] = useState(false)
  const [whole, setWhole] = useState(false)
  useLayoutEffect(() => {
    const element = code.current
    if (!folds || !element) return
    // Wrapped lines count too, so it's measured, with room for one line more: folding one line away saves nothing.
    const measure = () => setLong(element.scrollHeight > (foldedLines + 1) * 20 + 8)
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [folds, children])
  const lines = children.split('\n').length
  return (
    <div id={id} className="card-part">
      <pre ref={code} dir="ltr" className={cn('px-3.5 py-2 text-left font-mono text-[13px] leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap text-ink select-text', long && !whole && 'card-code-folded')}>
        {children}
      </pre>
      {long && (
        <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)} className="card-row flex min-h-8 w-full cursor-pointer items-center gap-1.5 px-3.5 pb-1 text-[13px] font-medium text-ink outline-none pointer-coarse:min-h-11">
          <ChevronDown className={cn('size-3.5 text-secondary-ink transition-transform duration-150', whole && 'rotate-180')} aria-hidden="true" />
          {whole ? 'Show less' : lines > foldedLines ? `Show all ${lines} lines` : 'Show the whole command'}
        </button>
      )}
    </div>
  )
}

/** What the card waits for, or what went wrong with your answer. Read out as it appears. */
export function CardStatus({ tone, children }: { tone: 'waiting' | 'problem'; children: ReactNode }) {
  const isProblem = tone === 'problem'
  const Icon = isProblem ? TriangleAlert : LoaderCircle
  return (
    <div role={isProblem ? 'alert' : 'status'} className={cn('card-part-in flex items-start gap-2 px-3.5 pb-2 text-[13px] leading-5', isProblem ? 'text-danger' : 'text-secondary-ink')}>
      <span aria-hidden="true" className="flex h-5 w-4 shrink-0 items-center justify-center">
        <Icon className={cn('size-3.5', !isProblem && 'animate-spin motion-reduce:animate-none')} />
      </span>
      <p dir={directionOf(children)} className="min-w-0 flex-1 text-start">
        {children}
      </p>
    </div>
  )
}

/** Why a card's buttons don't work while the gateway is away. The first of several cards says it for all. */
export function CardOffline() {
  const place = useContext(CardPlaceContext)
  if (place !== null && !place.isFirst) return null
  return <CardStatus tone="waiting">Reconnecting to the gateway. You can answer once it’s back.</CardStatus>
}

/** `primary`: filled, for the one thing the card expects. `soft`: one of several alike, such as an app's Connect. `quiet`: words alone. */
export type CardButtonTone = 'primary' | 'soft' | 'quiet'

/** A card's button. Its height is its padding's, so long words wrap instead of leaving a narrow card; on a touch screen it takes a finger's 44 px. */
export function CardButton({ tone = 'quiet', className, ...props }: ComponentProps<typeof Button> & { tone?: CardButtonTone }) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn(
        'relative h-auto min-h-[30px] max-w-full shrink cursor-pointer rounded-full px-3 py-[5px] text-[13px] leading-5 whitespace-normal has-[>svg]:px-3 max-sm:text-[14px] pointer-coarse:min-h-10 pointer-coarse:px-3.5 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-0.5 dark:hover:bg-ink/10',
        tone === 'primary' && 'card-primary hover:text-on-color dark:hover:bg-none',
        tone === 'soft' && 'bg-ink/8 text-ink hover:bg-ink/14 dark:hover:bg-ink/14',
        tone === 'quiet' && 'text-secondary-ink hover:bg-ink/8 hover:text-ink',
        className
      )}
      {...props}
    />
  )
}

/** A card's buttons at the trailing end; `start` holds what stands apart from them. ← and → move between them. */
export function CardActions({ start, divided = false, children }: { start?: ReactNode; divided?: boolean; children?: ReactNode }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-1 gap-y-1.5 px-2.5', divided ? 'card-part py-2' : 'pb-2.5')} onKeyDown={(event) => moveThrough(event, 'ArrowLeft', 'ArrowRight')}>
      {start}
      {/* Together, so a narrow card wraps them as one and the default is never left alone. */}
      {children && <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">{children}</div>}
    </div>
  )
}

function moveThrough(event: KeyboardEvent<HTMLElement>, back: string, on: string) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const current = buttons.findIndex((button) => button === event.target)
  if (current === -1) return
  const last = buttons.length - 1
  const next = { [on]: Math.min(current + 1, last), [back]: Math.max(current - 1, 0), Home: 0, End: last }[event.key]
  if (next === undefined) return
  event.preventDefault()
  buttons[next]?.focus()
}

/** The key of a choice in a list: A, B, C…; past Z, its number. */
export const choiceLetter = (index: number) => (index < 26 ? String.fromCharCode(65 + index) : String(index + 1))

/** ↑, ↓, Home and End move between a list's buttons. They only move: choosing stays a press, so a stray arrow never answers. */
export const moveThroughList = (event: KeyboardEvent<HTMLElement>) => moveThrough(event, 'ArrowUp', 'ArrowDown')

/**
 * As `moveThroughList`, in a list of lettered choices. A choice's letter or number presses it while
 * the focus is on one of them: in the message box they're text.
 */
export function moveThroughChoices(event: KeyboardEvent<HTMLElement>) {
  moveThroughList(event)
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
  const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
  if (!choices.includes(event.target as HTMLButtonElement)) return
  const key = event.key.toUpperCase()
  const choice = choices.find((_, index) => key === choiceLetter(index) || key === String(index + 1))
  if (!choice) return
  event.preventDefault()
  choice.focus()
  choice.click()
}
