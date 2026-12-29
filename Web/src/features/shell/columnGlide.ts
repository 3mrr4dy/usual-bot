/**
 * The chat beside a panel or a sidebar that opens or closes. It takes its new width in one layout, so
 * its words wrap once, then slides as a whole from where its column was. Turned round midway, it
 * carries on from where it is on screen. Dragging an edge or resizing the window moves it at once.
 */
import { prefersStillness } from '@/lib/motion'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { panelSlide } from '@/features/shell/slide'

/** The widest a chat's column gets (`--column-max`), and its least margin. */
const columnMax = 768
const columnMargin = 20

/** Where the leading edge of the column is in a chat `width` wide that starts at `left`. */
export function columnLead(left: number, width: number): number {
  return left + Math.max(columnMargin, (width - columnMax) / 2)
}

/** `layout` changes with what gives the chat its room: the panel, the sidebar's rail. `null`: a page of its own, with nothing beside it. */
export function useColumnGlide(chat: RefObject<HTMLElement | null>, layout: string | null) {
  const last = useRef<{ layout: string | null; lead: number; window: number } | null>(null)
  const glide = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const element = chat.current
    if (!element) return
    const area = element.parentElement
    const lead = () => columnLead(area?.getBoundingClientRect().left ?? 0, element.offsetWidth)
    const before = last.current
    const now = { layout, lead: lead(), window: window.innerWidth }
    last.current = now
    if (before && layout !== null && before.layout !== null && before.layout !== layout && before.window === now.window) {
      const from = before.lead - now.lead + (glide.current ? new DOMMatrixReadOnly(getComputedStyle(element).transform).m41 : 0)
      glide.current?.cancel()
      glide.current = null
      if (Math.abs(from) >= 1 && !prefersStillness()) {
        const animation = element.animate([{ transform: `translateX(${from}px)` }, { transform: 'translateX(0)' }], { duration: panelSlide.duration, easing: panelSlide.easing })
        glide.current = animation
        animation.onfinish = () => {
          if (glide.current === animation) glide.current = null
        }
      }
    }
    // An edge dragged or the window resized since: the next glide starts from there.
    const observer = new ResizeObserver(() => {
      last.current = { layout, lead: lead(), window: window.innerWidth }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [chat, layout])
}
