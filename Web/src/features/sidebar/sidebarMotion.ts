/**
 * How the sidebar moves. Between the list and the rail every chat's picture travels from one place
 * to the other while the edge slides and the words fade; a chat that changes place in the list (a new
 * message, a pin, a fold) glides there. Interrupted, each starts from where things are.
 */
import { settleEasing } from '@/features/sidebar/Snapshot'
import { prefersStillness } from '@/lib/motion'

type Places = Map<string, DOMRect>

function places(root: HTMLElement | null, attribute: string): Places {
  const found: Places = new Map()
  for (const element of root?.querySelectorAll<HTMLElement>(`[${attribute}]`) ?? []) found.set(element.getAttribute(attribute) ?? '', element.getBoundingClientRect())
  return found
}

const isInSight = (rect: DOMRect) => rect.bottom > 0 && rect.top < window.innerHeight

export interface ModeBefore {
  width: number
  pictures: Places
}

export const takeMode = (aside: HTMLElement | null): ModeBefore => ({
  width: aside?.getBoundingClientRect().width ?? 0,
  pictures: places(aside, 'data-picture')
})

/** List to rail, or back. */
export function playMode(aside: HTMLElement | null, { width, pictures }: ModeBefore) {
  if (!aside || !width || prefersStillness()) return
  // To the width it has now, live: an edge still being dragged stays under the pointer.
  aside.animate([{ width: `${width}px` }, {}], { duration: 260, easing: settleEasing })
  const now = aside.getBoundingClientRect()
  for (const element of aside.querySelectorAll<HTMLElement>('[data-picture]')) {
    const from = pictures.get(element.dataset.picture ?? '')
    const to = element.getBoundingClientRect()
    if (!from || !to.width || (!isInSight(from) && !isInSight(to))) continue
    // From beyond the rail's edge it would only be cut off, so it fades in where it lands.
    const reachable = from.right <= now.right
    element.animate(
      reachable
        ? [{ transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` }, { transformOrigin: '0 0', transform: 'none' }]
        : [{ opacity: 0 }, { opacity: 1 }],
      { duration: 260, easing: settleEasing }
    )
  }
  for (const words of aside.querySelectorAll<HTMLElement>('[data-words], [data-selection-plate]')) words.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' })
}

export const takeOrder = (list: HTMLElement | null): Places => places(list, 'data-place')

/** The list in a new order: what was there glides to its new place, what wasn't fades in. */
export function playOrder(list: HTMLElement | null, before: Places) {
  if (!list || prefersStillness()) return
  for (const element of list.querySelectorAll<HTMLElement>('[data-place]')) {
    const from = before.get(element.dataset.place ?? '')
    const to = element.getBoundingClientRect()
    if (!isInSight(to) && !(from && isInSight(from))) continue
    if (!from) {
      element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' })
      continue
    }
    const [x, y] = [from.left - to.left, from.top - to.top]
    if (Math.abs(x) < 1 && Math.abs(y) < 1) continue
    element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 220, easing: settleEasing })
  }
}
