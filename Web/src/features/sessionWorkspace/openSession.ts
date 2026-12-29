import type { MouseEvent } from 'react'

/** A click opens a session here; the middle button, or ⌘ or Ctrl with a click, opens it in a new tab, as a link would. */
export function openHandlers(open: () => void, openTab?: () => void) {
  return {
    onClick: (event: MouseEvent) => {
      if (openTab && (event.metaKey || event.ctrlKey)) openTab()
      else open()
    },
    // Otherwise the middle button starts the browser's own scrolling.
    onMouseDown: (event: MouseEvent) => {
      if (openTab && event.button === 1) event.preventDefault()
    },
    onAuxClick: (event: MouseEvent) => {
      if (!openTab || event.button !== 1) return
      event.preventDefault()
      openTab()
    }
  }
}
