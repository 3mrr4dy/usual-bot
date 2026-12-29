import { Dialog as DialogPrimitive } from 'radix-ui'
import { useLayoutEffect, useRef } from 'react'
import { sheetDrag } from '@/components/ui/sheetDrag'
import { prefersStillness } from '@/lib/motion'

/** The bar a bottom sheet is pulled down by. CSS shows it only while its dialog is one; drawn last inside the dialog's content. */
export function SheetGrabber() {
  const grabber = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const bar = grabber.current
    const sheet = bar?.parentElement
    if (!bar || !sheet) return
    return sheetDrag(sheet, bar, () => close.current?.click())
  }, [])
  return (
    <>
      <div ref={grabber} className="ui-grabber" aria-hidden="true" />
      {/* Goes the way the close button does, so a dialog that asks first or can't close now still does. */}
      <DialogPrimitive.Close ref={close} hidden tabIndex={-1} />
    </>
  )
}

const longestLeave = 400

/**
 * Many dialogs are drawn open and taken away to close, so Radix has nothing left to animate and
 * they'd blink out. A copy of what was there leaves in its place, for the eye only.
 */
export function LeavesSoftly() {
  const mark = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const content = mark.current?.parentElement
    if (!content) return
    return () => {
      // Closed the usual way, it has already faded.
      if (content.dataset.state !== 'open' || typeof content.animate !== 'function') return
      if (prefersStillness()) return
      const backdrop = content.previousElementSibling
      const copies = [backdrop?.classList.contains('ui-backdrop') ? copyOf(backdrop as HTMLElement) : null, copyOf(content)].filter((copy) => copy !== null)
      queueMicrotask(() => {
        // Still here: only React running its effects twice in development.
        if (content.isConnected) return
        for (const copy of copies) {
          document.body.append(copy)
          copy.addEventListener('animationend', (event) => event.target === copy && copy.remove())
          setTimeout(() => copy.remove(), longestLeave)
        }
      })
    }
  }, [])
  return <span ref={mark} hidden />
}

function copyOf(element: HTMLElement): HTMLElement {
  const copy = element.cloneNode(true) as HTMLElement
  copy.dataset.state = 'closed'
  copy.removeAttribute('role')
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  // What a clone leaves behind: how far its lists were scrolled, and what was typed.
  const copied = copy.querySelectorAll<HTMLElement>('*')
  const originals = element.querySelectorAll<HTMLElement>('*')
  const places: [HTMLElement, number][] = element.scrollTop ? [[copy, element.scrollTop]] : []
  originals.forEach((original, index) => {
    const twin = copied[index]
    if (original.scrollTop) places.push([twin, original.scrollTop])
    if (original instanceof HTMLTextAreaElement) (twin as HTMLTextAreaElement).value = original.value
    if (twin instanceof HTMLInputElement) twin.removeAttribute('name')
  })
  // An element scrolls only once it's in the page.
  if (places.length) requestAnimationFrame(() => places.forEach(([twin, top]) => (twin.scrollTop = top)))
  return copy
}
