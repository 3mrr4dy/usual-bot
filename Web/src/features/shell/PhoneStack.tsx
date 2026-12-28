/**
 * The narrow page's stack, as iPhone's: the chat list, and a chat or the routines pushed over it.
 * Covered, the list keeps its search and scroll but nothing in it listens to the model
 * (`Activity`); it's live again as soon as a push, Back or a swipe shows some of it.
 */
import { Activity, type ReactNode } from 'react'
import { pushSlide, useSlide } from '@/features/shell/slide'
import { SwipeBackEdge } from '@/features/shell/SwipeBackEdge'

export function PhoneStack({ open, list, render, onBack }: { open: string | null; list: ReactNode; /** The page for a key; null when it can't be drawn anymore. */ render: (key: string) => ReactNode; onBack: () => void }) {
  const slide = useSlide(open, pushSlide, { slidesBetween: true, onBack })
  const page = slide.shown === null ? null : render(slide.shown)
  return (
    <div className="relative h-full w-full overflow-clip bg-window">
      <div ref={slide.under} className="absolute inset-0" inert={open !== null} aria-hidden={open !== null || undefined}>
        <Activity mode={slide.covers ? 'hidden' : 'visible'}>{list}</Activity>
      </div>
      {page && (
        <div key={slide.shown} ref={slide.page} className="pushed-page absolute inset-0 flex" inert={slide.leaving} aria-hidden={slide.leaving || undefined}>
          {page}
          <SwipeBackEdge swipe={slide.swipe} />
        </div>
      )}
    </div>
  )
}
