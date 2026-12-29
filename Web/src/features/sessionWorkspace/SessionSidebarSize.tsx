/** The Sessions list's own width and collapsed state on a wide page, kept in this browser apart from the Bots'. */
import { type KeyboardEvent, type PointerEvent, useCallback, useRef, useState } from 'react'
import { chatMinWidth, dragged, maxWidth, minListWidth, railWidth } from '@/features/sidebar/sidebarWidth'
import { useWindowWidth } from '@/features/sidebar/useSidebarSize'
import { local } from '@/lib/storage'
import { cn } from '@/lib/utils'

const key = 'sessionSidebar'
/** Room for the switch, the profile button and New session in words. */
const usualWidth = 300
const keyStep = 20

interface Kept {
  width: number
  collapsed: boolean
}

function kept(): Kept {
  const stored = local.getJSON<Partial<Kept> | null>(key, null)
  const width = Number(stored?.width)
  return { width: width >= minListWidth ? Math.min(width, maxWidth) : usualWidth, collapsed: stored?.collapsed === true }
}

export function useSessionSidebarSize() {
  const room = useWindowWidth()
  const [stored, setStored] = useState(kept)
  const [dragging, setDragging] = useState<number | null>(null)
  const change = useCallback((next: Kept) => {
    local.setJSON(key, next)
    setStored(next)
  }, [])
  // A narrower window borrows from the list before the chat, and gives it back: your own width is kept.
  const most = room ? Math.max(minListWidth, Math.min(maxWidth, room - chatMinWidth)) : maxWidth
  const width = Math.min(dragging ?? (stored.collapsed ? railWidth : stored.width), most)
  return {
    width,
    most,
    isRail: width < minListWidth,
    drag: setDragging,
    settle: (next: number) => change(next < minListWidth ? { ...stored, collapsed: true } : { width: Math.round(Math.min(next, most)), collapsed: false }),
    toggle: () => change({ ...stored, collapsed: !stored.collapsed })
  }
}

type SessionSidebarSize = ReturnType<typeof useSessionSidebarSize>

/** Drag the edge or use the arrow keys; past the narrowest list it collapses. A double click goes between the two. */
export function SessionResizeEdge({ size, onToggle }: { size: SessionSidebarSize; onToggle: () => void }) {
  const from = useRef<{ x: number; width: number; outward: number; at: number | null } | null>(null)
  const [held, setHeld] = useState(false)
  // Right to left, the list is on the right and its edge goes left to widen it.
  const outward = (element: Element) => (getComputedStyle(element).direction === 'rtl' ? -1 : 1)
  const end = () => {
    const at = from.current?.at
    from.current = null
    setHeld(false)
    size.drag(null)
    if (at != null) size.settle(at)
  }
  const step = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!by || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    const wider = by * outward(event.currentTarget) > 0
    if (size.isRail) {
      if (wider) size.settle(minListWidth)
    } else size.settle(size.width + (wider ? keyStep : -keyStep))
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Sessions sidebar width"
      aria-valuemin={railWidth}
      aria-valuemax={size.most}
      aria-valuenow={Math.round(size.width)}
      tabIndex={0}
      className={cn('absolute inset-y-0 -end-1 z-10 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:end-[3px] after:w-[2px] after:bg-ink/25 after:opacity-0 after:transition-opacity after:duration-150 hover:after:opacity-100 focus-visible:after:bg-ring focus-visible:after:opacity-100', held && 'after:opacity-100')}
      onKeyDown={step}
      onDoubleClick={onToggle}
      onPointerDown={(event: PointerEvent) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        from.current = { x: event.clientX, width: size.width, outward: outward(event.currentTarget), at: null }
        setHeld(true)
      }}
      onPointerMove={(event: PointerEvent) => {
        const start = from.current
        if (!start) return
        const by = (event.clientX - start.x) * start.outward
        // A click on the edge changes nothing.
        if (start.at === null && Math.abs(by) < 3) return
        start.at = dragged(start.width, by)
        size.drag(start.at)
      }}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}
