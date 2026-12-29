/**
 * What stands between a conversation and its message box: nothing at rest, and otherwise one card
 * with a line for each thing under way, held or gone wrong, with what it's about and the one thing
 * to do. The queue shows its messages in its own. What only tells you something (`passive`) is a
 * quiet chip in one row over the card. A line or chip opens its panel over the chat. When the lines
 * would take the conversation's room, the queue closes to one and the least pressing join the chips
 * (`activityFit.ts`).
 */
import { ChevronLeft, ChevronRight, ChevronUp, LoaderCircle } from 'lucide-react'
import { type ComponentProps, type FocusEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import type { Chip, ChipAction, ChipStrip } from '@/features/composer/activityChips'
import { fitRow, planStack, type RowFit, type StackPlan } from '@/features/composer/activityFit'
import { ActivityPlace } from '@/features/composer/ActivityPanel'
import { ActivitySurface, reducesMotion } from '@/features/composer/ActivitySurface'
import { type ComposerBar, orderedBars, stackedBars } from '@/features/composer/ComposerBars'
import { shownDirection } from '@/features/composer/composerBidi'
import { cn } from '@/lib/utils'
import './activityRow.css'

const gap = 6
const chipsHeight = 34
/** "+N" at its widest. */
const moreWidth = 44
const leaveMs = 120
/** How much of the chat's height the strips may take. */
const share = 0.3
/** Asks nothing of you and does no work: always a chip. A limit that's used up has a `line`, and keeps it. */
const passive = new Set(['branches', 'planLimit', 'allowed'])
const isPassive = ({ kind, chip }: ComposerBar) => !chip.line && passive.has(kind)

/** `selected` for the "+N" chip. */
const more = '+'

interface Shown extends ComposerBar {
  leaving?: boolean
}

/** `place` is the page's address: going somewhere else puts an open panel away. */
export function ActivityRow({ bars, phone, place }: { bars: readonly ComposerBar[]; phone: boolean; place: string }) {
  const { items, arrived } = usePresence(orderedBars(bars))
  const stack = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [from, setFrom] = useState(place)
  if (from !== place) {
    setFrom(place)
    setSelected(null)
  } else if (selected && selected !== more && !items.some((item) => item.key === selected && !item.leaving)) setSelected(null)

  const active = items.filter((item) => !isPassive(item))
  const notes = items.filter(isPassive)
  const plan = usePlan(stack, active, notes.length > 0)
  const strips = stackedBars(active.slice(0, plan.shown))
  const chips = [...active.slice(plan.shown), ...notes]
  useSpokenLine(items.find((item) => item.chip.line && !item.leaving))

  /** What you were on went: the next one takes the keyboard, or the box where that opens no on-screen keyboard. */
  const refocus = () => {
    const next = stack.current?.querySelector<HTMLElement>('[data-status]:not([data-leaving], [data-folded]):is(button), [data-status]:not([data-leaving]) button')
    if (next) next.focus({ preventScroll: true })
    else if (!phone) home.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }
  const { home, onFocus, onBlur } = useKeptFocus(stack, refocus)

  if (items.length === 0) return null

  const change = (key: string) => (open: boolean) => setSelected((current) => (open ? key : current === key ? null : current))
  const mark = (item: Shown) => ({ 'data-status': item.key, 'data-leaving': item.leaving || undefined, 'data-arrived': (!item.leaving && arrived.has(item.key)) || undefined })
  const surface = (item: Shown) => ({ phone, title: item.chip.title, emptied: item.leaving, open: selected === item.key, onOpenChange: change(item.key), onLost: refocus })

  return (
    <div ref={stack} data-activity-row="" role="group" aria-label="Chat activity" className="status-stack" onFocus={onFocus} onBlur={onBlur}>
      {chips.length > 0 && <Chips chips={chips} phone={phone} mark={mark} surface={surface} moreOpen={selected === more} onMore={change(more)} onLost={refocus} />}
      {strips.length > 0 && (
        <div className="status-card">
          {strips.map((item) => {
            const strip = stripOf(item.chip)
            if (strip.list && plan.expanded) {
              // The list goes at once when its last message does.
              return item.leaving ? null : (
                <div key={item.key} className="status-strip status-list" {...mark(item)}>
                  <ActivityPlace value="strip">{item.node}</ActivityPlace>
                </div>
              )
            }
            return (
              <div key={item.key} className="status-strip" {...mark(item)}>
                <ActivitySurface
                  {...surface(item)}
                  trigger={
                    <button type="button" className="status-words" aria-label={item.chip.title} title={item.chip.title} aria-description="Shows the details">
                      <StripWords chip={item.chip} strip={strip} />
                    </button>
                  }
                >
                  <Panel item={item} />
                </ActivitySurface>
                {strip.action && <StripAction action={strip.action} />}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** What a strip says: its own words, or the line or label it has as a chip. */
function stripOf(chip: Chip): ChipStrip {
  return chip.strip ?? { lead: chip.line?.text ?? chip.label, meta: chip.line || chip.count === undefined ? undefined : String(chip.count), action: chip.line?.action }
}

function StripWords({ chip, strip }: { chip: Chip; strip: ChipStrip }) {
  const [start, end] = strip.omits ? strip.lead.split(strip.omits) : [strip.lead]
  const details = strip.details?.filter((detail) => detail.trim() !== '') ?? []
  return (
    <>
      {strip.working ? <LoaderCircle aria-hidden="true" className="status-working" /> : <ChipIcon chip={chip} />}
      <span className="status-lead">
        {start}
        {end !== undefined && <span className="status-omitted">{strip.omits}</span>}
        {end}
      </span>
      {details.length > 0 && (
        // Shortened at its own end, whichever way it reads; each title keeps its own order.
        <span className="status-detail" dir={shownDirection(details[0]!)}>
          {details.map((detail, index) => (
            <span key={index}>
              {index > 0 && ' · '}
              <bdi>{detail}</bdi>
            </span>
          ))}
        </span>
      )}
      {strip.meta && <span className="status-meta">{strip.meta}</span>}
      <ChevronUp aria-hidden="true" className={cn('status-chevron', !strip.meta && 'ms-auto')} />
    </>
  )
}

function StripAction({ action }: { action: ChipAction }) {
  return (
    <button type="button" className="status-action" aria-label={action.spoken} disabled={action.disabled || action.busy} onClick={action.run}>
      {action.busy && <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
      {action.label}
    </button>
  )
}

type SurfaceProps = Omit<ComponentProps<typeof ActivitySurface>, 'trigger' | 'children'>

/** What has no strip of its own, in one row; what doesn't fit across waits behind "+N". */
function Chips({ chips, phone, mark, surface, moreOpen, onMore, onLost }: { chips: readonly Shown[]; phone: boolean; mark: (item: Shown) => object; surface: (item: Shown) => SurfaceProps; moreOpen: boolean; onMore: (open: boolean) => void; onLost: () => void }) {
  const row = useRef<HTMLDivElement>(null)
  const fit = useFit(row, chips)
  const folded = chips.slice(fit.shown)
  return (
    <div ref={row} className="status-row">
      {chips.map((item, index) => {
        const isFolded = index >= fit.shown
        const props = surface(item)
        return (
          <ActivitySurface key={item.key} {...props} open={!isFolded && props.open} trigger={<ChipButton chip={item.chip} data-compact={index >= fit.compactFrom || undefined} data-folded={isFolded || undefined} {...mark(item)} />}>
            <Panel item={item} />
          </ActivitySurface>
        )
      })}
      {folded.length > 0 && (
        <ActivitySurface
          phone={phone}
          title="More activity"
          open={moreOpen}
          onOpenChange={onMore}
          onLost={onLost}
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

/** What's behind "+N": each a row that opens its own panel in place, and Back. */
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

/** When what you were on leaves the stack and nothing took the keyboard, `lost` gives it a place. `home` is what the stack stands in. */
function useKeptFocus(stack: RefObject<HTMLDivElement | null>, lost: () => void) {
  const home = useRef<HTMLElement | null>(null)
  const last = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (stack.current) home.current = stack.current.parentElement
    if (!last.current || last.current.isConnected) return
    last.current = null
    if (document.activeElement === null || document.activeElement === document.body) lost()
  })
  return {
    home,
    // Not what's in a panel, which is drawn elsewhere and keeps its own.
    onFocus: ({ target }: FocusEvent) => {
      last.current = stack.current?.contains(target) ? target : null
    },
    onBlur: () => {
      last.current = null
    }
  }
}

/** Says a new line once, to screen readers; what was there as the chat opened is read with the chat. */
function useSpokenLine(item: Shown | undefined) {
  const text = item?.chip.line?.text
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

/** What gets a line in the room the chat has now, a keyboard or a drawer included. `row`: there are chips whatever it gives. */
function usePlan(stack: RefObject<HTMLDivElement | null>, items: readonly Shown[], row: boolean): StackPlan {
  const [size, setSize] = useState({ room: 0, strip: 38 })
  const present = row || items.length > 0
  useLayoutEffect(() => {
    const element = stack.current
    // The whole chat, whose height doesn't follow the strips'.
    const chat = element?.closest<HTMLElement>('main')
    if (!element || !chat) return
    const read = () => {
      const next = { room: chat.clientHeight * share, strip: parseFloat(getComputedStyle(element).getPropertyValue('--strip')) || 38 }
      setSize((before) => (before.room === next.room && before.strip === next.strip ? before : next))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(chat)
    return () => observer.disconnect()
  }, [stack, present])
  const { room, strip } = size
  const open = (list: NonNullable<ChipStrip['list']>) => 10 + list.headings * 28 + Math.min(list.rows, 3) * (strip - 2) + list.files * 12
  return planStack({ room, strip, chips: chipsHeight, gap, row, items: items.map(({ chip }) => ({ open: chip.strip?.list && open(chip.strip.list) })) })
}

/** Which chips keep their words and which show at all, measured before anything is painted. The ones that stay glide to their new places. */
function useFit(row: RefObject<HTMLDivElement | null>, chips: readonly Shown[]): RowFit {
  const [fit, setFit] = useState<RowFit>({ compactFrom: chips.length, shown: chips.length })
  const [room, setRoom] = useState(0)
  const places = useRef<{ room: number; at: Map<string, number> } | null>(null)
  useLayoutEffect(() => {
    const element = row.current
    if (!element) return
    const read = () => setRoom(element.clientWidth)
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [row])

  const words = chips.map(({ key, chip }) => [key, chip.label, chip.count].join(' ')).join('\n')
  useLayoutEffect(() => {
    const element = row.current
    if (!element) return
    element.dataset.measuring = ''
    const widths = [...element.querySelectorAll<HTMLElement>(':scope > .status-chip[data-status]')].map((chip) => {
      const label = chip.querySelector<HTMLElement>('.status-label')
      // To a finger a chip is never narrower than 44 px (`activityRow.css`).
      const least = parseFloat(getComputedStyle(chip).minWidth) || 0
      return { full: chip.offsetWidth, compact: Math.max(least, chip.offsetWidth - (label ? label.offsetWidth + gap : 0)) }
    })
    delete element.dataset.measuring
    const next = fitRow({ room, gap, more: moreWidth, chips: widths })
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
