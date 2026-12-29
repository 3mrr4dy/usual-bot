/**
 * A session's newest words are lighter for a moment, then settle into ink. The browser paints them
 * (CSS Custom Highlights): the words are in the page once, whole, with nothing wrapped around them,
 * so Arabic keeps its joins, a selection holds and no line moves. Without highlights they're just ink.
 */
import { type RefObject, useLayoutEffect, useRef } from 'react'

/** The highlights in activity.css, lightest first, and how old (ms) words are when they leave each. */
const stages = [
  { name: 'reply-wet', until: 110 },
  { name: 'reply-damp', until: 240 }
] as const
/** A burst longer than this isn't followed by the eye word by word: only its end is light. */
const longestFresh = 320

/**
 * The page's one highlight of this name, which every reply being written shares: each adds and
 * removes only its own range. `null` in jsdom and older browsers, which have none.
 */
function sharedHighlight(name: string): Highlight | null {
  if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight === 'undefined') return null
  const known = CSS.highlights.get(name)
  if (known) return known
  const made = new Highlight()
  CSS.highlights.set(name, made)
  return made
}

/** The page's last `from` to `to` characters, counted from the end of `root`. */
function rangeFromEnd(root: Element, from: number, to: number): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node: Node | null = root
  while (node.lastChild) node = node.lastChild
  walker.currentNode = node
  if (node.nodeType !== Node.TEXT_NODE) node = walker.previousNode()
  const range = document.createRange()
  let passed = 0
  let ended = false
  for (; node; node = walker.previousNode()) {
    const length = (node as Text).length
    if (!ended && passed + length >= to) {
      range.setEnd(node, passed + length - to)
      ended = true
    }
    if (ended && passed + length >= from) {
      range.setStart(node, passed + length - from)
      return range
    }
    passed += length
  }
  if (!ended) return null
  range.setStart(root, 0)
  return range
}

/** Lightens what was just added to `text` in `root`. What was there when it first showed is already ink. */
export function useFreshInk(root: RefObject<HTMLElement | null>, text: string, on: boolean) {
  const before = useRef(text)
  const added = useRef<{ size: number; at: number }[]>([])
  /** This reply's own range in each stage's highlight. */
  const ranges = useRef(new Map<string, Range>())
  useLayoutEffect(() => {
    const last = before.current
    before.current = text
    if (!on || !text.startsWith(last)) added.current = []
    else if (text.length > last.length) added.current.push({ size: text.length - last.length, at: performance.now() })
    // A Bot's reply, and one that has settled, has nothing to draw or take away.
    if (added.current.length === 0 && ranges.current.size === 0) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const paint = () => {
      const now = performance.now()
      const oldest = stages[stages.length - 1].until
      added.current = added.current.filter(({ at }) => now - at < oldest)
      let end = 0
      let since = 0
      for (const { name, until } of stages) {
        const highlight = sharedHighlight(name)
        if (!highlight) return
        let start = end
        for (const { size, at } of added.current) if (now - at >= since && now - at < until) start += size
        start = Math.min(start, longestFresh)
        const old = ranges.current.get(name)
        if (old) highlight.delete(old)
        ranges.current.delete(name)
        const range = root.current && start > end ? rangeFromEnd(root.current, start, end) : null
        if (range) {
          highlight.add(range)
          ranges.current.set(name, range)
        }
        end = start
        since = until
      }
      // The next words paint again sooner; this is for when none come.
      if (added.current.length > 0) timer = setTimeout(paint, 60)
    }
    paint()
    return () => clearTimeout(timer)
  }, [root, text, on])
  useLayoutEffect(() => {
    const own = ranges.current
    return () => {
      for (const [name, range] of own) sharedHighlight(name)?.delete(range)
      own.clear()
    }
  }, [])
}

/** The same for the `size` characters a finished message adds to what was on screen. It needs no view of its own: the ranges go by themselves. */
export function lightenTail(root: HTMLElement, size: number) {
  const range = size > 0 ? rangeFromEnd(root, Math.min(size, longestFresh), 0) : null
  if (!range) return
  let since = 0
  for (const { name, until } of stages) {
    const highlight = sharedHighlight(name)
    if (!highlight) return
    // Before the page is painted, for the first.
    if (since === 0) highlight.add(range)
    else setTimeout(() => highlight.add(range), since)
    setTimeout(() => highlight.delete(range), until)
    since = until
  }
}
