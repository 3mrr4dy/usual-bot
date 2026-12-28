/** Your own long message, faded after a dozen lines until Show more: a pasted page mustn't bury the reply under it. */
import { ChevronDown } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/** Twelve lines and a bit of the next, which says there's more. */
export const cutHeight = 276
/** Less than this hidden isn't worth a press. */
const spare = 66

export function LongWords({ children }: { children: ReactNode }) {
  const [whole, setWhole] = useState(false)
  const [isLong, setLong] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const words = useRef<HTMLDivElement>(null)
  // Measured as drawn, before it shows, and again as the window changes.
  useLayoutEffect(() => {
    const element = words.current
    if (!element) return
    const measure = () => setLong(element.offsetHeight > cutHeight + spare)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const cut = isLong && !whole
  const toggle = () => {
    setWhole(!whole)
    // Folded from its end, the message would be left above what you see.
    if (whole) requestAnimationFrame(() => box.current?.closest('.message-row')?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <>
      <div
        ref={box}
        className={cn(cut && 'long-words-cut')}
        style={cut ? { maxHeight: cutHeight } : undefined}
        // Tab reached a link in the part that's hidden.
        onFocus={(event) => {
          if (cut && box.current && event.target.getBoundingClientRect().bottom > box.current.getBoundingClientRect().bottom) setWhole(true)
        }}
      >
        <div ref={words} className="flex min-w-0 flex-col gap-1.5">
          {children}
        </div>
      </div>
      {isLong && (
        <button
          type="button"
          dir="ltr"
          aria-expanded={whole}
          onClick={toggle}
          className="relative -mx-1 flex min-h-6 cursor-pointer items-center gap-1 self-start rounded-md px-1 text-[13px] text-user-bubble-ink outline-none select-none hover:underline focus-visible:ring-[3px] focus-visible:ring-user-bubble-ink/60 pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-2.5"
        >
          {whole ? 'Show less' : 'Show more'}
          <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform duration-150 motion-reduce:transition-none', whole && 'rotate-180')} />
        </button>
      )}
    </>
  )
}
