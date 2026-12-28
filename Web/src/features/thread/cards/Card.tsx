/**
 * Port of UsualUI/Thread/Bubbles.swift's `cardSurface` and `cardButton`: a card in a conversation,
 * on the Bot's side and as wide as a message can be, with the system's fill so its buttons keep
 * their own look; no shadow, as it doesn't float.
 */
import { LoaderCircle, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'

/** Reading order for plain words; mixed content is left to the browser. */
const directionOf = (children: ReactNode) => (typeof children === 'string' ? textDirection(children) : 'auto')

export function CardSurface({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    // Leading, or a card with short lines floats towards its middle. On a phone it stops short of the right edge, as the Bot's messages do.
    <section
      aria-label={label}
      className={cn('card-settle bot-side flex w-full max-w-(--bubble-max) min-w-0 flex-col gap-2.5 rounded-card bg-bubble p-4 [overflow-wrap:anywhere] ring-1 ring-ink/8 ring-inset max-sm:p-3.5', className)}
    >
      {children}
    </section>
  )
}

/** The card's heading: an icon in the needs-you colour, then what the Bot wants. `trailing` is its ✕. */
export function CardTitle({ icon: Icon, children, tinted = true, trailing }: { icon: LucideIcon; children: ReactNode; tinted?: boolean; trailing?: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <h3 className="flex min-w-0 flex-1 items-start gap-2 text-[14px] leading-5 font-semibold text-ink">
        <Icon className={cn('mt-0.5 size-4 shrink-0', tinted ? 'text-needs-you-ink' : 'text-secondary-ink')} aria-hidden="true" />
        <span dir={directionOf(children)} className="min-w-0 flex-1 text-start">
          {children}
        </span>
      </h3>
      {trailing && <div className="-mt-1 -mr-1 shrink-0">{trailing}</div>}
    </div>
  )
}

/** Words the gateway gave, as they are: never read as Markdown or links. Never cut short either: it's what you decide on. */
export function CardCode({ children }: { children: ReactNode }) {
  return <p dir="ltr" className="rounded-[12px] bg-code-fill px-3 py-2.5 font-mono text-[13px] leading-5 whitespace-pre-wrap text-ink ring-1 ring-ink/6 ring-inset select-text">{children}</p>
}

export function CardNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p dir={directionOf(children)} className={cn('text-[13px] leading-[1.45] text-secondary-ink', className)}>
      {children}
    </p>
  )
}

/** What the card waits for, or what went wrong with your answer. Read out as it appears. */
export function CardStatus({ tone, children }: { tone: 'waiting' | 'problem'; children: ReactNode }) {
  const isProblem = tone === 'problem'
  const Icon = isProblem ? TriangleAlert : LoaderCircle
  return (
    <div role={isProblem ? 'alert' : 'status'} className={cn('flex items-start gap-2 text-[13px] leading-[1.45]', isProblem ? 'text-danger' : 'text-secondary-ink')}>
      <Icon className={cn('mt-0.5 size-3.5 shrink-0', !isProblem && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
      <p dir={directionOf(children)} className="min-w-0 flex-1 text-start">
        {children}
      </p>
    </div>
  )
}

/** A card's button: bordered, or filled in ink for what the card expects you to choose. Its height is its padding's, so long words wrap instead of leaving a narrow card. */
export function CardButton({ prominent = false, fill = false, className, ...props }: ComponentProps<typeof Button> & { prominent?: boolean; fill?: boolean }) {
  return (
    <Button
      type="button"
      variant={prominent ? 'default' : 'outline'}
      className={cn(
        'h-auto max-w-full shrink rounded-[22px] px-4 py-[7px] text-[13px] leading-5 whitespace-normal shadow-none has-[>svg]:px-4 pointer-coarse:py-[11px]',
        // The bordered button's edge, unseen, so the two are the same height.
        prominent && 'border border-transparent font-semibold',
        fill && 'w-full px-3',
        className
      )}
      {...props}
    />
  )
}

/** Skip and Send at the trailing end. */
export function CardActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-end gap-2 pt-1">{children}</div>
}

/** ↑, ↓, Home and End move between a list's buttons. They only move: choosing stays a press, so a stray arrow never answers. */
export function moveThroughChoices(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const current = choices.findIndex((choice) => choice === event.target)
  if (current === -1) return
  const last = choices.length - 1
  const next = { ArrowDown: Math.min(current + 1, last), ArrowUp: Math.max(current - 1, 0), Home: 0, End: last }[event.key]
  if (next === undefined) return
  event.preventDefault()
  choices[next]?.focus()
}
