/**
 * How the message box takes a new height. The page is laid out once, at the final height, so the
 * conversation above moves once and keeps its place; only the drawn capsule eases to it. (The Mac
 * found the same: a box grown a frame at a time made the chat jump, MessageBox.swift's `CallTray`.)
 */
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'

/** The furthest the edge glides: a long draft sent mustn't draw a curtain down over the conversation. */
export const maxTravel = 72
const duration = 180
const easing = 'cubic-bezier(0.2, 0, 0, 1)'

/**
 * How far from its place the capsule's upper edge starts: below it (positive) when the box grew,
 * above it when it shrank. Growing, it never starts below the caret's line.
 */
export function edgeTravel(from: number, to: number, caretTop: number): number {
  if (to > from) return Math.max(0, Math.min(to - from, caretTop, maxTravel))
  return Math.max(to - from, -maxTravel)
}

/**
 * At least how far down the box the caret's line is. With the caret at the end that's the last line;
 * elsewhere only the line breaks before it are known, so the guess is on the safe side.
 */
export function caretLineTop(field: HTMLTextAreaElement, box: HTMLElement, lineHeight: number, padding: number): number {
  const top = field.getBoundingClientRect().top - box.getBoundingClientRect().top
  const atEnd = field.selectionEnd === field.value.length
  const line = atEnd ? field.clientHeight - padding - lineHeight : padding + (field.value.slice(0, field.selectionEnd).split('\n').length - 1) * lineHeight - field.scrollTop
  return top + Math.max(0, line)
}

/**
 * Sets the field to its text's height, up to `max`, and says what the text's height is. The box holds
 * its height while the field is measured: collapsed for a moment, it would let the conversation above
 * grow, and one at its end would lose its place.
 */
export function fitField(field: HTMLTextAreaElement, box: HTMLElement | null, max: number): number {
  if (box) box.style.height = `${box.getBoundingClientRect().height}px`
  // No scroll bar until the text needs one: it would narrow the lines being measured.
  field.style.overflowY = 'hidden'
  field.style.height = 'auto'
  const full = field.scrollHeight
  field.style.height = `${Math.min(full, max)}px`
  if (full > max) field.style.overflowY = 'auto'
  if (box) box.style.height = ''
  return full
}

/** Whether the text takes more than one line of `width`, `line` tall, whatever width the field has now. */
export function wrapsWithin(field: HTMLTextAreaElement, box: HTMLElement, width: number, line: number): boolean {
  if (field.value === '') return false
  if (field.value.includes('\n')) return true
  const { style } = field
  const before = [style.width, style.height, style.paddingInline]
  box.style.height = `${box.getBoundingClientRect().height}px`
  ;[style.width, style.height, style.paddingInline] = [`${width}px`, 'auto', '0px']
  const full = field.scrollHeight
  ;[style.width, style.height, style.paddingInline] = before
  box.style.height = ''
  return full > line + 4
}

function reducesMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/**
 * The tallest the field gets: `maxLines`, or on a short page (a phone's with its keyboard up, a phone
 * on its side) two fifths of what shows, so the conversation keeps the rest.
 */
export function tallestField(maxLines: number, lineHeight: number, padding: number, pageHeight = window.visualViewport?.height ?? window.innerHeight): number {
  const lines = Math.min(maxLines, Math.max(2, Math.floor((pageHeight * 0.4) / lineHeight)))
  return lines * lineHeight + padding * 2
}

/**
 * Eases the capsule's edge after any change of height (a line, a chip, the buttons' own row), and
 * refits the field when its lines may wrap elsewhere: its width changed, or the Arabic face arrived,
 * which loads with the first Arabic letter. Another conversation's box comes as it is.
 */
export function useCapsule(
  parts: { box: RefObject<HTMLElement | null>; surface: RefObject<HTMLElement | null>; field: RefObject<HTMLTextAreaElement | null> },
  options: { conversation: string; lineHeight: number; padding: number; refit: () => void }
) {
  const { box, surface, field } = parts
  const latest = useRef(options)
  // Before the observer below runs, which a plain effect may not be.
  useLayoutEffect(() => {
    latest.current = options
  })
  useEffect(() => {
    const content = box.current
    const drawn = surface.current
    if (!content || !drawn || typeof ResizeObserver === 'undefined') return
    let height = content.offsetHeight
    let width = content.offsetWidth
    let fieldWidth = field.current?.offsetWidth
    let conversation = latest.current.conversation
    let running: Animation[] = []
    let frame = 0
    const refit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => latest.current.refit())
    }
    const stop = () => {
      running.forEach((animation) => animation.cancel())
      running = []
    }
    // It runs after layout and before the frame is drawn, so the old edge is still what you see.
    const observer = new ResizeObserver(() => {
      const next = { height: content.offsetHeight, width: content.offsetWidth }
      const now = latest.current
      const resized = next.width !== width
      const same = !resized && now.conversation === conversation
      // Mid-glide, it carries on from where the edge is.
      const offset = running.length > 0 ? drawn.getBoundingClientRect().top - content.getBoundingClientRect().top : 0
      const from = height - offset
      const changed = next.height !== height
      ;({ height, width } = next)
      conversation = now.conversation
      const narrowed = field.current?.offsetWidth !== fieldWidth
      fieldWidth = field.current?.offsetWidth
      if (resized || narrowed) refit()
      if (!changed && same) return
      stop()
      if (!same || reducesMotion() || !drawn.animate) return
      const caretTop = field.current ? caretLineTop(field.current, content, now.lineHeight, now.padding) - now.padding : 0
      const travel = edgeTravel(from, height, caretTop)
      if (Math.abs(travel) < 1) return
      running = [drawn.animate([{ top: `${travel}px` }, { top: '0px' }], { duration, easing })]
      // Growing, what's above the edge shows as the edge passes it. The sides leave room for focus rings.
      if (travel > 0) running.push(content.animate([{ clipPath: `inset(${travel}px -12px -12px)` }, { clipPath: 'inset(0px -12px -12px)' }], { duration, easing }))
      const mine = running
      running[0].onfinish = () => {
        if (running === mine) running = []
      }
    })
    observer.observe(content, { box: 'border-box' })
    if (field.current) observer.observe(field.current, { box: 'border-box' })
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', refit)
    document.fonts?.addEventListener('loadingdone', refit)
    return () => {
      observer.disconnect()
      viewport?.removeEventListener('resize', refit)
      document.fonts?.removeEventListener('loadingdone', refit)
      cancelAnimationFrame(frame)
      stop()
    }
  }, [box, surface, field])
}
