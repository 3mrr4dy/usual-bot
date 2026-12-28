/**
 * Port of UsualUI/SidePanel.swift: a panel at the chat's trailing edge, such as a Bot's profile or
 * a room's details. It slides in from the window's edge, has its own close button, and you drag its
 * leading edge to resize it. Its width is this browser's own, under `spec.key`.
 *
 * On a phone it's a page of its own over the chat, with Back, as iPhone pushes the profile.
 */
import { ChevronLeft, X } from 'lucide-react'
import { type ReactNode, useCallback, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { panelSlide, type Slide, type SlideKind, type SwipeBack } from '@/features/shell/slide'
import { SwipeBackEdge } from '@/features/shell/SwipeBackEdge'
import { cn } from '@/lib/utils'
import { local } from '@/lib/storage'
import { chatMinWidth, railWidth } from '@/features/sidebar/sidebarWidth'

export interface PanelSpec {
  /** Where this browser keeps its width. */
  key: string
  ideal: number
  min: number
  max: number
  closeTitle: string
}

export const profilePanel: PanelSpec = { key: 'profileWidth', ideal: 390, min: 390, max: 480, closeTitle: 'Close Profile' }
export const roomPanel: PanelSpec = { key: 'roomDetailsWidth', ideal: 300, min: 260, max: 400, closeTitle: 'Close Room Details' }

/** A width kept between the panel's least and most. */
export function clampedWidth(spec: PanelSpec, width: number): number {
  return Math.min(Math.max(width, spec.min), spec.max)
}

/** Over the chat, how much of it stays in sight to click back to. */
const overlayMargin = 48

/**
 * How a panel fits a window: beside the chat, no wider than leaves the chat its least width (the
 * sidebar has folded to the rail by then), or over the chat where even the panel's least doesn't fit.
 * From the window, not the chat's own width, so it doesn't change while the sidebar folds.
 */
export function panelFit(spec: PanelSpec, wanted: number, windowWidth: number): { over: boolean; width: number; max: number } {
  const whole = windowWidth - railWidth
  const over = whole - chatMinWidth < spec.min
  const max = Math.max(spec.min, Math.min(spec.max, whole - (over ? overlayMargin : chatMinWidth)))
  return { over, max, width: Math.min(clampedWidth(spec, wanted), max) }
}

/** Over the chat, which keeps its width, so nothing beside the panel moves. */
export const overlaySlide: SlideKind = { ...panelSlide, under: () => 0 }

export function storedPanelWidth(spec: PanelSpec): number {
  const value = Number(local.get(spec.key))
  return clampedWidth(spec, Number.isFinite(value) && value > 0 ? value : spec.ideal)
}

/** Each panel's width, as you left it; setting one keeps it. */
export function usePanelWidths(): { widthOf(spec: PanelSpec): number; setWidth(spec: PanelSpec, width: number): void } {
  const [widths, setWidths] = useState<Record<string, number>>({})
  const widthOf = useCallback((spec: PanelSpec) => widths[spec.key] ?? storedPanelWidth(spec), [widths])
  const setWidth = useCallback((spec: PanelSpec, width: number) => {
    const kept = clampedWidth(spec, width)
    local.set(spec.key, String(Math.round(kept)))
    setWidths((current) => ({ ...current, [spec.key]: kept }))
  }, [])
  return { widthOf, setWidth }
}

/** How far an arrow key moves the panel's edge. */
const keyStep = 16

/**
 * A wide page's panel beside the chat. Closing, it gives the chat its room at once and slides away
 * over it. `over`: there's no room beside the chat, so it lies over it, and a click outside or Esc
 * closes it. Leave 8 + 36 + 8 px at its top right for the close button.
 */
export function SidePanel({
  slide,
  spec,
  width,
  maxWidth,
  over,
  setWidth,
  label,
  onClose,
  children
}: {
  slide: Slide
  spec: PanelSpec
  width: number
  maxWidth: number
  over: boolean
  setWidth: (width: number) => void
  label: string
  onClose: () => void
  children: ReactNode
}) {
  const start = useRef<{ x: number; width: number } | null>(null)
  const resize = (next: number) => setWidth(Math.min(Math.max(next, spec.min), maxWidth))
  return (
    <>
      {over && <div aria-hidden="true" data-panel-backdrop="" className={cn('panel-backdrop absolute inset-0 z-10', slide.leaving && 'panel-backdrop-out')} onClick={onClose} />}
      <aside
        ref={slide.page}
        aria-label={label}
        tabIndex={-1}
        inert={slide.leaving}
        aria-hidden={slide.leaving || undefined}
        className={cn('z-10 h-full shrink-0 border-l border-border bg-window outline-none', slide.leaving || over ? 'absolute inset-y-0 right-0' : 'relative', over && 'shadow-float')}
        style={{ width }}
        onKeyDown={(event) => {
          // A menu or sheet opened from the panel takes its own Esc, as do the profile's pages.
          if (!over || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
          if (!event.currentTarget.contains(event.target as Node)) return
          event.preventDefault()
          onClose()
        }}
      >
        <div className="h-full overflow-x-hidden overflow-y-auto thin-scroll">{children}</div>
        <div className="absolute top-[9px] right-2 z-10">
          <IconButton label={spec.closeTitle} icon={X} onClick={onClose} />
        </div>
        {/* The line between the chat and the panel, and a strip over both sides of it to drag. */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Panel"
          aria-valuemin={spec.min}
          aria-valuemax={maxWidth}
          aria-valuenow={Math.round(width)}
          tabIndex={0}
          className="absolute top-0 bottom-0 -left-[5px] z-10 w-2 cursor-col-resize touch-none outline-none focus-visible:bg-ring/50"
          onKeyDown={(event) => {
            const next = { ArrowLeft: width + keyStep, ArrowRight: width - keyStep, Home: spec.min, End: maxWidth }[event.key]
            if (next === undefined || event.metaKey || event.ctrlKey || event.altKey) return
            event.preventDefault()
            resize(next)
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            start.current = { x: event.clientX, width }
          }}
          onPointerMove={(event) => {
            if (start.current) resize(start.current.width - (event.clientX - start.current.x))
          }}
          onPointerUp={() => (start.current = null)}
          onPointerCancel={() => (start.current = null)}
        />
      </aside>
    </>
  )
}

/**
 * A phone's pushed page: the panel's content under a bar with Back. `bare` leaves the bar to the
 * content, for one that has pages of its own (a Bot's profile), so the page shows one Back, not two.
 */
export function PhonePage({ slide, swipe, label, backLabel, onBack, bare = false, children }: { slide: Slide; swipe: SwipeBack | null; label: string; backLabel: string; onBack: () => void; bare?: boolean; children: ReactNode }) {
  return (
    <section ref={slide.page} aria-label={label} inert={slide.leaving} aria-hidden={slide.leaving || undefined} className="pushed-page absolute inset-0 z-20 flex flex-col bg-window">
      {!bare && (
        <header className="flex h-[60px] shrink-0 items-center px-3">
          <IconButton label={backLabel} icon={ChevronLeft} size={44} onClick={onBack} />
        </header>
      )}
      <div className={bare ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto thin-scroll'}>{children}</div>
      {swipe && <SwipeBackEdge swipe={swipe} />}
    </section>
  )
}
