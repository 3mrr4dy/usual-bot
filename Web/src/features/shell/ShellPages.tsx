/**
 * Where the list and the open page sit. On a wide page the sidebar is beside the chat; on a narrow
 * one it's iPhone's stack: the chat list, and a chat or the routines pushed over it. One tree for
 * both, so a window dragged past the phone's width keeps the same chat, its place and its draft.
 *
 * Covered on a phone, the list keeps its search and scroll but nothing in it listens to the model
 * (`Activity`); it's live again as soon as a push, Back or a swipe shows some of it.
 */
import { Activity, type ReactNode } from 'react'
import { pushSlide, useSlide } from '@/features/shell/slide'
import { SwipeBackEdge } from '@/features/shell/SwipeBackEdge'

export function ShellPages({
  isPhone,
  open,
  list,
  sidebar,
  sidebarWidth,
  render,
  empty,
  onBack
}: {
  isPhone: boolean
  open: string | null
  /** The phone's list. */
  list: () => ReactNode
  /** The wide page's. */
  sidebar: () => ReactNode
  sidebarWidth: number
  /** The page for a key; null when it can't be drawn anymore. */
  render: (key: string) => ReactNode
  /** A wide page with nothing open. */
  empty: ReactNode
  onBack: () => void
}) {
  const slide = useSlide(open, pushSlide, { slidesBetween: true, still: !isPhone, onBack })
  const page = slide.shown === null ? null : render(slide.shown)
  const covered = isPhone && open !== null
  return (
    <div className={isPhone ? 'relative h-full w-full overflow-clip bg-window' : 'flex h-full w-full overflow-clip bg-window'}>
      {/* The sidebar's room changes at once and its edge moves after, over the chat, which wraps its words once. */}
      <div ref={slide.under} className={isPhone ? 'absolute inset-0' : 'relative z-20 h-full shrink-0'} style={isPhone ? undefined : { width: sidebarWidth }} inert={covered} aria-hidden={covered || undefined}>
        {isPhone ? <Activity mode={slide.covers ? 'hidden' : 'visible'}>{list()}</Activity> : sidebar()}
      </div>
      {(page || !isPhone) && (
        <div ref={slide.page} className={isPhone ? 'pushed-page absolute inset-0 flex' : 'flex h-full min-w-0 flex-1'} inert={slide.leaving} aria-hidden={slide.leaving || undefined}>
          {page ?? empty}
          {isPhone && <SwipeBackEdge swipe={slide.swipe} />}
        </div>
      )}
    </div>
  )
}
