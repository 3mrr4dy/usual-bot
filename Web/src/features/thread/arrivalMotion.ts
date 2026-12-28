/**
 * Port of Bubbles.swift's `rise` and `settle` and TranscriptView.swift's `TranscriptItem.arrival`:
 * how what comes in while you watch a conversation moves into place.
 *
 * The browser plays each motion once on the row already on the page (Web Animations), so nothing
 * is rendered again for it, no class or timer is left behind, and the words stay selectable. Only
 * opacity and transform move: the conversation's height, which it scrolls by, never does.
 */
import { type RefObject, useLayoutEffect, useRef } from 'react'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

export type ArrivalMotion = 'rise' | 'settle'

/** What the conversation showed at its last update. */
export interface Shown {
  load: number
  items: readonly TranscriptItem[]
  sent: number
  /** Messages written offline were showing: the one that goes is already on screen. */
  hasOutbox: boolean
}

/** More than this at once is a conversation catching up, not something arriving. */
const mostAtOnce = 4

/** The items that arrived since `before`, with how each comes in. None for a transcript just opened, reloaded or caught up. */
export function arrivals(before: Shown | null, now: Shown): { id: number; motion: ArrivalMotion }[] {
  if (!before || before.load !== now.load || before.items === now.items) return []
  const known = new Set(before.items.map((item) => item.id))
  const fresh = now.items.filter((item) => !known.has(item.id))
  // Nothing in common: another copy of the transcript.
  if (known.size > 0 && fresh.length === now.items.length) return []
  if (fresh.length > mostAtOnce) return []
  // A room counts a message as sent from the start, so its confirmed copy takes the sending one's place.
  const alreadyShown = now.sent <= before.sent || before.hasOutbox
  return fresh.flatMap(({ id, content }): { id: number; motion: ArrivalMotion }[] => {
    // The running turn's lines, kept where they were.
    if (content.kind === 'progress') return []
    if (content.kind === 'user') return alreadyShown ? [] : [{ id, motion: 'rise' }]
    return [{ id, motion: 'settle' }]
  })
}

/** A spring with a damping of 0.8: it passes its place by about 1.5% and comes back. */
const spring = 'linear(0, 0.041, 0.139, 0.265, 0.396, 0.523, 0.635, 0.732, 0.81, 0.873, 0.92, 0.955, 0.98, 0.996, 1.006, 1.012, 1.015, 1.015, 1.014, 1.013, 1.011, 1.009, 1.007, 1.005, 1)'
const easeOut = 'cubic-bezier(0.22, 1, 0.36, 1)'

function play(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
  // jsdom has no Web Animations.
  if (typeof element.animate === 'function') element.animate(frames, { fill: 'backwards', ...options })
}

function rise(element: Element) {
  const easing = CSS.supports('transition-timing-function', spring) ? spring : easeOut
  // Yours grows from the corner next to the message box. Less than the space under the last row, so it adds nothing to scroll.
  play(element, [{ transform: 'translateY(18px) scale(0.94)', transformOrigin: '100% 100%' }, { transform: 'none', transformOrigin: '100% 100%' }], { duration: 560, easing })
  play(element, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
}

function settle(element: Element, delay = 0) {
  play(element, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: easeOut, delay })
}

/** A reply comes whole, as on the Mac; its paragraphs follow one another in, the last ones together so a long one doesn't keep you waiting. */
function settleReply(row: Element) {
  settle(row)
  row.querySelectorAll('.message-markdown > *').forEach((block, index) => {
    if (index > 0) settle(block, Math.min(index, 6) * 45)
  })
}

export function useArrivalMotion({
  content,
  load,
  items,
  sent,
  hasOutbox,
  follows,
  reduced,
  glideToEnd
}: Shown & {
  /** What holds the rows. */
  content: RefObject<HTMLElement | null>
  /** The conversation is at its end and stays there. */
  follows: boolean
  reduced: boolean
  glideToEnd: () => void
}) {
  const before = useRef<Shown | null>(null)
  /** The cards and live lines already on screen. */
  const seen = useRef(new WeakSet<Element>())
  // After every update: a card or a working line can come in without the items changing.
  useLayoutEffect(() => {
    const last = before.current
    before.current = { load, items, sent, hasOutbox }
    const root = content.current
    if (!root) return
    const opened = last === null || last.load !== load
    const still = opened || reduced || document.visibilityState !== 'visible'
    let settled = false
    for (const element of root.querySelectorAll('[data-row-live] > *')) {
      if (seen.current.has(element)) continue
      seen.current.add(element)
      // A room's message on its way rises by itself (`.row-rise`).
      if (still || element.classList.contains('row-rise')) continue
      settle(element)
      settled = true
    }
    if (still) return
    for (const { id, motion } of arrivals(last, { load, items, sent, hasOutbox })) {
      const row = root.querySelector(`[data-row-id="${id}"]`)
      if (!row) continue
      if (motion === 'rise') rise(row)
      else settleReply(row)
      settled = true
    }
    // The rows above make room smoothly too. A message you sent already brings the end into view.
    if (settled && follows && sent <= last.sent) glideToEnd()
  })
}
