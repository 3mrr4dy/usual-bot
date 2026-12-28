/**
 * The picture in the viewer, and what a pointer, a finger or a wheel does to it: a click or a
 * double tap, a pinch or ⌘-scroll zooms, a drag moves round a zoomed one, a click on the dark closes. On a
 * phone, swipe across to move and down to close.
 */
import { LoaderCircle } from 'lucide-react'
import { type CSSProperties, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { type ChatPicture, isZoomed, movedZoom, type PictureZoom, toggledZoom, zoomedTo } from '@/features/pictures/chatPictures'
import { useGatewayFile } from '@/features/thread/mediaSource'
import { cn } from '@/lib/utils'

/** How far down a finger goes to close, or how fast (px a ms). */
const closeDistance = 110
const flick = 0.5

interface StageProps {
  ref: Ref<HTMLDivElement>
  picture: ChatPicture
  /** The side it comes from: the next picture's or the last one's; 0 for the one opened. */
  direction: -1 | 0 | 1
  zoom: PictureZoom
  setZoom: (zoom: PictureZoom | ((current: PictureZoom) => PictureZoom)) => void
  onBlob: (blob: Blob | null) => void
  onDrawn: (image: HTMLElement) => void
  step: (by: -1 | 1) => void
  close: () => void
  /** The finger is this far, 0 to 1, into dragging it away. */
  follow: (share: number) => void
  label: string
}

export function PictureStage({ ref, picture, direction, zoom, setZoom, onBlob, onDrawn, step, close, follow, label }: StageProps) {
  const { phase, retry } = useGatewayFile(picture.path)
  const [brokenURL, setBrokenURL] = useState<string | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => stage.current!, [])
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  // A pinch holds the gesture until every finger is up, so the one lifted last doesn't drag.
  const gesture = useRef({ startX: 0, startY: 0, startedAt: 0, distance: null as number | null, pinch: 1, pinching: false, lastTap: 0, type: 'mouse', still: true })
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  const [pinch, setPinch] = useState(1)
  const moving = drag.x !== 0 || drag.y !== 0 || pinch !== 1
  const zoomed = isZoomed(zoom)

  useEffect(() => {
    onBlob(phase.kind === 'ready' ? phase.blob : null)
  }, [phase, onBlob])

  // ⌘-scroll or a trackpad pinch zooms; a zoomed picture scrolls round. Not passive, to keep the page still.
  useEffect(() => {
    const element = stage.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) setZoom((current) => zoomedTo(current, current.scale * Math.exp(-event.deltaY * 0.01)))
      else setZoom((current) => movedZoom(current, -event.deltaX, -event.deltaY, element.clientWidth, element.clientHeight))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [setZoom])

  const distance = () => {
    const [a, b] = [...pointers.current.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  const onPointerDown = (event: React.PointerEvent) => {
    if ((event.target as HTMLElement).closest('button')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    gesture.current.type = event.pointerType
    if (pointers.current.size === 2) {
      gesture.current.distance = distance()
      gesture.current.pinching = true
      setDrag({ x: 0, y: 0 })
      follow(0)
    } else if (pointers.current.size === 1) {
      gesture.current.startX = event.clientX
      gesture.current.startY = event.clientY
      gesture.current.startedAt = event.timeStamp
    }
  }

  const onPointerMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size === 2 && gesture.current.distance) {
      gesture.current.pinch = distance() / gesture.current.distance
      setPinch(gesture.current.pinch)
    } else if (pointers.current.size === 1 && !gesture.current.pinching) {
      const x = event.clientX - gesture.current.startX
      const y = event.clientY - gesture.current.startY
      setDrag({ x, y })
      if (!zoomed && event.pointerType !== 'mouse') follow(Math.abs(y) > Math.abs(x) ? Math.min(1, Math.max(0, y) / 320) : 0)
    }
  }

  const onPointerUp = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.delete(event.pointerId)
    const element = stage.current
    const cancelled = event.type === 'pointercancel'
    if (gesture.current.pinching) {
      const pinched = gesture.current.pinch
      if (pinched !== 1) setZoom((current) => zoomedTo(current, current.scale * pinched))
      gesture.current.pinch = 1
      gesture.current.distance = null
      setPinch(1)
      if (pointers.current.size === 0) gesture.current.pinching = false
      return
    }
    if (pointers.current.size > 0) return
    const moved = { x: event.clientX - gesture.current.startX, y: event.clientY - gesture.current.startY }
    const time = Math.max(1, event.timeStamp - gesture.current.startedAt)
    const across = Math.abs(moved.x) > Math.abs(moved.y)
    const still = Math.hypot(moved.x, moved.y) < 10
    gesture.current.still = still
    if (!zoomed && !cancelled && event.pointerType !== 'mouse' && !across && (moved.y > closeDistance || (moved.y > 30 && moved.y / time > flick))) {
      // It goes from where the finger let go.
      close()
      return
    }
    setDrag({ x: 0, y: 0 })
    follow(0)
    if (cancelled) return
    if (zoomed) {
      if (element) setZoom((current) => movedZoom(current, moved.x, moved.y, element.clientWidth, element.clientHeight))
    } else if (event.pointerType !== 'mouse' && across && (Math.abs(moved.x) > 60 || (Math.abs(moved.x) > 24 && Math.abs(moved.x) / time > flick))) step(moved.x < 0 ? 1 : -1)
    // A finger's double tap; a mouse's click is `onClick`.
    if (event.pointerType !== 'mouse' && still) {
      const now = event.timeStamp
      if (now - gesture.current.lastTap < 300) {
        setZoom(toggledZoom)
        gesture.current.lastTap = 0
      } else gesture.current.lastTap = now
    }
  }

  // A mouse's click; the second of a double click would only undo it. A finger's tap is above.
  const onClick = (event: React.MouseEvent) => {
    if (gesture.current.type !== 'mouse' || event.detail !== 1 || !gesture.current.still || (event.target as HTMLElement).closest('button')) return
    // The stage holds the pointer, so the event names it whatever is under the pointer.
    const box = stage.current?.querySelector('img')?.getBoundingClientRect()
    const onPicture = !!box && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
    if (onPicture) setZoom(toggledZoom)
    else close()
  }

  // Zoomed, a drag moves the picture; at full size a finger's drag follows across, or down to close.
  const byFinger = gesture.current.type !== 'mouse'
  const offset = zoomed ? { x: zoom.x + drag.x, y: zoom.y + drag.y } : !byFinger ? { x: 0, y: 0 } : Math.abs(drag.x) > Math.abs(drag.y) ? { x: drag.x, y: 0 } : { x: 0, y: Math.max(0, drag.y) }
  const shrink = zoomed || !byFinger ? 1 : 1 - Math.min(0.15, Math.max(0, offset.y) / 1600)
  const problem = phase.kind === 'failed' ? phase.message : phase.kind === 'ready' && phase.url === brokenURL ? 'This picture can’t be shown here. You can still download it.' : null

  return (
    <div
      ref={stage}
      className="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden px-[72px] pt-16 pb-8 select-none max-[699.98px]:p-0"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={onClick}
    >
      {problem !== null ? (
        <div className="picture-fade flex max-w-80 flex-col items-center gap-2.5 px-8 text-center text-[13px] text-white/80">
          <span role="alert">{problem}</span>
          <button type="button" onClick={retry} className="relative cursor-pointer rounded-full border border-white/30 px-3 py-1 text-[13px] text-white outline-none after:absolute after:-inset-2 hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-white/60">
            Try Again
          </button>
        </div>
      ) : phase.kind === 'ready' ? (
        <img
          src={phase.url}
          alt={label}
          draggable={false}
          onLoad={(event) => onDrawn(event.currentTarget)}
          onError={() => setBrokenURL(phase.url)}
          className={cn(
            'max-h-full max-w-full object-contain',
            !moving && 'transition-transform duration-200 ease-out motion-reduce:transition-none',
            direction !== 0 ? 'picture-step' : !phase.wasKept && 'picture-fade',
            zoomed ? (moving ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
          )}
          style={{ '--from': direction, transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom.scale * pinch * shrink})` } as CSSProperties}
        />
      ) : (
        <LoaderCircle className="size-5 animate-spin text-white/70" role="status" aria-label={`Getting ${picture.name}`} />
      )}
    </div>
  )
}
