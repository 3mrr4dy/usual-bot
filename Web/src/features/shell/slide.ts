/**
 * How the shell's pages and panels move, from UsualUI/SidePanel.swift (`SidePanelMotion`,
 * `SlideClock`): layout changes once, then the page and what's beside or under it slide together as
 * transforms. A slide turned round midway carries on from where it is on screen, and a page going
 * away stays mounted (the same one, never a copy) until it's out of sight.
 */
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface SlideKind {
  duration: number
  easing: string
  /**
   * Where what's beside or under the page is, in px, with `hidden` of the page out of sight (0–1).
   * `opening` says which of the two layouts it has: the one with the page, or without.
   */
  under(hidden: number, opening: boolean, page: HTMLElement, under: HTMLElement): number
}

/** The widest a chat's column gets (`--column-max`), and its least margin. */
const columnMax = 768
const columnMargin = 20

/** How far the leading edge of the chat's centred column moves as a panel takes room beside it. */
export function columnShift(whole: number, panel: number): number {
  const leading = (chat: number) => Math.max(columnMargin, (chat - columnMax) / 2)
  return Math.max(0, leading(whole) - leading(whole - panel))
}

/** The Mac's side panel: an ease-out quartic, most of the way in the first frames, then a long settle. */
export const panelSlide: SlideKind = {
  duration: 400,
  easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
  under(hidden, opening, page, under) {
    const shift = columnShift(under.parentElement?.clientWidth ?? 0, page.offsetWidth)
    return opening ? hidden * shift : -(1 - hidden) * shift
  }
}

/** iPhone's push: the page comes from the trailing edge as the one under it moves a third as far. */
export const pushSlide: SlideKind = {
  duration: 420,
  easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
  under: (hidden, _opening, page) => -(1 - hidden) * 0.3 * page.offsetWidth
}

/** Whether a swipe let go here goes back: past halfway, or flicked that way. `speed` is px/ms. */
export function swipeGoesBack(hidden: number, speed: number): boolean {
  if (speed > 0.35) return true
  return speed > -0.35 && hidden > 0.5
}

export interface SwipeBack {
  start(): void
  /** The finger moved `by` px from where it began. */
  move(by: number): void
  end(speed: number): void
}

export interface Slide {
  /** The page to draw: the open one, or the one still sliding away. */
  shown: string | null
  leaving: boolean
  /** The page is still and covers what's under it. */
  covers: boolean
  page: RefObject<HTMLDivElement | null>
  under: RefObject<HTMLDivElement | null>
  swipe: SwipeBack
}

const reducesMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const translate = (x: number | string) => `translateX(${typeof x === 'number' ? `${x}px` : x})`

/**
 * Slides `open` (a page's key, or null for none) in and out. `slidesBetween`: going straight from one
 * page to another pushes the new one; otherwise it takes the other's place where that is.
 */
export function useSlide(open: string | null, kind: SlideKind, { slidesBetween, onBack }: { slidesBetween: boolean; onBack: () => void }): Slide {
  const [last, setLast] = useState(open)
  const [settled, setSettled] = useState(open)
  const [dragging, setDragging] = useState(false)
  if (open !== null && open !== last) setLast(open)

  const page = useRef<HTMLDivElement>(null)
  const under = useRef<HTMLDivElement>(null)
  const was = useRef(open)
  const animations = useRef<Animation[]>([])
  /** The page that isn't at rest, by a slide or a finger. */
  const moving = useRef<HTMLElement | null>(null)
  const from = useRef(0)
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** How much of the page is out of sight now, as drawn. */
  const hiddenNow = useCallback((atRest: number) => {
    const element = page.current
    if (!element || moving.current !== element || !element.offsetWidth) return atRest
    const x = new DOMMatrixReadOnly(getComputedStyle(element).transform).m41
    return Math.min(1, Math.max(0, x / element.offsetWidth))
  }, [])

  const letGo = useCallback(() => {
    clearTimeout(waiting.current)
    for (const animation of animations.current) animation.cancel()
    animations.current = []
    page.current?.style.removeProperty('transform')
    under.current?.style.removeProperty('transform')
  }, [])

  const slide = useCallback(
    (start: number, opening: boolean, done: () => void) => {
      const element = page.current
      letGo()
      if (!element || start === (opening ? 0 : 1) || reducesMotion()) {
        moving.current = null
        done()
        return
      }
      const end = opening ? 0 : 1
      const timing = { duration: kind.duration, easing: kind.easing }
      moving.current = element
      // Going away, it stays out of sight until React takes it down.
      const main = element.animate([{ transform: translate(`${start * 100}%`) }, { transform: translate(`${end * 100}%`) }], { ...timing, fill: opening ? 'none' : 'forwards' })
      animations.current = [main]
      const beside = under.current
      if (beside) {
        const x = (hidden: number) => translate(kind.under(hidden, opening, element, beside))
        animations.current.push(beside.animate([{ transform: x(start) }, { transform: x(end) }], timing))
      }
      main.onfinish = () => {
        if (opening) moving.current = null
        done()
      }
    },
    [kind, letGo]
  )

  useLayoutEffect(() => {
    const before = was.current
    if (before === open) return
    was.current = open
    setDragging(false)
    if (open === null) {
      slide(hiddenNow(0), false, () => {
        setLast(null)
        setSettled(null)
      })
    } else if (before !== null && !slidesBetween) {
      // A slide already on its way carries on; the new page is drawn in the same place.
      setSettled(open)
    } else {
      slide(hiddenNow(1), true, () => setSettled(open))
    }
  }, [open, slidesBetween, slide, hiddenNow])

  useEffect(() => () => clearTimeout(waiting.current), [])

  const swipe: SwipeBack = {
    start() {
      const element = page.current
      if (!element || open === null) return
      from.current = hiddenNow(0)
      letGo()
      moving.current = element
      place(from.current)
      setDragging(true)
    },
    move(by) {
      const element = page.current
      if (element && moving.current === element) place(from.current + by / element.offsetWidth)
    },
    end(speed) {
      if (!page.current || moving.current !== page.current || open === null) return
      const settle = () =>
        slide(hiddenNow(0), true, () => {
          setSettled(open)
          setDragging(false)
        })
      if (!swipeGoesBack(hiddenNow(0), speed)) return settle()
      onBack()
      // The address changes and the page slides on from here; if it doesn't, the page comes back.
      waiting.current = setTimeout(settle, 600)
    }
  }

  function place(wanted: number) {
    const element = page.current
    if (!element) return
    const hidden = Math.min(1, Math.max(0, wanted))
    element.style.transform = translate(`${hidden * 100}%`)
    if (under.current) under.current.style.transform = translate(kind.under(hidden, true, element, under.current))
  }

  const shown = open ?? last
  return { shown, leaving: open === null && shown !== null, covers: open !== null && settled === open && !dragging, page, under, swipe }
}
