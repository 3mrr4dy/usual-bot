/**
 * The cards waiting on you in a chat or room, standing together as a run of bubbles does. The model
 * lets go of a card as soon as it's answered; here it stays a moment, showing what you chose, and
 * folds away while the line that says so takes its place.
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { usesTouch } from '@/features/composer/keys'
import { useReducedMotion } from '@/features/shell/navigation'
import { messageBox } from '@/features/thread/cards/Card'
import { CardPlaceContext } from '@/features/thread/cards/cardPlace'
import './cards.css'

export interface CardSlot {
  id: string
  card: ReactNode
  /** Holds something you typed in secret: it goes at once, what you typed with it, and only its empty surface folds away. */
  isPrivate?: boolean
}

interface Shown extends CardSlot {
  isLeaving: boolean
}

/** How long an answered card shows your choice, and how long it takes to fold (ms). */
const holds = 140
const folds = 200
/** The space between two rows of a conversation (Transcript.tsx). */
const rowGap = 16

/** What's shown now, with the cards that went kept where they were. */
function withLeaving(before: readonly Shown[], cards: readonly CardSlot[]): Shown[] {
  const waiting = new Set(cards.map((slot) => slot.id))
  const shown: Shown[] = cards.map((slot) => ({ ...slot, isLeaving: false }))
  before.forEach((slot, index) => {
    if (!waiting.has(slot.id)) shown.splice(Math.min(index, shown.length), 0, { ...slot, isLeaving: true })
  })
  return shown
}

/** `onEmpty`: the last card has folded away. */
export function CardDeck({ cards, onEmpty }: { cards: readonly CardSlot[]; onEmpty?: () => void }) {
  const [before, setBefore] = useState<{ key: string; shown: Shown[] }>({ key: '', shown: [] })
  const key = cards.map((slot) => slot.id).join('\n')
  // Worked out as it renders, so a card that goes never leaves the page before it folds.
  const kept = key === before.key ? before.shown : withLeaving(before.shown, cards)
  if (key !== before.key) setBefore({ key, shown: kept })
  // Keeps the newest of each card for when it goes.
  const newest = useRef(new Map<string, ReactNode>())
  useLayoutEffect(() => {
    for (const slot of cards) newest.current.set(slot.id, slot.card)
  })
  const deck = useRef<HTMLDivElement>(null)
  const live = new Map(cards.map((slot) => [slot.id, slot.card]))

  const gone = (id: string) => {
    newest.current.delete(id)
    const rest = kept.filter((slot) => !(slot.isLeaving && slot.id === id))
    flushSync(() => {
      setBefore((value) => ({ ...value, shown: value.shown.filter((slot) => !(slot.isLeaving && slot.id === id)) }))
      if (rest.length === 0) onEmpty?.()
    })
  }

  if (kept.length === 0) return null
  const firstWaiting = kept.findIndex((slot) => !slot.isLeaving)
  return (
    <div ref={deck} className="card-deck bot-side">
      {kept.map((slot, index) => (
        <Slot key={slot.id} isFirst={index === firstWaiting} isLeaving={slot.isLeaving} isLast={firstWaiting === -1} isPrivate={slot.isPrivate ?? false} onGone={() => gone(slot.id)}>
          {slot.isLeaving ? (newest.current.get(slot.id) ?? slot.card) : live.get(slot.id)}
        </Slot>
      ))}
    </div>
  )
}

function Slot({ isFirst, isLeaving, isLast, isPrivate, onGone, children }: { isFirst: boolean; isLeaving: boolean; /** Nothing else waits, so the row it's in goes with it. */ isLast: boolean; isPrivate: boolean; onGone: () => void; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null)
  const height = useRef(0)
  const hadFocus = useRef(false)
  const reduced = useReducedMotion()
  const finish = useRef(onGone)
  useLayoutEffect(() => {
    finish.current = onGone
  })

  // A private card's height, for the surface it leaves behind.
  useEffect(() => {
    const element = slot.current
    if (!isPrivate || isLeaving || !element || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(() => (height.current = element.offsetHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [isPrivate, isLeaving])

  // One that joins others comes in as a message does; the first comes in with its row (arrivalMotion.ts).
  useLayoutEffect(() => {
    const element = slot.current
    if (reduced || !element?.previousElementSibling || typeof element.animate !== 'function') return
    if (!element.parentElement?.dataset.shown) return
    element.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
    // Once, as it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (slot.current?.parentElement) slot.current.parentElement.dataset.shown = 'true'
  }, [])

  useLayoutEffect(() => {
    const element = slot.current
    if (!isLeaving || !element) return
    if (hadFocus.current) {
      const next = element.parentElement?.querySelector<HTMLElement>(':scope > :not([inert]) > .card-surface') ?? (usesTouch() ? null : messageBox())
      next?.focus({ preventScroll: true })
    }
    if (reduced || typeof element.animate !== 'function' || document.visibilityState !== 'visible') {
      const timer = setTimeout(() => finish.current())
      return () => clearTimeout(timer)
    }
    const timing: KeyframeAnimationOptions = { duration: folds, delay: isPrivate ? 0 : holds, easing: 'cubic-bezier(0.25, 1, 0.5, 1)', fill: 'both' }
    const fold = element.animate(
      [
        { height: `${element.offsetHeight}px`, opacity: 1, overflow: 'clip' },
        { opacity: 0, offset: 0.6 },
        { height: '0px', marginTop: '0px', opacity: 0, overflow: 'clip' }
      ],
      timing
    )
    // The answer follows the cards: it takes their row's space too, so nothing moves when the empty row goes.
    const row = isLast ? element.parentElement?.parentElement : null
    const next = row?.nextElementSibling
    const closes = next instanceof HTMLElement && next.offsetHeight > 0 ? row?.animate([{ marginBottom: '0px' }, { marginBottom: `-${rowGap}px` }], timing) : undefined
    fold.onfinish = () => {
      finish.current()
      closes?.cancel()
    }
    return () => {
      fold.cancel()
      closes?.cancel()
    }
    // Once, as it goes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLeaving])

  return (
    <div
      ref={slot}
      className="card-slot"
      inert={isLeaving}
      aria-hidden={isLeaving || undefined}
      onFocus={() => (hadFocus.current = true)}
      onBlur={(event) => {
        // A button that goes with its card loses the focus to nothing: that still counts as the card's.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) hadFocus.current = false
      }}
    >
      {isLeaving && isPrivate ? (
        <div className="card-surface bubble-incoming rounded-bubble bg-bubble" style={{ height: height.current }} />
      ) : (
        <CardPlaceContext.Provider value={{ isFirst, isLeaving }}>{children}</CardPlaceContext.Provider>
      )}
    </div>
  )
}
