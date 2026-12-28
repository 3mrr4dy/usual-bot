/** A date between messages fades out before it goes behind the chat's name, where half of it would show each side. */
import { type RefCallback, useCallback } from 'react'

export function useOutUnderName(): RefCallback<HTMLElement> {
  return useCallback((element) => {
    const log = element?.closest('[role="log"]')
    if (!element || !log || typeof IntersectionObserver === 'undefined') return
    // The part under the bar isn't in sight, so the label is cut short there as at the bottom edge.
    const room = Math.round(parseFloat(getComputedStyle(log).scrollPaddingTop) || 0)
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]
        element.toggleAttribute('data-under-name', entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) - 4)
      },
      { root: log, rootMargin: `${-room}px 0px 0px 0px`, threshold: [0, 0.25, 0.5, 0.75, 0.85, 1] }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
}
