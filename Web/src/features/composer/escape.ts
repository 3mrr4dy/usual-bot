import { useEffect, useRef } from 'react'

/**
 * Runs `cancel` on Escape while mounted, as the ✕ it's beside does: wherever in the page the focus
 * is, unless something nearer (a menu, a dialog) took the key.
 */
export function useEscape(cancel: () => void) {
  const latest = useRef(cancel)
  useEffect(() => {
    latest.current = cancel
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      latest.current()
    }
    // On the document, so the shell's own Escape, on the window, finds it taken.
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])
}
