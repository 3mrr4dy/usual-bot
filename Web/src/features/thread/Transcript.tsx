/**
 * Port of UsualUI/Thread/ConversationScroll.swift, TranscriptWindow.swift, EdgeScrim.swift and the
 * conversation half of TranscriptView.swift, for chats and rooms alike.
 *
 * Open at the newest message, then follow it until the reader scrolls away; a button then offers
 * the way back, with a dot when more came in. A jump (a search hit, or the message a chat was
 * marked unread from) shows its message instead, highlighted for a moment. Only the newest
 * messages are built; earlier ones are added as you scroll up to them, keeping your place.
 */
import { ArrowDown } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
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
import { useReadingPlace } from '@/features/thread/readingPlace'
import { type Row, newestPage, showingEarlier, windowStart } from '@/features/thread/transcriptRows'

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

export function Transcript({ items, load, placeKey, rows, renderRow, datedItems, newLine, target, onJumped, arrival, sent, received = 0, header, label }: TranscriptProps) {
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
  const follows = stick.state.isAtBottom
  const [firstId, setFirstId] = useState<number | null>(() => newestPage(items))
  const [highlighted, setHighlighted] = useState<number | null>(null)
  /** The message a jump went to, kept in what's built after the jump is let go. */
  const [kept, setKept] = useState<number | null>(() => (target === null ? (keptPlace(placeKey, load, items)?.item ?? null) : null))
  const [hasNew, setHasNew] = useState(false)
  const keep = useRef<{ height: number; top: number } | null>(null)
  const topSentinel = useRef<HTMLDivElement>(null)
  const start = windowStart(items, firstId, target ?? kept ?? newLine)
  const dates = dateLabels(datedItems)

  // A reloaded transcript (or one emptied) starts over at the newest page. One that ends as before
  // is the same chat with more above, so reading further up you stay as far from its end.
  const empty = items.length === 0
  const endBefore = useRef<string | null>(null)
  const openedAt = useRef(load)
  const { place: readingPlace, contentRef } = useReadingPlace(stick, { load, reduced, glides, onGrowthBelow: () => setHasNew(true) })
  useLayoutEffect(() => {
    const first = newestPage(items)
    const scroller = stick.scrollRef.current
    // Opened again where you were reading: the message is among those built (`kept`).
    const place = load === openedAt.current && kept !== null ? keptPlace(placeKey, load, items) : null
    const row = place && scroller?.querySelector(`[data-row-id="${place.item}"]`)
    if (place && row && scroller) {
      stick.stopScroll()
      scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.offset
      if (place.moved) setHasNew(true)
      return
    }
    const reads = !stick.state.isAtBottom && !empty && endBefore.current === endOf(items)
    setFirstId(first)
    setKept(null)
    if (reads && scroller) {
      const place = { height: scroller.scrollHeight, top: scroller.scrollHeight - readingPlace.current.toEnd }
      scroller.scrollTop = place.top
      if (first !== firstId) keep.current = place
    } else void stick.scrollToBottom('instant')
    // Only a new load or a transcript emptying or filling starts over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, empty])
  useLayoutEffect(() => {
    endBefore.current = endOf(items)
  }, [items])
  const leaving = useRef(() => {})
  leaving.current = () => keepPlace(placeKey, load, items, stick.state.isAtBottom ? null : stick.scrollRef.current)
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

  // Your message brings the end back into view (`useArrivalMotion` moves the conversation there); the ones in earlier history that loads don't.
  const sentBefore = useRef({ sent, load })
  useEffect(() => {
    if (sent > sentBefore.current.sent && load === sentBefore.current.load) void stick.scrollToBottom('instant')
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
  const offersWayBack = !stick.isAtBottom || (!follows && (hasNew || newBelow.count > 0))

  // Earlier messages are added above as you near the top; your place stays where it was.
  useEffect(() => {
    const sentinel = topSentinel.current
    const scroller = stick.scrollRef.current
    if (!sentinel || !scroller || start <= 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        const next = showingEarlier(items, firstId, undefined, target ?? kept ?? newLine)
        if (next === null) return
        keep.current = { height: scroller.scrollHeight, top: scroller.scrollTop }
        setFirstId(next)
      },
      { root: scroller, rootMargin: '600px 0px 0px 0px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [items, firstId, start, target, kept, newLine, stick.scrollRef])

  useLayoutEffect(() => {
    const scroller = stick.scrollRef.current
    const place = keep.current
    if (!scroller || !place) return
    keep.current = null
    scroller.scrollTop = place.top + (scroller.scrollHeight - place.height)
  }, [firstId, stick.scrollRef])

  // The jump: its message in the middle, highlighted, said to screen readers, then let go.
  const found = target !== null && items.some((item) => item.id === target)
  useEffect(() => {
    if (target === null || !found) return
    const item = items.find((candidate) => candidate.id === target)
    stick.stopScroll()
    setKept(target)
    setHighlighted(target)
    if (item) announce(foundAnnouncement(item))
    // After the row is built: letting go of the jump re-renders the conversation without it.
    const frame = requestAnimationFrame(() => {
      const element = stick.scrollRef.current?.querySelector<HTMLElement>(`[data-row-id="${target}"]`)
      element?.scrollIntoView({ block: 'center', behavior: 'instant' })
      onJumped()
    })
    return () => cancelAnimationFrame(frame)
    // Taken once per target; the items it's found in may still be loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, found])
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
    const observer = new ResizeObserver(() => scroller.querySelector(`[data-row-id="${highlighted}"]`)?.scrollIntoView({ block: 'center', behavior: 'instant' }))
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

  const shown = rows(start)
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
          {shown.map((row) => {
            const id = row.kind === 'item' || row.kind === 'exchange' ? row.id : null
            // An exchange folded into one line gets the NEW line when it holds that message.
            const lineAbove = newLine !== null && (row.kind === 'exchange' ? items.slice(row.exchange.start, row.exchange.end).some((item) => item.id === newLine) : id === newLine)
            return (
              <div key={row.id} data-row-id={id ?? undefined} data-row-live={row.kind === 'live' || row.kind === 'cards' || undefined} className={cn('relative flex flex-col gap-2', id !== null && highlighted === id && 'found-row')}>
                {row.kind === 'item' && <FindMarkBar item={row.id} />}
                {lineAbove && <NewMessagesLine />}
                <RowBoundary>{renderRow(row, dates)}</RowBoundary>
              </div>
            )
          })}
        </div>
      </div>
      <div aria-hidden="true" className="edge-scrim-top pointer-events-none absolute inset-x-0 top-0 h-[calc(16px+var(--chat-header-overlap,0px)+var(--chat-bars,0px))]" />
      {/* Above the fade behind the bars and the message box. */}
      {offersWayBack && newBelow.count > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-7 flex justify-center">
          <NewMessagesPill
            count={newBelow.count}
            onJump={() => void stick.scrollToBottom(reduced ? 'instant' : 'smooth')}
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
            onClick={() => void stick.scrollToBottom(reduced ? 'instant' : 'smooth')}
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
