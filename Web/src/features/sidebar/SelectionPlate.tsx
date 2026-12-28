/**
 * The filled shape behind the open chat, which slides there from the chat open before. Each selected
 * chat draws its own, so it's right however the list moves; only the slide is measured.
 */
import { useLayoutEffect, useRef } from 'react'

/** Behind every chat's words, not just its own: the list is the stacking context (`isolate`). */
export function SelectionPlate({ className }: { className: string }) {
  return <span data-selection-plate="" aria-hidden="true" className={`pointer-events-none absolute top-0 left-0 -z-10 size-full bg-selection ${className}`} />
}

export function useSlidingSelection(list: HTMLElement | null, selected: string | null) {
  const last = useRef(selected)
  useLayoutEffect(() => {
    const previous = last.current
    last.current = selected
    if (!list || !selected || !previous || previous === selected) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const find = (id: string) => list.querySelector<HTMLElement>(`[data-contact-id="${CSS.escape(id)}"]`)
    const from = find(previous)?.getBoundingClientRect()
    const plate = find(selected)?.querySelector<HTMLElement>('[data-selection-plate]')
    if (!from || !plate) return
    const to = plate.getBoundingClientRect()
    plate.animate(
      [
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`, width: `${from.width}px`, height: `${from.height}px` },
        { transform: 'none', width: `${to.width}px`, height: `${to.height}px` }
      ],
      { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    )
  }, [list, selected])
}
