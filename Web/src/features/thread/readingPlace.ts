/**
 * What `use-stick-to-bottom` leaves out: your place while you read further up. When the side panel
 * opens or the window is resized the words wrap anew, and the first row you see stays where it was.
 * Rows shrinking near the end don't take you there either. At the end, a reply being written glides
 * up line by line; a chat just opened, or one changing width, stays put.
 */
import { type RefCallback, useCallback, useEffect, useRef } from 'react'
import type { useStickToBottom } from 'use-stick-to-bottom'

type Stick = ReturnType<typeof useStickToBottom>

interface Place {
  row: Element
  /** The row's top, from the top of what you can see. */
  offset: number
  height: number
}

/** Pictures and code settle just after a chat opens: the end keeps up at once until then. */
const openingTime = 500

/** The top of what you can see, below the chat's name when the conversation runs behind it. */
export function visibleTop(scroller: Element): number {
  return scroller.getBoundingClientRect().top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0)
}

/** The first row in view. The rows are in order, so it takes a few looks however long the chat is. */
export function firstVisible(content: Element, top: number): Place | null {
  const rows = content.children
  let low = 0
  let high = rows.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (rows[middle].getBoundingClientRect().bottom > top) high = middle
    else low = middle + 1
  }
  const row = rows[low]
  if (!row) return null
  const box = row.getBoundingClientRect()
  return { row, offset: box.top - top, height: box.height }
}

/** Where the row's top goes at its new height. One cut off by the top keeps the same part of its words there. */
export function offsetAt(place: Place, height: number): number {
  return place.offset < 0 && place.height > 0 ? (place.offset * height) / place.height : place.offset
}

const liveRows = (content: Element) => [...content.querySelectorAll<HTMLElement>('[data-row-live]')]

/** Whether something inside the conversation, such as a long table, takes this wheel turn up before the conversation does. */
function scrollsInside(target: EventTarget | null, scroller: Element): boolean {
  for (let element = target instanceof Element ? target : null; element && element !== scroller; element = element.parentElement) {
    if (element.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(element).overflowY)) return true
  }
  return false
}

/** Give the conversation's column the `contentRef` this returns, in place of the library's. `place.toEnd` is how far your place is from the end. `glides` is read by the library's `resize` option. */
export function useReadingPlace(stick: Stick, { load, reduced, glides, onGrowthBelow }: { load: number; reduced: boolean; glides: { current: boolean }; onGrowthBelow: () => void }) {
  const place = useRef({ toEnd: 0 })
  const openedAt = useRef(0)
  const latest = useRef({ reduced, onGrowthBelow })
  useEffect(() => {
    latest.current = { reduced, onGrowthBelow }
  })
  useEffect(() => {
    openedAt.current = performance.now()
  }, [load])

  const { contentRef, state, stopScroll } = stick
  const attach: RefCallback<HTMLDivElement> = useCallback(
    (content) => {
      const scroller = content?.parentElement
      if (!content || !scroller) return
      let row: Place | null = null
      /** Where this last put the scroll: its scroll event isn't you moving. */
      let placedAt: number | null = null
      let top = scroller.scrollTop
      let width = content.clientWidth
      let liveHeight = 0
      let reading = false
      let rewrapped = false

      const remember = () => {
        row = firstVisible(content, visibleTop(scroller))
        place.current.toEnd = scroller.scrollHeight - scroller.scrollTop
        placedAt = null
      }
      const onScroll = () => {
        // The column just changed width: the browser moved the scroll, and `before` puts it back.
        if (content.clientWidth !== width) return
        // The library misses you scrolling up as the column grows: it drops a scroll that comes with a
        // resize, and doesn't know this scroller by its two `overflow` values. Shorter rows also move
        // the scroll up, but leave it at the end.
        const wentUp = scroller.scrollTop < top - 2 && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > 2
        top = scroller.scrollTop
        if (wentUp && top !== placedAt && state.isAtBottom) {
          // WebKit can clamp scrollTop when the live row leaves, then
          // measure a taller final answer in the same frame. This scroll
          // precedes ResizeObserver. A wheel gesture has already let go.
          const justFinished = liveHeight > 0 && liveRows(content).every(row => row.offsetHeight === 0)
          if (!justFinished) stopScroll()
        }
        if (scroller.scrollTop !== placedAt) remember()
      }

      // The wheel is heard before the scroll it makes: the glide lets go at once, instead of writing its
      // own place over yours until your scroll shows. The library's listener misses this scroller too.
      const onWheel = (event: WheelEvent) => {
        if (event.deltaY >= 0 || event.ctrlKey || !state.isAtBottom || scroller.scrollTop <= 0) return
        if (!scrollsInside(event.target, scroller)) stopScroll()
      }

      // Observers are called in the order they're made: one before the library's and one after.
      const before = new ResizeObserver(() => {
        reading = !state.isAtBottom
        rewrapped = content.clientWidth !== width
        width = content.clientWidth
        glides.current = !latest.current.reduced && !rewrapped && performance.now() - openedAt.current > openingTime && liveRows(content).some((row) => row.childElementCount > 0)
        if (!reading || !rewrapped || !row?.row.isConnected) return
        const box = row.row.getBoundingClientRect()
        scroller.scrollTop += box.top - visibleTop(scroller) - offsetAt(row, box.height)
        placedAt = top = scroller.scrollTop
        place.current.toEnd = scroller.scrollHeight - scroller.scrollTop
      })
      const after = new ResizeObserver(() => {
        const height = liveRows(content).reduce((sum, row) => sum + row.offsetHeight, 0)
        const grew = height > liveHeight
        liveHeight = height
        if (!reading) return
        // The library follows again when rows shrink near the end, though you didn't go there.
        if (state.isAtBottom && state.scrollDifference > 1) stopScroll()
        if (rewrapped) return
        remember()
        if (grew) latest.current.onGrowthBelow()
      })

      before.observe(content)
      contentRef(content)
      after.observe(content)
      scroller.addEventListener('scroll', onScroll, { passive: true })
      scroller.addEventListener('wheel', onWheel, { passive: true })
      return () => {
        before.disconnect()
        after.disconnect()
        scroller.removeEventListener('scroll', onScroll)
        scroller.removeEventListener('wheel', onWheel)
        contentRef(null)
      }
    },
    [contentRef, state, stopScroll, glides]
  )
  return { place, contentRef: attach }
}
