/**
 * How the picture viewer comes and goes: the picture grows out of the tile it was opened from and
 * goes back into the tile of the one showing, if that's on screen; otherwise it fades. The tile is
 * empty meanwhile, so there's one picture, not two. Only `transform`, `opacity` and the tile's crop
 * move, and a drag down to close carries on from where the finger left it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useReducedMotion } from '@/features/shell/navigation'

const settle = 'cubic-bezier(0.16, 1, 0.3, 1)'
const arriveFor = 240
const leaveFor = 180

/** The conversation's tile for `path`, if you can see any of it. */
export function tileShowing(path: string): HTMLElement | null {
  const tiles = [...document.querySelectorAll<HTMLElement>('[data-picture]')].filter((tile) => tile.dataset.picture === path)
  return tiles.reverse().find(isOnScreen) ?? null
}

function isOnScreen(tile: HTMLElement): boolean {
  const { top, bottom, left, right, width } = tile.getBoundingClientRect()
  return width > 0 && bottom > 48 && top < window.innerHeight - 48 && right > 0 && left < window.innerWidth
}

/** Where the picture has to be, and how it's cropped, to lie exactly over `tile`. */
export function flightTo(picture: DOMRect, tile: DOMRect): { transform: string; clipPath: string } {
  // The tile's picture fills it, so the larger scale is the one it's drawn at.
  const scale = Math.max(tile.width / picture.width, tile.height / picture.height)
  const cropX = Math.max(0, (picture.width - tile.width / scale) / 2)
  const cropY = Math.max(0, (picture.height - tile.height / scale) / 2)
  const x = tile.left + tile.width / 2 - (picture.left + picture.width / 2)
  const y = tile.top + tile.height / 2 - (picture.top + picture.height / 2)
  return { transform: `translate(${x}px, ${y}px) scale(${scale})`, clipPath: `inset(${cropY}px ${cropX}px round ${12 / scale}px)` }
}

export function usePictureFlight({ tileOf, isStart, close }: { tileOf: () => HTMLElement | null; isStart: boolean; close: () => void }) {
  const room = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const lifted = useRef<HTMLElement | null>(null)
  const leaving = useRef(false)
  const arrived = useRef(false)
  const late = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef({ tileOf, isStart, close })
  useLayoutEffect(() => {
    latest.current = { tileOf, isStart, close }
  })

  const lift = useCallback((tile: HTMLElement | null) => {
    if (lifted.current !== tile) lifted.current?.removeAttribute('data-lifted')
    tile?.setAttribute('data-lifted', '')
    lifted.current = tile
  }, [])
  useEffect(
    () => () => {
      lift(null)
      clearTimeout(late.current)
    },
    [lift]
  )

  const parts = (selector: string) => [...(room.current?.querySelectorAll<HTMLElement>(selector) ?? [])]

  /** The picture is drawn: the first one comes out of its tile. */
  const arrive = useCallback(
    (image: HTMLElement) => {
      if (arrived.current || !latest.current.isStart) {
        // Moved on to another: its tile is empty now, not the first's.
        if (!leaving.current) lift(latest.current.tileOf())
        return
      }
      arrived.current = true
      const tile = latest.current.tileOf()
      lift(tile)
      if (reduced || !tile) return
      image.animate([flightTo(image.getBoundingClientRect(), tile.getBoundingClientRect()), { transform: 'none', clipPath: 'inset(0px 0px round 0px)' }], { duration: arriveFor, easing: settle })
    },
    [lift, reduced]
  )

  const leave = useCallback(() => {
    if (leaving.current) return
    leaving.current = true
    const image = stage.current?.querySelector<HTMLElement>('img') ?? null
    const tile = latest.current.tileOf()
    if (reduced || !room.current) {
      latest.current.close()
      return
    }
    const timing = { duration: leaveFor, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' } as const
    for (const part of parts('.picture-dark, .picture-tools')) part.animate([{ opacity: getComputedStyle(part).opacity }, { opacity: 0 }], timing)
    const going = image ?? stage.current
    if (!going) {
      latest.current.close()
      return
    }
    const now = getComputedStyle(going).transform
    let last: Keyframe
    if (image && tile && isOnScreen(tile)) {
      lift(tile)
      // Measured without what a zoom or a drag did to it, which the flight starts from.
      going.style.transition = 'none'
      const held = going.style.transform
      going.style.transform = 'none'
      last = flightTo(going.getBoundingClientRect(), tile.getBoundingClientRect())
      going.style.transform = held
    } else last = { opacity: 0, transform: now === 'none' ? 'scale(0.96)' : `${now} scale(0.96)` }
    const flight = going.animate([{ transform: now, opacity: 1, clipPath: 'inset(0px 0px round 0px)' }, last], timing)
    const finish = () => {
      clearTimeout(late.current)
      latest.current.close()
    }
    flight.onfinish = finish
    // An animation that's never drawn (a hidden tab) mustn't keep the viewer open.
    late.current = setTimeout(finish, leaveFor + 120)
  }, [lift, reduced])

  /** A finger drags the picture down: the room lightens with it, 0 to 1. */
  const follow = useCallback((share: number) => {
    for (const part of parts('.picture-dark')) part.style.opacity = share > 0 ? String(1 - share * 0.7) : ''
    for (const part of parts('.picture-tools')) part.style.opacity = share > 0 ? String(Math.max(0, 1 - share * 3)) : ''
  }, [])

  return { room, stage, arrive, leave, follow }
}
