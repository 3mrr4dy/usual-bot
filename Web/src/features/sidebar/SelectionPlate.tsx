/**
 * The filled shape behind the open chat, which slides there from the chat open before. Each selected
 * chat draws its own, so it's right however the list moves; only the slide is measured.
 */
import { useLayoutEffect, useRef } from 'react'
import { settleEasing } from '@/features/sidebar/Snapshot'
import { prefersStillness } from '@/lib/motion'

/** Behind every chat's words, not just its own: the list is the stacking context (`isolate`). */
export function SelectionPlate({ className }: { className: string }) {
  return <span data-selection-plate="" aria-hidden="true" className={`pointer-events-none absolute top-0 left-0 -z-10 size-full bg-selection ${className}`} />
}

export function useSlidingSelection(list: HTMLElement | null, selected: string | null) {
  const last = useRef(selected)
  // Where the plate is on its way from, for a chat picked before it got there.
  const slide = useRef<{ motion: Animation; x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const previous = last.current
    last.current = selected
    if (!list || !selected || !previous || previous === selected) return
    if (prefersStillness()) return
    const find = (id: string) => list.querySelector<HTMLElement>(`[data-contact-id="${CSS.escape(id)}"]`)
    const from = find(previous)?.getBoundingClientRect()
    const plate = find(selected)?.querySelector<HTMLElement>('[data-selection-plate]')
    if (!from || !plate) return
    const to = plate.getBoundingClientRect()
    const going = slide.current?.motion.playState === 'running' ? slide.current : null
    const left = going ? 1 - (going.motion.effect?.getComputedTiming().progress ?? 1) : 0
    const x = from.left - to.left + (going?.x ?? 0) * left
    const y = from.top - to.top + (going?.y ?? 0) * left
    const motion = plate.animate(
      [
        { transform: `translate(${x}px, ${y}px)`, width: `${from.width}px`, height: `${from.height}px` },
        { transform: 'none', width: `${to.width}px`, height: `${to.height}px` }
      ],
      { duration: 220, easing: settleEasing }
    )
    slide.current = { motion, x, y }
  }, [list, selected])
}
