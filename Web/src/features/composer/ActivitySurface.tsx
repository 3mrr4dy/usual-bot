/** Where a chip's panel opens: a popover over the conversation, or on a phone a sheet from the bottom. Neither moves the chat or the box. */
import { type PointerEvent, type ReactNode, useMemo, useRef } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { ActivityClose } from '@/features/composer/ActivityPanel'

interface ActivitySurfaceProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  phone: boolean
  title: string
  /** A button. */
  trigger: ReactNode
  /** What it was about is gone, and its chip with it. */
  emptied?: boolean
  /** Takes the keyboard when the trigger can't, as it's going too. */
  onLost: () => void
  children: ReactNode
}

/** Reading a panel mustn't start on its Stop, Remove or Resume: the panel itself takes the focus. */
function focusPanel(event: Event) {
  event.preventDefault()
  if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true })
}

export function ActivitySurface({ open, onOpenChange, phone, title, trigger, emptied, onLost, children }: ActivitySurfaceProps) {
  const keepsFocus = useRef(true)
  const change = (next: boolean) => {
    if (next) keepsFocus.current = true
    onOpenChange(next)
  }
  const changeNow = useRef(change)
  changeNow.current = change
  const close = useMemo(
    () => (options?: { focus?: boolean }) => {
      keepsFocus.current = options?.focus !== false
      changeNow.current(false)
    },
    []
  )
  const onCloseAutoFocus = (event: Event) => {
    if (keepsFocus.current && !emptied) return
    event.preventDefault()
    if (keepsFocus.current) onLost()
  }
  const panel = <ActivityClose value={close}>{children}</ActivityClose>
  if (phone) {
    return (
      <Sheet open={open} onOpenChange={change}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          showGrabber={false}
          aria-describedby={undefined}
          onOpenAutoFocus={focusPanel}
          onCloseAutoFocus={onCloseAutoFocus}
          className="status-panel status-sheet max-h-[min(80dvh,var(--visible-height,100dvh))] gap-0 rounded-t-[22px] p-0 text-ink motion-reduce:animate-none"
        >
          <SheetTitle className="sr-only">{title}</SheetTitle>
          <Grip onClose={() => close()} />
          <div className="thin-scroll min-h-0 overflow-y-auto overscroll-contain pb-2 [&>*]:-mt-1">{panel}</div>
        </SheetContent>
      </Sheet>
    )
  }
  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        aria-label={title}
        side="top"
        align="start"
        sideOffset={8}
        collisionPadding={12}
        data-emptied={emptied || undefined}
        className="status-panel thin-scroll max-h-(--radix-popover-content-available-height) w-[min(400px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-[18px] bg-floating p-0 text-ink"
        onOpenAutoFocus={focusPanel}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {panel}
      </PopoverContent>
    </Popover>
  )
}

/** Pull down, or press, to put the sheet away. */
function Grip({ onClose }: { onClose: () => void }) {
  const pull = useRef<{ y: number; at: number; moved: boolean } | null>(null)
  const sheet = (event: PointerEvent<HTMLElement>) => event.currentTarget.closest<HTMLElement>('[data-slot=sheet-content]')
  const settle = (event: PointerEvent<HTMLElement>) => {
    const content = sheet(event)
    const from = content?.style.transform
    if (!content || !from) return
    content.style.transform = ''
    if (!reducesMotion()) content.animate?.([{ transform: from }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
  }
  return (
    <button
      type="button"
      aria-label="Close"
      className="status-grip"
      onPointerDown={(event) => {
        pull.current = { y: event.clientY, at: event.timeStamp, moved: false }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const start = pull.current
        const content = sheet(event)
        if (!start || !content) return
        const down = event.clientY - start.y
        if (Math.abs(down) > 4) start.moved = true
        if (start.moved) content.style.transform = `translateY(${Math.max(0, down)}px)`
      }}
      onPointerUp={(event) => {
        const start = pull.current
        if (!start?.moved) return
        const down = event.clientY - start.y
        const fast = down > 24 && down / Math.max(1, event.timeStamp - start.at) > 0.5
        if (down > 80 || fast) onClose()
        else settle(event)
      }}
      onPointerCancel={(event) => {
        settle(event)
        pull.current = null
      }}
      onClick={() => {
        // The click that ends a pull isn't a press.
        const moved = pull.current?.moved
        pull.current = null
        if (!moved) onClose()
      }}
    />
  )
}

export const reducesMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
