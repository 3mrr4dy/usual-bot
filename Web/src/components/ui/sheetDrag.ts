/**
 * Pulling a bottom sheet down to put it away. It follows the finger, and leaves once it's let go
 * past a third of its height or with a flick; otherwise it goes back up. The bar at its top always
 * drags it. The rest of it does too, unless a list under the finger still has somewhere to scroll.
 */
const slop = 4
const flick = 0.5
const dismissAt = 0.33
/** What a downward drag already means something in. */
const ownDrags = 'canvas, input[type="range"], [role="slider"], [data-no-sheet-drag]'

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function atTop(target: Element, sheet: Element): boolean {
  for (let node: Element | null = target; node; node = node === sheet ? null : node.parentElement) {
    if (node.scrollTop > 0) return false
  }
  return true
}

/** `leave` asks for the sheet to close. It may refuse (work under way, unsaved changes), and then the sheet comes back up. */
export function sheetDrag(sheet: HTMLElement, grabber: HTMLElement, leave: () => void): () => void {
  let from: { x: number; y: number } | null = null
  let dragging = false
  let ruledOut = false
  let last = { y: 0, at: 0 }
  let speed = 0
  let settling: Animation | null = null
  const on = () => getComputedStyle(grabber).display !== 'none' && sheet.dataset.state !== 'closed'
  const backdrop = () => {
    const before = sheet.previousElementSibling
    return before instanceof HTMLElement && before.classList.contains('ui-backdrop') ? before : null
  }

  const place = (y: number) => {
    sheet.style.translate = y > 0 ? `0 ${y}px` : ''
    const dim = backdrop()
    if (dim) dim.style.opacity = y > 0 ? String(Math.max(0, 1 - y / sheet.offsetHeight)) : ''
  }
  const settle = (from: number, to: number, done?: () => void) => {
    place(to)
    settling?.cancel()
    if (still()) return done?.()
    const height = sheet.offsetHeight || 1
    const timing = { duration: to > from ? 150 : 200, easing: to > from ? 'ease-out' : 'cubic-bezier(0.16, 1, 0.3, 1)' }
    settling = sheet.animate([{ translate: `0 ${from}px` }, { translate: `0 ${to}px` }], timing)
    backdrop()?.animate([{ opacity: 1 - from / height }, { opacity: 1 - to / height }], timing)
    settling.onfinish = () => {
      settling = null
      done?.()
    }
  }

  const begin = (x: number, y: number, at: number) => {
    from = { x, y }
    last = { y, at }
    speed = 0
    dragging = false
    ruledOut = false
  }
  const move = (y: number, at: number) => {
    if (!from) return
    if (at > last.at) speed = 0.6 * ((y - last.y) / (at - last.at)) + 0.4 * speed
    last = { y, at }
    place(Math.max(0, y - from.y))
  }
  const end = (at: number) => {
    if (!from || !dragging) {
      from = null
      return
    }
    const y = Math.max(0, last.y - from.y)
    // Held still before letting go isn't a flick.
    const flicked = speed > flick && at - last.at < 80
    from = null
    dragging = false
    if (y < sheet.offsetHeight * dismissAt && !flicked) return settle(y, 0)
    settle(y, sheet.offsetHeight, () => {
      leave()
      setTimeout(() => {
        if (sheet.isConnected && sheet.dataset.state === 'open') settle(sheet.offsetHeight, 0)
      }, 60)
    })
  }

  const touchStart = (event: TouchEvent) => {
    const target = event.target as Element
    if (event.touches.length > 1 || !on() || target.closest(ownDrags)) {
      from = null
      return
    }
    begin(event.touches[0].clientX, event.touches[0].clientY, event.timeStamp)
  }
  const touchMove = (event: TouchEvent) => {
    if (!from || ruledOut || event.touches.length > 1) return
    const { clientX, clientY } = event.touches[0]
    if (!dragging) {
      const dx = Math.abs(clientX - from.x)
      const dy = clientY - from.y
      if (Math.max(dx, Math.abs(dy)) < slop) return
      const target = event.target as Element
      const selecting = !window.getSelection()?.isCollapsed && sheet.contains(window.getSelection()?.anchorNode ?? null)
      if (dy <= dx || !event.cancelable || selecting || !(grabber.contains(target) || atTop(target, sheet))) {
        ruledOut = true
        return
      }
      dragging = true
      from.y = clientY
    }
    event.preventDefault()
    move(clientY, event.timeStamp)
  }
  const touchEnd = (event: TouchEvent) => end(event.timeStamp)

  // A narrow window on a computer has the bar too.
  const mouseDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || event.button !== 0 || !on()) return
    event.preventDefault()
    grabber.setPointerCapture(event.pointerId)
    begin(event.clientX, event.clientY, event.timeStamp)
    dragging = true
  }
  const mouseMove = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' && dragging) move(event.clientY, event.timeStamp)
  }
  const mouseUp = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') end(event.timeStamp)
  }

  sheet.addEventListener('touchstart', touchStart, { passive: true })
  sheet.addEventListener('touchmove', touchMove, { passive: false })
  sheet.addEventListener('touchend', touchEnd)
  sheet.addEventListener('touchcancel', touchEnd)
  grabber.addEventListener('pointerdown', mouseDown)
  grabber.addEventListener('pointermove', mouseMove)
  grabber.addEventListener('pointerup', mouseUp)
  grabber.addEventListener('pointercancel', mouseUp)
  return () => {
    settling?.cancel()
    sheet.removeEventListener('touchstart', touchStart)
    sheet.removeEventListener('touchmove', touchMove)
    sheet.removeEventListener('touchend', touchEnd)
    sheet.removeEventListener('touchcancel', touchEnd)
    grabber.removeEventListener('pointerdown', mouseDown)
    grabber.removeEventListener('pointermove', mouseMove)
    grabber.removeEventListener('pointerup', mouseUp)
    grabber.removeEventListener('pointercancel', mouseUp)
  }
}
