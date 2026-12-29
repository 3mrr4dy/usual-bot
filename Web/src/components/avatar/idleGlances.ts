import { prefersStillness } from '@/lib/motion'
/**
 * What an idle Bot's glyph does with itself: every so often one glyph on screen blinks or looks
 * aside, and the rest hold still. One timer for the page and one small animation at a time, so it
 * costs nothing in between. Nothing happens in a hidden tab or under Reduce Motion.
 */
const idle = new Set<SVGSVGElement>()
let timer: ReturnType<typeof setTimeout> | null = null

const shortest = 5_000
const longest = 11_000

/** Lets a glyph take its turn, until the function it returns is called. */
export function joinIdle(glyph: SVGSVGElement): () => void {
  idle.add(glyph)
  if (timer === null) schedule()
  return () => {
    idle.delete(glyph)
    if (idle.size || timer === null) return
    clearTimeout(timer)
    timer = null
  }
}

function schedule() {
  timer = setTimeout(
    () => {
      schedule()
      takeTurn()
    },
    shortest + Math.random() * (longest - shortest)
  )
}

function takeTurn() {
  if (document.hidden || prefersStillness()) return
  const onScreen = [...idle].filter((glyph) => {
    const { top, bottom, width } = glyph.getBoundingClientRect()
    return width > 0 && bottom > 0 && top < window.innerHeight
  })
  const glyph = onScreen[Math.floor(Math.random() * onScreen.length)]
  if (!glyph) return
  if (Math.random() < 0.65) blink(glyph)
  else glance(glyph)
}

function blink(glyph: SVGSVGElement) {
  for (const eye of glyph.querySelectorAll('.bot-glyph-eye')) {
    eye.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(0.12)' }, { transform: 'scaleY(1)' }], { duration: 190, easing: 'ease-in-out' })
  }
}

/** Looks the other way, stays a moment, and looks back. */
function glance(glyph: SVGSVGElement) {
  const away = { transform: 'translate(-7px, 1px)' }
  glyph
    .querySelector('.bot-glyph-gaze')
    ?.animate([{ transform: 'none', easing: 'cubic-bezier(0.25, 1, 0.5, 1)' }, { ...away, offset: 0.16 }, { ...away, offset: 0.8, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' }, { transform: 'none' }], {
      duration: 1_300
    })
}
