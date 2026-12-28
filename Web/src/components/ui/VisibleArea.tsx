import { useEffect } from 'react'

let users = 0

/**
 * iOS lays the keyboard over the page without shrinking `dvh`, so an open sheet's buttons end up
 * behind it. While the keyboard covers part of the page, this puts what's left in `--visible-top`,
 * `--visible-height` and `--visible-bottom` for sheets.css to fit sheets into.
 */
function measure() {
  const viewport = window.visualViewport
  const style = document.documentElement.style
  // Pinching to zoom shrinks the viewport too, and the sheet should stay put for that.
  const covered = !!viewport && Math.abs(viewport.scale - 1) < 0.01 && window.innerHeight - viewport.height > 80
  if (!covered) return clear()
  style.setProperty('--visible-top', `${viewport.offsetTop}px`)
  style.setProperty('--visible-height', `${viewport.height}px`)
  style.setProperty('--visible-bottom', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`)
}

function clear() {
  for (const name of ['--visible-top', '--visible-height', '--visible-bottom']) document.documentElement.style.removeProperty(name)
}

/** Drawn inside a sheet's content, so it listens only while a sheet is open. */
export function VisibleArea() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    // Sheets open over each other: the last one to close clears up.
    if (users++ === 0) {
      viewport.addEventListener('resize', measure)
      viewport.addEventListener('scroll', measure)
    }
    measure()
    return () => {
      if (--users > 0) return
      viewport.removeEventListener('resize', measure)
      viewport.removeEventListener('scroll', measure)
      clear()
    }
  }, [])
  return null
}
