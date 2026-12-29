/**
 * A finished turn's work in a session, in one quiet line just before its answer: "Worked for 2m 14s". It opens onto
 * what happened, in order. Simple names the tools and how often each was used, never what they were
 * given or gave back; Advanced lists every step (turnWork.ts).
 */
import { ChevronRight } from 'lucide-react'
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { prefersStillness } from '@/lib/motion'
import { OpenedRunsContext } from '@/features/thread/StepLines'
import { HoldPlaceContext } from '@/features/thread/transcriptContext'
import { type TurnWork, workEntries, workLine } from '@/features/thread/turnWork'
import { Entry } from '@/features/thread/WorkEntries'
import '@/features/thread/turnWork.css'

/** A little more than the fold's own transition (turnWork.css), ms. */
const foldTime = 240

/** What's folded: there while it's open and while it closes, and gone after. `starts`: open at first, to close from there. */
function useFold(open: boolean, starts: boolean, onClosed: () => void) {
  const [mounted, setMounted] = useState(open || starts)
  const [shown, setShown] = useState(open || starts)
  const body = useRef<HTMLDivElement>(null)
  const closed = useRef(onClosed)
  useEffect(() => {
    closed.current = onClosed
  })
  if (open && !mounted) setMounted(true)
  useLayoutEffect(() => {
    if (!mounted) return
    // Laid out as it is now, for it to move from.
    void body.current?.offsetHeight
    setShown(open)
    if (open) return
    const timer = setTimeout(() => {
      setMounted(false)
      requestAnimationFrame(() => closed.current())
    }, prefersStillness() ? 0 : foldTime)
    return () => clearTimeout(timer)
  }, [open, mounted])
  return { mounted, shown, body }
}

export interface TurnWorkLineProps {
  work: TurnWork
  items: readonly TranscriptItem[]
  /** The Advanced view. */
  showsTools: boolean
  /** Names the turn in `OpenedRunsContext`, so it stays as you left it while its row is away. */
  name: string
  /** The turn ended just now, with its work on screen: it folds from there. */
  folds?: boolean
  /** The message in it a jump went to: it opens for each. */
  reveals?: { id: number } | null
  faded?: boolean
}

export function TurnWorkLine({ work, items, showsTools, name, folds = false, reveals = null, faded = false }: TurnWorkLineProps) {
  const runs = useContext(OpenedRunsContext)
  const holdPlace = useContext(HoldPlaceContext)
  const id = useId()
  /** Steps you opened while the turn ran keep it open. */
  const names = [
    name,
    ...work.folded.flatMap((at) => {
      const { content } = items[at]
      return content.kind === 'activity' ? content.steps.slice(0, 1).map((step) => step.id) : []
    })
  ]
  const [open, setOpen] = useState(() => names.some((one) => runs?.has(one)))
  const change = (next: boolean) => {
    for (const one of names) runs?.delete(one)
    if (next) runs?.add(name)
    setOpen(next)
  }
  const revealed = useRef<{ id: number } | null>(null)
  if (reveals && revealed.current !== reveals) {
    revealed.current = reveals
    if (!open) setOpen(true)
  }
  const [startsOpen] = useState(() => folds && !prefersStillness())
  const { mounted, shown, body } = useFold(open, startsOpen, () => holdPlace(false))
  const { title, note, spoken } = workLine(work, items)
  const entries = workEntries(work, items, showsTools)
  const label = (
    <>
      <bdi className="turn-work-title">{title}</bdi>
      {note && <span className="shrink-0 tabular-nums">· {note}</span>}
    </>
  )
  return (
    <div data-turn-work="" data-open={open} className={cn('turn-work flex w-full min-w-0 flex-col text-[13px] text-secondary-ink transition-opacity duration-150', faded && 'opacity-40')}>
      {entries.length === 0 ? (
        <p aria-label={spoken} className="turn-work-head py-1">{label}</p>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={mounted ? id : undefined}
          aria-label={spoken}
          onClick={() => {
            if (!open) holdPlace(true)
            change(!open)
          }}
          className="turn-work-head relative -ms-1.5 w-fit max-w-[calc(100%+0.375rem)] cursor-pointer rounded-lg px-1.5 py-1 text-start outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:inset-x-0"
        >
          {label}
          <ChevronRight aria-hidden="true" className="turn-work-chevron size-3 shrink-0 opacity-70" />
        </button>
      )}
      {mounted && entries.length > 0 && (
        <div ref={body} id={id} role="group" aria-label="Work before the answer" data-shown={shown} inert={!open} className="turn-work-body">
          <div className="min-h-0 overflow-hidden">
            <div className="my-1.5 ms-px flex min-w-0 flex-col gap-3 border-s border-secondary-ink/25 py-0.5 ps-3.5 pe-1">
              {entries.map((entry) => (
                <Entry key={`${entry.kind}-${entry.id}`} entry={entry} showsTools={showsTools} found={reveals !== null && reveals.id === entry.id} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
