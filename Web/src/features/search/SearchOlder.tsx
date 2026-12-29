/**
 * Under a search's results: a quiet button that reads more of the chats it left out, then the older
 * messages of long ones, and stops.
 */
import { LoaderCircle } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { DeeperSearch } from '@/features/search/useDeeperSearch'
import { textButton } from '@/features/sessionWorkspace/sessionLook'
import { cn } from '@/lib/utils'
import { batchSize } from '@/model/search/searchHistory'

export function SearchOlder({ older, noun, className }: { older: DeeperSearch; noun: 'chat' | 'session'; className?: string }) {
  const { more, phase, reads, start, stop } = older
  const root = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  const reading = phase === 'reading'
  const offered = more > 0 || older.older > 0 || reading
  // The button goes with the last batch: the keyboard's place stays here.
  useLayoutEffect(() => {
    if (!offered && held.current) root.current?.focus({ preventScroll: true })
    if (!offered) held.current = false
  }, [offered])
  if (!offered && !phase) return null
  const next = Math.min(batchSize, more)
  const what = reads === 'messages' ? 'older messages' : `more ${noun}s`
  return (
    <div ref={root} tabIndex={-1} className={cn('flex flex-wrap items-center gap-x-2 text-[13px] text-secondary-ink outline-none', className)}>
      {reading && <LoaderCircle size={14} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />}
      <span role="status" className={reading || phase === 'failed' ? undefined : 'sr-only'}>
        {reading ? `Searching ${what}…` : phase === 'failed' ? 'Couldn’t keep searching.' : phase === 'done' ? `Searched ${what}.` : ''}
      </span>
      {offered && (
        // One button for both, so pressing it keeps the focus.
        <button type="button" onClick={reading ? stop : start} onFocus={() => (held.current = true)} onBlur={() => (held.current = false)} className={cn(textButton, 'text-start')}>
          {reading ? 'Stop' : phase === 'failed' ? 'Try again' : more === 0 ? 'Search older messages' : `Search ${next} more ${next === 1 ? noun : `${noun}s`}`}
        </button>
      )}
    </div>
  )
}
