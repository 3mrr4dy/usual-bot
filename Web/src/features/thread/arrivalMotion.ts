/**
 * Port of Bubbles.swift's `rise` and `settle` and TranscriptView.swift's `TranscriptItem.arrival`:
 * how what comes in while you watch a conversation moves into place.
 *
 * The browser plays each motion once on the row already on the page (Web Animations), so nothing
 * is rendered again for it, no class or timer is left behind, and the words stay selectable. Only
 * opacity, transform and a clip move: the conversation's height, which it scrolls by, never does.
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

/** Yours grows from the corner next to the message box. Less than the space under the last row, so it adds nothing to scroll. */
function rise(element: Element) {
  const easing = CSS.supports('transition-timing-function', spring) ? spring : easeOut
  play(element, [{ transform: 'translateY(18px) scale(0.94)', transformOrigin: '100% 100%' }, { transform: 'none', transformOrigin: '100% 100%' }], { duration: 560, easing })
  play(element, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
}

const sendTime = 240

/**
 * The message leaves the box and lands in its place while the conversation moves up to make room.
 * The conversation can't show anything over the box, so a copy above the page makes the way and
 * the message shows as it lands. One with media, or as tall as half the view, rises in place.
 */
function flyFromBox(row: Element, scroller: HTMLElement): boolean {
  const message = row.querySelector<HTMLElement>('.message-row')
  const words = message?.querySelector<HTMLElement>('[data-message-words]')
  const box = scroller.closest('main')?.querySelector('textarea')
  if (!message || !words || !box || typeof words.animate !== 'function') return false
  if (words.parentElement?.childElementCount !== 1) return false
  const place = words.getBoundingClientRect()
  if (place.height > scroller.clientHeight / 2) return false
  const copy = words.cloneNode(true) as HTMLElement
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  copy.style.setProperty('--user-bubble', getComputedStyle(words).getPropertyValue('--user-bubble'))
  Object.assign(copy.style, { position: 'fixed', left: `${place.left}px`, top: `${place.top}px`, width: `${place.width}px`, height: `${place.height}px`, zIndex: '30', pointerEvents: 'none' })
  document.body.append(copy)
  message.style.opacity = '0'
  const land = () => {
    copy.remove()
    message.style.opacity = ''
    scroller.removeEventListener('wheel', land)
    scroller.removeEventListener('touchmove', land)
  }
  const from = box.getBoundingClientRect().bottom - place.bottom
  copy.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 80, easing: 'ease-out' })
  copy.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: sendTime, easing: easeOut }).finished.then(land, land)
  // Scrolling takes the message's place away from under the copy.
  scroller.addEventListener('wheel', land, { passive: true })
  scroller.addEventListener('touchmove', land, { passive: true })
  return true
}

/** Your message goes: from the box to its place, with the conversation moving up under one curve. */
function send(row: HTMLElement, content: HTMLElement) {
  const scroller = content.parentElement
  if (!scroller || typeof row.animate !== 'function') return
  const top = scroller.scrollTop
  row.style.visibility = 'hidden'
  // In the frame it's painted: by then the box is empty, and back to one line.
  requestAnimationFrame(() => {
    row.style.visibility = ''
    if (!row.isConnected) return
    scroller.scrollTop = scroller.scrollHeight
    // Never further than the room the message takes: past the conversation's end they'd make it longer.
    const above = row.previousElementSibling
    const room = above ? content.getBoundingClientRect().bottom - parseFloat(getComputedStyle(content).paddingBottom) - above.getBoundingClientRect().bottom : 0
    const slide = Math.min(scroller.scrollTop - top, room)
    if (flyFromBox(row, scroller)) {
      // The date over it.
      for (const label of row.children) if (!label.querySelector('.message-row')) play(label, [{ opacity: 0 }, { opacity: 1 }], { duration: sendTime, easing: 'ease-out' })
    } else rise(row)
    if (slide <= 0) return
    const edge = scroller.getBoundingClientRect().top - slide
    for (let moved = above; moved && moved.getBoundingClientRect().bottom > edge; moved = moved.previousElementSibling) play(moved, [{ transform: `translateY(${slide}px)` }, { transform: 'none' }], { duration: sendTime, easing: easeOut })
  })
}

function settle(element: Element, delay = 0) {
  play(element, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: easeOut, delay })
}

/** Taller than this (px), a reply only slides: scaled, its far end would travel too much. */
const tallReply = 320

/**
 * A reply comes whole, in one bubble with all its words: it opens from the corner where the face
 * was and eases to rest. It's readable well before it stops, and nothing inside it moves by itself.
 */
function settleReply(row: Element) {
  const from = row.getBoundingClientRect().height > tallReply ? 'translateY(8px)' : 'translateY(8px) scale(0.965)'
  play(
    row,
    [
      { opacity: 0, transform: from, transformOrigin: '0 0', easing: easeOut },
      { opacity: 1, offset: 0.45 },
      { opacity: 1, transform: 'none', transformOrigin: '0 0' }
    ],
    { duration: 420 }
  )
}

/** The bubble a Bot waited in, as it was when it left the page. */
interface Capsule {
  face: HTMLElement
  faceLeft: number
  faceTop: number
  width: number
  height: number
  at: number
}

let left: Capsule | null = null

/** A Bot's waiting line is about to go: keeps its size and face for the reply that takes its place. */
export function leaveCapsule(line: HTMLElement) {
  const face = line.querySelector<HTMLElement>('.reply-face')
  if (!face || typeof line.animate !== 'function') return
  const box = line.getBoundingClientRect()
  const place = face.getBoundingClientRect()
  left = { face: face.cloneNode(true) as HTMLElement, faceLeft: place.left - box.left, faceTop: place.top - box.top, width: box.width, height: box.height, at: performance.now() }
}

/** The waiting bubble that went in this same update, once. An older one belongs to nothing that arrives now. */
function takeCapsule(): Capsule | null {
  const capsule = left
  left = null
  return capsule && performance.now() - capsule.at < 100 ? capsule : null
}

/** A Bot's waiting bubble pops up from its own side. */
function pop(element: Element, delay: number) {
  const easing = CSS.supports('transition-timing-function', spring) ? spring : easeOut
  play(element, [{ transform: 'translateY(6px) scale(0.6)', transformOrigin: '19px 100%' }, { transform: 'none', transformOrigin: '19px 100%' }], { duration: 480, easing, delay })
  play(element, [{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-out', delay })
}

/**
 * The waiting bubble becomes the message: it opens to the message's size while the words come in
 * and the face hops out of their way. Only the clip, opacity and transform move, and the message is
 * never copied. False when the reply has no bubble of words to open.
 */
function openFrom(capsule: Capsule, row: HTMLElement): boolean {
  const words = row.querySelector<HTMLElement>('.message-content [data-message-words]')
  const content = words?.closest('.message-content')
  if (!words || !content || typeof words.animate !== 'function') return false
  const place = words.getBoundingClientRect()
  const base = row.getBoundingClientRect()
  const round = getComputedStyle(words).borderRadius || '19px'
  const right = Math.max(0, place.width - capsule.width)
  const bottom = Math.max(0, place.height - capsule.height)
  play(words, [{ clipPath: `inset(0px ${right}px ${bottom}px 0px round 19px)` }, { clipPath: `inset(0px 0px 0px 0px round ${round})` }], { duration: 380, easing: easeOut })
  for (const part of words.children) play(part, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: easeOut, delay: 90 })
  // What stands around the bubble, like its tools and links, follows it.
  for (let part: Element = words; part !== content && part.parentElement; part = part.parentElement) {
    for (const beside of part.parentElement.children) if (beside !== part) play(beside, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out', delay: 200 })
  }
  const { face } = capsule
  face.inert = true
  Object.assign(face.style, { position: 'absolute', left: `${place.left - base.left + capsule.faceLeft}px`, top: `${place.top - base.top + capsule.faceTop}px`, zIndex: '1', pointerEvents: 'none' })
  row.append(face)
  const gone = () => face.remove()
  face
    .animate(
      [
        { opacity: 1, transform: 'none', easing: 'ease-out' },
        { opacity: 1, transform: 'translateY(-7px) scale(1.06, 1.1)', offset: 0.35, easing: 'ease-in' },
        { opacity: 0, transform: 'translateY(-2px) scale(0.4)' }
      ],
      { duration: 300, fill: 'forwards' }
    )
    .finished.then(gone, gone)
  return true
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
  /** The cards, live lines and unsent messages already on screen. */
  const seen = useRef(new WeakSet<Element>())
  // After every update: a card or a working line can come in without the items changing.
  useLayoutEffect(() => {
    const last = before.current
    before.current = { load, items, sent, hasOutbox }
    let capsule = takeCapsule()
    const root = content.current
    if (!root) return
    const opened = last === null || last.load !== load
    const still = opened || reduced || document.visibilityState !== 'visible'
    const arrived = still ? [] : arrivals(last, { load, items, sent, hasOutbox })
    // What the Bot does about your message starts once it has landed.
    const wait = arrived.some(({ motion }) => motion === 'rise') ? sendTime : 0
    let settled = false
    for (const element of root.querySelectorAll('[data-row-live] > *')) {
      if (seen.current.has(element)) continue
      seen.current.add(element)
      if (still || element.matches('.row-rise')) continue
      if (element.querySelector('.reply-capsule')) pop(element, wait)
      else settle(element, wait)
      settled = true
    }
    // Written offline: it isn't an item yet, and it stays where it is when it goes.
    for (const element of root.querySelectorAll('[data-outbox-row]')) {
      if (seen.current.has(element)) continue
      seen.current.add(element)
      if (!still) rise(element)
    }
    for (const { id, motion } of arrived) {
      const row = root.querySelector<HTMLElement>(`[data-row-id="${id}"]`)
      if (!row) continue
      if (motion === 'rise') send(row, root)
      else if (capsule && openFrom(capsule, row)) capsule = null
      else settleReply(row)
      settled = true
    }
    // The rows above make room smoothly too. A message you sent already brings the end into view.
    if (settled && follows && last !== null && sent <= last.sent) glideToEnd()
  })
}
