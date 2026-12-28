/**
 * The strip at a phone page's leading edge that a finger drags to go back, as iPhone's does. Only
 * the edge, below the bar and above the composer, so swipes and scrolling in the page (tables, code,
 * the terminal) and its buttons stay theirs. A mouse and a screen reader have the Back button.
 */
import { useEffect, useRef } from 'react'
import type { SwipeBack } from '@/features/shell/slide'

export function SwipeBackEdge({ swipe }: { swipe: SwipeBack }) {
  const strip = useRef<HTMLDivElement>(null)
  const finger = useRef<{ id: number; from: number; x: number; time: number; speed: number } | null>(null)

  // Safari's own swipe back would slide the page a second time. React listens passively, so by hand.
  useEffect(() => {
    const element = strip.current
    const keep = (event: TouchEvent) => event.cancelable && event.preventDefault()
    element?.addEventListener('touchstart', keep, { passive: false })
    return () => element?.removeEventListener('touchstart', keep)
  }, [])

  const end = (id: number, cancelled: boolean, time: number) => {
    const held = finger.current
    if (held?.id !== id) return
    finger.current = null
    // Held still before letting go isn't a flick.
    swipe.end(cancelled ? -1 : time - held.time > 80 ? 0 : held.speed)
  }

  return (
    <div
      ref={strip}
      aria-hidden="true"
      className="swipe-back-edge absolute top-[60px] bottom-[120px] left-0 z-10 w-4 touch-none"
      onPointerDown={(event) => {
        if (event.pointerType !== 'touch' || finger.current) return
        event.currentTarget.setPointerCapture(event.pointerId)
        finger.current = { id: event.pointerId, from: event.clientX, x: event.clientX, time: event.timeStamp, speed: 0 }
        swipe.start()
      }}
      onPointerMove={(event) => {
        const held = finger.current
        if (held?.id !== event.pointerId) return
        const elapsed = event.timeStamp - held.time
        if (elapsed > 0) held.speed = (event.clientX - held.x) / elapsed
        held.x = event.clientX
        held.time = event.timeStamp
        swipe.move(event.clientX - held.from)
      }}
      onPointerUp={(event) => end(event.pointerId, false, event.timeStamp)}
      onPointerCancel={(event) => end(event.pointerId, true, event.timeStamp)}
    />
  )
}
