/**
 * The one row between a conversation and its message box, at every width: nothing at rest, one
 * small chip for work under way (`groupRunning`) and one for each thing else, whose panels float over
 * the chat, and ahead of them one line for what blocks you or went wrong, with its action. What doesn't fit drops its words, then waits behind "+N"
 * (`activityFit.ts`). It's always 34 px, so the box never leaves the screen.
 */
import { ChevronLeft, ChevronRight, Layers, LoaderCircle } from 'lucide-react'
import { type ComponentProps, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import type { Chip } from '@/features/composer/activityChips'
import { fitRow, type RowFit } from '@/features/composer/activityFit'
import { ActivitySurface, reducesMotion } from '@/features/composer/ActivitySurface'
import { type ComposerBar, orderedBars } from '@/features/composer/ComposerBars'
import { cn } from '@/lib/utils'
import './activityRow.css'

const gap = 6
/** "+N" at its widest. */
const moreWidth = 44
const leaveMs = 120
/** `selected` for the "+N" chip. */
const more = '+'

interface Shown extends ComposerBar {
  leaving?: boolean
}

/** Work under way takes one chip, however much there is: nothing in it asks anything of you. */
export function groupRunning(bars: readonly ComposerBar[]): ComposerBar[] {
  const running = bars.filter((bar) => bar.chip.running)
  if (running.length < 2) return [...bars]
  const title = `In progress: ${running.map((bar) => (bar.chip.count === undefined ? bar.chip.label : `${bar.chip.label} ${bar.chip.count}`)).join(', ')}`
  const group: ComposerBar = { key: 'running', kind: 'running', chip: { icon: Layers, label: 'In progress', count: running.length, title }, node: <ListPanel items={running} /> }
  return bars.flatMap((bar) => (bar === running[0] ? [group] : bar.chip.running ? [] : [bar]))
}

/** `place` is the page's address: going somewhere else puts an open panel away. */
export function ActivityRow({ bars, phone, place }: { bars: readonly ComposerBar[]; phone: boolean; place: string }) {
  const { items, arrived } = usePresence(groupRunning(orderedBars(bars)))
  const row = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [from, setFrom] = useState(place)
  if (from !== place) {
    setFrom(place)
    setSelected(null)
  } else if (selected && selected !== more && !items.some((item) => item.key === selected && !item.leaving)) setSelected(null)

  // One line at a time. The others that have one stay chips, first in the row; one on its way out gives its place up.
  const line = items.find((item) => item.chip.line && !item.leaving) ?? items.find((item) => item.chip.line)
  const chips = items.filter((item) => item !== line && !(item.leaving && item.chip.line))
  const fit = useFit(row, line, chips)
  const folded = chips.slice(fit.shown)
  useSpokenLine(line)

  if (items.length === 0) return null

  const change = (key: string) => (open: boolean) => setSelected((current) => (open ? key : current === key ? null : current))
  /** The chip or line you were on went: the next one takes the keyboard, or the box where that opens no on-screen keyboard. */
  const refocus = () => {
    const next = row.current?.querySelector<HTMLElement>(':scope > :not([data-leaving], [data-folded]):is(button), :scope > :not([data-leaving]) > button')
    if (next) next.focus({ preventScroll: true })
    else if (!phone) row.current?.parentElement?.querySelector('textarea')?.focus({ preventScroll: true })
  }
  const mark = (item: Shown) => ({ 'data-status': item.key, 'data-leaving': item.leaving || undefined, 'data-arrived': (!item.leaving && arrived.has(item.key)) || undefined })
  const surface = (item: Shown) => ({ phone, title: item.chip.title, emptied: item.leaving, open: selected === item.key, onOpenChange: change(item.key), onLost: refocus })

  return (
    <div ref={row} data-activity-row="" role="group" aria-label="Chat activity" className="status-row">
      {line && (
        <div key={line.key} className="status-line" {...mark(line)}>
          <ActivitySurface {...surface(line)} trigger={<button type="button" className="status-words" title={line.chip.title} aria-description="Shows the details"><ChipIcon chip={line.chip} /><span>{line.chip.line?.text}</span></button>}>
            <Panel item={line} />
          </ActivitySurface>
          <LineAction chip={line.chip} onGone={refocus} />
        </div>
      )}
      {chips.map((item, index) => {
        const isFolded = index >= fit.shown
        return (
          <ActivitySurface key={item.key} {...surface(item)} open={!isFolded && selected === item.key} trigger={<ChipButton chip={item.chip} data-compact={index >= fit.compactFrom || undefined} data-folded={isFolded || undefined} {...mark(item)} />}>
            <Panel item={item} />
          </ActivitySurface>
        )
      })}
      {folded.length > 0 && (
        <ActivitySurface
          phone={phone}
          title="More activity"
          open={selected === more}
          onOpenChange={change(more)}
          onLost={refocus}
          trigger={
            <button type="button" className="status-chip status-more" aria-label={`${folded.length} more`} title={folded.map((item) => item.chip.label).join(', ')}>
              +{folded.length}
            </button>
          }
        >
          <ListPanel items={folded} />
        </ActivitySurface>
      )}
    </div>
  )
}

/** Several things behind one chip: each a row that opens its own panel in place, and Back. */
function ListPanel({ items }: { items: readonly ComposerBar[] }) {
  const [opened, setOpened] = useState<string | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const item = items.find((each) => each.key === opened)
  const showing = item?.key
  const before = useRef(showing)
  useLayoutEffect(() => {
    // The row or Back just pressed is gone: the keyboard stays in the panel.
    if (before.current !== showing) panel.current?.focus({ preventScroll: true })
    before.current = showing
  }, [showing])
  return (
    <div ref={panel} tabIndex={-1} className="outline-none">
      {item ? (
        <>
          <button type="button" onClick={() => setOpened(null)} className="mx-2 mt-2 flex h-9 cursor-pointer items-center gap-1 rounded-full pr-3 pl-1.5 text-[13px] text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11">
            <ChevronLeft className="size-4" aria-hidden="true" />
            Back
          </button>
          <Panel item={item} />
        </>
      ) : (
        <ul className="flex flex-col p-2">
          {items.map(({ key, chip }) => (
            <li key={key}>
              <button type="button" onClick={() => setOpened(key)} aria-label={chip.title} className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-start text-[13.5px] outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <ChipIcon chip={chip} className="size-4 shrink-0 text-secondary-ink" />
                <span className="min-w-0 flex-1 truncate">{chip.label}</span>
                <span className="text-secondary-ink tabular-nums">{chip.count}</span>
                <ChevronRight className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Panel({ item }: { item: ComposerBar }) {
  return <div data-panel={item.kind}>{item.node}</div>
}

const toneInk: Record<string, string> = { attention: 'text-needs-you-ink', bad: 'text-danger', good: 'text-online' }

function ChipIcon({ chip: { icon: Icon, spins, tone = 'plain' }, className }: { chip: Chip; className?: string }) {
  return <Icon aria-hidden="true" data-tone={tone} className={cn(className, className && toneInk[tone], spins && 'animate-spin motion-reduce:animate-none')} />
}

function ChipButton({ chip, ...props }: { chip: Chip } & ComponentProps<'button'>) {
  return (
    <button type="button" className="status-chip" aria-label={chip.title} title={chip.title} {...props}>
      <ChipIcon chip={chip} />
      <span className="status-label">{chip.label}</span>
      {chip.count !== undefined && <span className="status-count">{chip.count}</span>}
    </button>
  )
}

function LineAction({ chip, onGone }: { chip: Chip; onGone: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  const lost = useRef(onGone)
  useEffect(() => {
    lost.current = onGone
  })
  // Its line goes once it has worked, and the keyboard's place with it.
  useLayoutEffect(() => {
    const element = button.current
    return () => {
      if (element && document.activeElement === element) queueMicrotask(() => lost.current())
    }
  }, [])
  const action = chip.line?.action
  if (!action) return null
  return (
    <button ref={button} type="button" className="status-action" aria-label={action.spoken} disabled={action.disabled || action.busy} onClick={action.run}>
      {action.busy && <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      {action.label}
    </button>
  )
}

/** Says a new line once, to screen readers; what was there as the chat opened is read with the chat. */
function useSpokenLine(line: Shown | undefined) {
  const text = line && !line.leaving ? line.chip.line?.text : undefined
  const before = useRef(text)
  useEffect(() => {
    if (text && text !== before.current) announce(text)
    before.current = text
  }, [text])
}

/** `items` with those that just went, in their old places while they fade, and which of them came after the chat opened. */
function usePresence(items: ComposerBar[]): { items: Shown[]; arrived: ReadonlySet<string> } {
  const latest = useRef(items)
  const keys = items.map((item) => item.key).join('\n')
  const [state, setState] = useState(() => ({ keys, leaving: [] as { item: ComposerBar; index: number }[], arrived: new Set<string>() }))
  let current = state
  if (state.keys !== keys) {
    const here = new Set(items.map((item) => item.key))
    const before = new Set(state.keys.split('\n'))
    const gone = latest.current.flatMap((item, index) => (here.has(item.key) || reducesMotion() ? [] : [{ item, index }]))
    current = {
      keys,
      leaving: [...state.leaving.filter(({ item }) => !here.has(item.key)), ...gone],
      arrived: new Set([...here].filter((key) => !before.has(key) || state.arrived.has(key)))
    }
    setState(current)
  }
  useLayoutEffect(() => {
    latest.current = items
  })
  const leaving = current.leaving
  useEffect(() => {
    if (leaving.length === 0) return
    const timer = setTimeout(() => setState((state) => ({ ...state, leaving: [] })), leaveMs)
    return () => clearTimeout(timer)
  }, [leaving])
  const shown: Shown[] = [...items]
  for (const { item, index } of leaving) shown.splice(Math.min(index, shown.length), 0, { ...item, leaving: true })
  return { items: shown, arrived: current.arrived }
}

/** Which chips keep their words and which show at all, measured before anything is painted. The ones that stay glide to their new places. */
function useFit(row: React.RefObject<HTMLDivElement | null>, line: Shown | undefined, chips: readonly Shown[]): RowFit {
  const [fit, setFit] = useState<RowFit>({ compactFrom: chips.length, shown: chips.length })
  const [room, setRoom] = useState(0)
  const places = useRef<{ room: number; at: Map<string, number> } | null>(null)
  const present = line !== undefined || chips.length > 0
  useLayoutEffect(() => {
    const element = row.current
    if (!element) return
    const read = () => setRoom(element.clientWidth)
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [row, present])

  const words = [line, ...chips].map((item) => (item ? [item.key, item.chip.label, item.chip.count, item === line ? item.chip.line?.text : ''].join(' ') : '')).join('\n')
  useLayoutEffect(() => {
    const element = row.current
    if (!element) return
    element.dataset.measuring = ''
    const style = getComputedStyle(element)
    const lineWidth = element.querySelector<HTMLElement>(':scope > .status-line')?.offsetWidth ?? 0
    const widths = [...element.querySelectorAll<HTMLElement>(':scope > .status-chip[data-status]')].map((chip) => {
      const label = chip.querySelector<HTMLElement>('.status-label')
      // To a finger a chip is never narrower than 44 px (`activityRow.css`).
      const least = parseFloat(getComputedStyle(chip).minWidth) || 0
      return { full: chip.offsetWidth, compact: Math.max(least, chip.offsetWidth - (label ? label.offsetWidth + gap : 0)) }
    })
    delete element.dataset.measuring
    const next = fitRow({ room: room - (parseFloat(style.paddingLeft) || 0) * 2, gap, more: moreWidth, line: lineWidth, chips: widths })
    // Comes back here once the row is drawn that way.
    if (next.compactFrom !== fit.compactFrom || next.shown !== fit.shown) return setFit(next)

    const before = places.current
    const shown = [...element.querySelectorAll<HTMLElement>('[data-status]:not([data-folded])')]
    places.current = { room, at: new Map(shown.map((item) => [item.dataset.status!, item.offsetLeft])) }
    if (!before || before.room !== room || reducesMotion()) return
    for (const item of shown) {
      const travel = (before.at.get(item.dataset.status!) ?? item.offsetLeft) - item.offsetLeft
      if (travel !== 0) item.animate?.([{ transform: `translateX(${travel}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    }
  }, [row, words, room, fit])
  return fit
}
