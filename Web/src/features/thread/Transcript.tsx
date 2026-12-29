/**
 * Port of UsualUI/Thread/ConversationScroll.swift, TranscriptWindow.swift, EdgeScrim.swift and the
 * conversation half of TranscriptView.swift, for chats and rooms alike.
 *
 * Open at the newest message, then follow it until the reader scrolls away; a button then offers
 * the way back, with a dot when more came in. A jump (a search hit, or the message a chat was
 * marked unread from) shows its message instead, highlighted for a moment. Only the newest
 * messages are built; earlier ones are added as you scroll up to them, keeping your place. A jump far
 * back builds only the messages around it, and more either way as you near them. What's live stays
 * out of sight there until you've read down to it, jump to the latest message or send one.
 */
import { ArrowDown } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useStickToBottom } from 'use-stick-to-bottom'
import { announce } from '@/components/announce'
import { RowBoundary } from '@/components/RowBoundary'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { useArrivalMotion } from '@/features/thread/arrivalMotion'
import { dateLabels } from '@/features/thread/dateLabels'
import { foundAnnouncement } from '@/features/thread/announcements'
import { useOutUnderName } from '@/features/shell/underName'
import { FindMarkBar } from '@/features/thread/ChatFindBars'
import { useReducedMotion } from '@/features/shell/navigation'
import { NewMessagesPill, useNewBelow } from '@/features/thread/NewMessagesPill'
import { keepPlace, keptPlace } from '@/features/thread/keptPlaces'
import { firstVisible, useReadingPlace, visibleTop } from '@/features/thread/readingPlace'
import { HoldPlaceContext } from '@/features/thread/transcriptContext'
import { SelectionQuote } from '@/features/thread/SelectionQuote'
import { type Row, newestPage, rowShowing, rowsUntil, showingEarlier, showingLater, type TranscriptWindow, windowAfterReload, windowAround, windowBounds, windowMost, windowNear } from '@/features/thread/transcriptRows'

export interface TranscriptProps {
  items: readonly TranscriptItem[]
  /** A reloaded transcript numbers its items afresh, so it starts over at the newest message. */
  load: number
  /** Names the chat, to come back to where you were reading in it (`keptPlaces`). */
  placeKey: string
  /** The rows to show from `start`: `transcriptRows` with the conversation's cards and exchanges. */
  rows: (start: number) => Row[]
  /** One row's view. `dates` are the labels above the items that get one. */
  renderRow: (row: Row, dates: ReadonlyMap<number, string>) => ReactNode
  /** Which items count for date labels: tool lines hidden from the chat pass theirs to the next one shown. */
  datedItems: readonly TranscriptItem[]
  /** Where the NEW line goes, by item ID. */
  newLine: number | null
  /** A message to show and highlight, once. */
  target: number | null
  onJumped: () => void
  /** Changes when something arrives at the end of the conversation, which it follows while you're at the end. */
  arrival: string
  /** How many messages you've sent: one more brings the end back into view. */
  sent: number
  /** How many messages others sent (Bots, room members, routines): counted in the pill while you read further up. */
  received?: number
  /** Before the first message: the banner, or the hello for an empty chat. */
  header?: ReactNode
  label: string
}

/** What the newest item says: its ID is another one in each copy of the transcript. */
const endOf = (items: readonly TranscriptItem[]) => JSON.stringify(items[items.length - 1]?.content ?? null)

/** Rows this near what you see (px) stay built: further than the edges' own margin, so letting go of one side never asks for it again. */
const keptBeside = 2400

/** The rows of messages in order, without what's live and those with nothing to show. */
const messageRows = (content: Element) => [...content.children].filter((row) => row.hasAttribute('data-row-id') && row.getBoundingClientRect().height > 0)

/** The message at the top of what you see. */
function rowInView(scroller: HTMLElement, content: Element): Element | null {
  let row = firstVisible(content, visibleTop(scroller))?.row ?? null
  while (row && !(row.hasAttribute('data-row-id') && row.getBoundingClientRect().height > 0)) row = row.nextElementSibling
  return row
}

export function Transcript({ items, load, placeKey, rows, renderRow, datedItems, newLine, target: asked, onJumped, arrival, sent, received = 0, header, label }: TranscriptProps) {
  const reduced = useReducedMotion()
  /** Whether the end glides as the column grows (`useReadingPlace`). */
  const glides = useRef(false)
  const stick = useStickToBottom({
    initial: 'instant',
    // Read as the column resizes, not as it renders.
    get resize() {
      return glides.current ? 'smooth' : 'instant'
    }
  })
  /** It stays at the end. `stick.isAtBottom` is also true a few lines up, where new lines mustn't pull you down. */
  const isAtEnd = stick.state.isAtBottom
  const topSentinel = useRef<HTMLDivElement>(null)
  const bottomSentinel = useRef<HTMLDivElement>(null)
  const [highlighted, setHighlighted] = useState<number | null>(null)
  const [hasNew, setHasNew] = useState(false)
  /** The jump already made, or dropped for the end: the address or the finder lets go of it a moment later. */
  const [taken, setTaken] = useState<number | null>(null)
  if (asked === null && taken !== null) setTaken(null)
  const target = asked === taken ? null : asked
  const counts = useMemo(() => {
    if (datedItems === items) return undefined
    const shown = new Set(datedItems)
    return (item: TranscriptItem) => shown.has(item)
  }, [datedItems, items])

  /** The messages built, in transcript load `load`. */
  const [view, setView] = useState<TranscriptWindow & { load: number }>(() => {
    const newest = { first: newestPage(items), last: null }
    const place = target === null ? keptPlace(placeKey, load, items) : null
    return { load, ...(place ? windowAround(items, newest, place.item, counts) : newest) }
  })
  /** Opened where you were reading, until a jump or another load. */
  const [reopened, setReopened] = useState(() => target === null && keptPlace(placeKey, load, items) !== null)
  /** What the last update built, for another copy of the transcript. */
  const before = useRef<{ load: number; count: number; start: number; end: number; ending: string } | null>(null)
  const ending = useMemo(() => endOf(items), [items])
  // A reloaded transcript that ends as before is the same chat with more above: reading further up, you stay as far from its end.
  // Worked out as it renders, as its IDs are new: the old ones could name a window of thousands.
  const last = before.current
  const reads = last !== null && items.length > 0 && last.ending === ending && (last.end < last.count || !stick.state.isAtBottom)
  const base: TranscriptWindow = view.load === load ? view : reads ? windowAfterReload(items, last) : { first: newestPage(items), last: null }
  const found = target !== null && items.some((item) => item.id === target)
  const built = found ? windowAround(items, base, target, counts) : base
  const bounds = windowBounds(items, built)
  /** The messages built end before the conversation does: its end, and what's live, are further down than you can scroll. */
  const isAway = bounds.end < items.length
  // Undo took the messages after it: the window goes down to the end from now on, with what arrives there.
  if (view.load === load && view.last !== null && items.length > 0 && windowBounds(items, view).end === items.length) setView({ ...view, last: null })
  const newLineAt = isAway || newLine === null ? -1 : items.findIndex((item) => item.id === newLine)
  const start = newLineAt >= 0 && items.length - newLineAt <= windowNear ? Math.min(bounds.start, newLineAt) : bounds.start
  const follows = isAtEnd && !isAway
  const dates = dateLabels(datedItems)

  // A reloaded transcript (or one emptied) starts over at the newest page, unless it's the same chat with more above.
  const empty = items.length === 0
  const openedAt = useRef(load)
  const { place: readingPlace, contentRef } = useReadingPlace(stick, { load, reduced, glides, onGrowthBelow: () => setHasNew(true) })
  useLayoutEffect(() => {
    const scroller = stick.scrollRef.current
    // Opened again where you were reading: the message is among those built.
    const place = load === openedAt.current && reopened ? keptPlace(placeKey, load, items) : null
    const row = place && scroller?.querySelector(`[data-row-id="${place.item}"]`)
    if (place && row && scroller) {
      stick.stopScroll()
      scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.offset
      if (place.moved) setHasNew(true)
      return
    }
    setReopened(false)
    setHighlighted(null)
    if (reads && scroller) {
      setView({ load, ...built })
      scroller.scrollTop = scroller.scrollHeight - readingPlace.current.toEnd
      return
    }
    setView({ load, first: newestPage(items), last: null })
    void stick.scrollToBottom('instant')
    // Only a new load or a transcript emptying or filling starts over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, empty])
  useLayoutEffect(() => {
    before.current = { load, count: items.length, start, end: bounds.end, ending }
  }, [load, items, start, bounds.end, ending])
  // The end of the messages built isn't the conversation's: reaching it mustn't follow what comes in, or run on through every page.
  useLayoutEffect(() => {
    if (isAway && stick.state.isAtBottom) stick.stopScroll()
  })
  const leaving = useRef(() => {})
  leaving.current = () => keepPlace(placeKey, load, items, follows && stick.state.isAtBottom ? null : stick.scrollRef.current)
  useLayoutEffect(() => () => leaving.current(), [])

  // The conversation follows its end as the space under the header changes too: the message box
  // grows with what floats above it (the goal, the queue), which would otherwise hide the newest lines.
  const toEnd = useRef(stick.scrollToBottom)
  toEnd.current = stick.scrollToBottom
  const stickState = stick.state
  useEffect(() => {
    const scroller = stick.scrollRef.current
    if (!scroller) return
    let height = scroller.clientHeight
    const observer = new ResizeObserver(() => {
      if (scroller.clientHeight !== height && stickState.isAtBottom) void toEnd.current('instant')
      height = scroller.clientHeight
    })
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [stick.scrollRef, stickState])

  const { scrollRef, stopScroll, scrollToBottom } = stick
  /** A line that opens keeps its place, though it's at the end of the conversation. */
  const holdPlace = useCallback(
    (opens: boolean) => {
      if (opens) return stopScroll()
      // Closed again at the end of the conversation: it follows what comes in, as before.
      const scroller = scrollRef.current
      if (scroller && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 2) void scrollToBottom('instant')
    },
    [scrollRef, stopScroll, scrollToBottom]
  )

  /** Where the scroll goes once other messages are built: the end, as far from the end as before, or wherever keeps this row in its place. */
  const placing = useRef<'end' | { height: number; top: number } | { row: Element; top: number } | null>(null)
  const isFar = isAway || items.length - start > windowNear
  /** To the newest message, letting go of a jump and of what's built further back. */
  const toLatest = (animation: 'instant' | 'smooth') => {
    setHighlighted(null)
    if (target !== null) {
      setTaken(target)
      onJumped()
    }
    if (isFar) {
      placing.current = 'end'
      setView({ load, first: newestPage(items), last: null })
    }
    void stick.scrollToBottom(isFar ? 'instant' : animation)
  }

  // Your message brings the end back into view (`useArrivalMotion` moves the conversation there); the ones in earlier history that loads don't.
  const sentBefore = useRef({ sent, load })
  useLayoutEffect(() => {
    // Before it's painted, so what you sent shows at once.
    if (sent > sentBefore.current.sent && load === sentBefore.current.load && (isFar || target !== null)) toLatest('instant')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent, load])
  useEffect(() => {
    if (sent > sentBefore.current.sent && load === sentBefore.current.load) {
      setHighlighted(null)
      void stick.scrollToBottom('instant')
    }
    sentBefore.current = { sent, load }
  }, [sent, load, stick])

  // Something arrived while you read further up: the way back gets a dot.
  const arrivalBefore = useRef(arrival)
  useEffect(() => {
    if (arrival !== arrivalBefore.current && !follows) setHasNew(true)
    arrivalBefore.current = arrival
  }, [arrival, follows])
  useEffect(() => {
    if (follows) setHasNew(false)
  }, [follows])

  // Messages from others that came in since you left the end, for the pill that counts them.
  const newBelow = useNewBelow(received, load, follows)
  const offersWayBack = isAway || !stick.isAtBottom || (!follows && (hasNew || newBelow.count > 0))

  // More messages are added above and below as you near them; your place stays where it was.
  const page = useCallback(
    (way: 'earlier' | 'later') => {
      const scroller = stick.scrollRef.current
      const content = stick.contentRef.current
      if (!scroller || !content) return
      const shown: TranscriptWindow = { first: items[start]?.id ?? null, last: built.last }
      const next = way === 'later' ? showingLater(items, shown) : { first: showingEarlier(items, shown.first), last: shown.last }
      if (next.first === null) return
      const row = isAway ? rowInView(scroller, content) : null
      placing.current = isAway ? row && { row, top: row.getBoundingClientRect().top } : { height: scroller.scrollHeight, top: scroller.scrollTop }
      // Away from the end, the rows far behind you go as others come.
      const all = isAway && content.childElementCount > windowMost ? messageRows(content) : []
      const { top, bottom } = scroller.getBoundingClientRect()
      const idOf = (kept: Element | undefined) => (kept ? Number(kept.getAttribute('data-row-id')) : null)
      if (way === 'later') next.first = idOf(all.find((one) => one.getBoundingClientRect().bottom > top - keptBeside)) ?? next.first
      else next.last = idOf(all.findLast((one) => one.getBoundingClientRect().top < bottom + keptBeside)) ?? next.last
      // At once: scrolling on before it's built would be taken back.
      flushSync(() => setView({ load, ...next }))
    },
    [items, load, start, built.last, isAway, stick.scrollRef, stick.contentRef]
  )
  useEffect(() => {
    const scroller = stick.scrollRef.current
    if (!scroller) return
    const near = (sentinel: Element | null, way: 'earlier' | 'later') => {
      if (!sentinel) return null
      const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && page(way), { root: scroller, rootMargin: '600px 0px 600px 0px' })
      observer.observe(sentinel)
      return observer
    }
    const observers = [start > 0 ? near(topSentinel.current, 'earlier') : null, isAway ? near(bottomSentinel.current, 'later') : null]
    return () => observers.forEach((observer) => observer?.disconnect())
  }, [page, start, isAway, stick.scrollRef])

  useLayoutEffect(() => {
    const scroller = stick.scrollRef.current
    const place = placing.current
    placing.current = null
    if (!scroller || !place) return
    // Written through the library, which would take a shorter conversation for you scrolling up.
    if (place === 'end') stick.state.scrollTop = scroller.scrollHeight
    else if ('height' in place) scroller.scrollTop = place.top + (scroller.scrollHeight - place.height)
    else if (place.row.isConnected) {
      const moved = place.row.getBoundingClientRect().top - place.top
      if (moved !== 0) stick.state.scrollTop = scroller.scrollTop + moved
    }
  }, [view, stick.scrollRef, stick.state])

  // The jump: its message in the middle, highlighted, said to screen readers, then let go.
  const shown = rows(start)
  /** The answers a turn's work stands before: its line has their NEW line. */
  const worksBefore = new Set(shown.flatMap((row) => (row.kind === 'work' ? [items[row.work.at]?.id] : [])))
  const center = (id: number) => {
    const row = stick.scrollRef.current?.querySelector(`[data-row-id="${rowShowing(shown, items, id)}"]`)
    // One folded into a turn's work is in there once that has opened.
    const place = row?.querySelector(`[data-work-item="${id}"]`) ?? row
    place?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }
  const latestCenter = useRef(center)
  useLayoutEffect(() => {
    latestCenter.current = center
  })
  useLayoutEffect(() => {
    if (target === null || !found) return
    stick.stopScroll()
    // Before it's painted: the messages around a far one aren't those you were looking at.
    latestCenter.current(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, found, load])
  useEffect(() => {
    if (target === null || !found) return
    const item = items.find((candidate) => candidate.id === target)
    setReopened(false)
    setView({ load, ...built })
    setHighlighted(target)
    if (item) announce(foundAnnouncement(item))
    // After the row is built: letting go of the jump re-renders the conversation without it.
    const frame = requestAnimationFrame(() => {
      latestCenter.current(target)
      setTaken(target)
      onJumped()
    })
    return () => cancelAnimationFrame(frame)
    // Taken once per target; the items it's found in may still be loading, and another load numbers them afresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, found, load])
  useEffect(() => {
    if (highlighted === null) return
    const timer = setTimeout(() => setHighlighted(null), 2500)
    return () => clearTimeout(timer)
  }, [highlighted])
  // Long messages and pictures above it take their height just after they're built: it stays in the middle until then, unless you scroll.
  useEffect(() => {
    const scroller = stick.scrollRef.current
    const content = stick.contentRef.current
    if (highlighted === null || !scroller || !content) return
    const observer = new ResizeObserver(() => latestCenter.current(highlighted))
    observer.observe(content)
    const stop = new AbortController()
    const settle = () => {
      observer.disconnect()
      stop.abort()
    }
    for (const event of ['wheel', 'touchmove', 'pointerdown', 'keydown']) scroller.addEventListener(event, settle, { passive: true, signal: stop.signal })
    const timer = setTimeout(settle, 800)
    return () => {
      clearTimeout(timer)
      settle()
    }
  }, [highlighted, stick.scrollRef, stick.contentRef])

  useArrivalMotion({
    content: stick.contentRef,
    load,
    items,
    sent,
    hasOutbox: shown.some((row) => row.kind === 'outbox'),
    follows: follows && target === null,
    reduced,
    glideToEnd: () => void stick.scrollToBottom('smooth')
  })
  return (
    // It reaches up behind the chat's name (`--chat-header-overlap`, chatHeader.css) and starts below it. `isolate` keeps a row's own layers under the bar.
    <div className="relative isolate top-[calc(-1*var(--chat-header-overlap,0px))] h-[calc(100%+var(--chat-header-overlap,0px))] min-h-0">
      <div ref={stick.scrollRef} role="log" aria-label={label} aria-live="off" tabIndex={-1} className="thin-scroll h-full overflow-x-hidden overflow-y-auto scroll-pt-[calc(var(--chat-header-overlap,0px)+var(--chat-bars,0px))] outline-none [overflow-anchor:none]">
        <div ref={contentRef} className="mx-auto flex w-full max-w-(--column-max) flex-col gap-4 px-4 pt-[calc(16px+var(--chat-header-overlap,0px)+var(--chat-bars,0px))] pb-6 max-[699.98px]:px-3">
          <div ref={topSentinel} aria-hidden="true" className="h-px" />
          {start === 0 && header}
          <HoldPlaceContext.Provider value={holdPlace}>
          {rowsUntil(shown, isAway ? bounds.end : null).map(({ row, away }) => {
            const folded = row.kind === 'exchange' ? items.slice(row.exchange.start, row.exchange.end) : row.kind === 'work' ? row.work.folded.map((at) => items[at]) : null
            const id = row.kind === 'item' || (folded && folded.length > 0) ? row.id : null
            // Messages folded into one line give it their NEW line, and a turn's work the one its answer would have.
            const inside = (item: number | null) => item !== null && (folded?.some((one) => one.id === item) ?? id === item)
            const lineAbove = row.kind === 'work' ? inside(newLine) || items[row.work.at]?.id === newLine : inside(newLine) && !worksBefore.has(row.id)
            return (
              <div key={row.id} data-row-id={id ?? undefined} data-row-live={row.kind === 'live' || row.kind === 'cards' || undefined} className={cn('relative flex flex-col gap-2', id !== null && inside(highlighted) && (row.kind !== 'exchange' || highlighted === id) && 'found-row', away && 'invisible -mt-4 h-0 overflow-hidden')}>
                {row.kind === 'item' && <FindMarkBar item={row.id} />}
                {lineAbove && <NewMessagesLine />}
                <RowBoundary>{renderRow(row, dates)}</RowBoundary>
              </div>
            )
          })}
          </HoldPlaceContext.Provider>
          {isAway && <div ref={bottomSentinel} aria-hidden="true" className="h-px" />}
        </div>
      </div>
      <div aria-hidden="true" className="edge-scrim-top pointer-events-none absolute inset-x-0 top-0 h-[calc(16px+var(--chat-header-overlap,0px)+var(--chat-bars,0px))]" />
      <SelectionQuote key={placeKey} items={items} scroller={stick.scrollRef} />
      {/* Above the fade behind the bars and the message box. */}
      {offersWayBack && newBelow.count > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-7 flex justify-center">
          <NewMessagesPill
            count={newBelow.count}
            onJump={() => toLatest(reduced ? 'instant' : 'smooth')}
            onDismiss={() => {
              newBelow.dismiss()
              setHasNew(false)
            }}
          />
        </div>
      )}
      {offersWayBack && newBelow.count === 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-7 flex justify-center">
          <button
            type="button"
            aria-label="Jump to latest message"
            aria-description={hasNew ? 'New activity below' : undefined}
            title={hasNew ? 'New activity below. Jump to latest message' : 'Jump to latest message'}
            onClick={() => toLatest(reduced ? 'instant' : 'smooth')}
            className="pointer-events-auto relative flex size-9 cursor-pointer items-center justify-center rounded-full bg-floating text-ink shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ArrowDown className="size-4" aria-hidden="true" />
            {hasNew && <span aria-hidden="true" className="absolute top-0 right-0 size-2.5 rounded-full border-2 border-floating bg-new-line" />}
          </button>
        </div>
      )}
    </div>
  )
}

/** A quiet label above the first reply you hadn't read when you opened the chat or room. */
export function NewMessagesLine() {
  return (
    <h3 className="pt-2 pb-1 text-center text-[12px] font-normal text-secondary-ink">
      New messages
    </h3>
  )
}

/** A date between messages. */
export function DateLabel({ text }: { text: string }) {
  return (
    <h3 ref={useOutUnderName()} data-date-label="" className="w-full pt-2 pb-3 text-center text-[12px] font-normal text-secondary-ink">
      {text}
    </h3>
  )
}
