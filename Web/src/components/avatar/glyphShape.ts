/**
 * The geometry of a Bot's glyph: one flat, rounded shape with two short slanted eyes set close
 * together and off centre, as if it's glancing at something. The shapes are plain on purpose
 * (a hexagon, an arch, a drop…), so Bots are told apart at 18 px. The main Bot is the round one; the
 * others take theirs from their ID, so a Bot looks the same everywhere.
 */
import { agentTint, fnv1a, mainBotColor } from '@/components/avatar/avatarStyle'

export const GLYPH_BOX = 48
/** How far an outline reaches from the centre: the box, less a hair for smooth edges. */
const REACH = 23.25

/** A corner of a shape: where it is, and how far round it's cut. */
type Corner = [x: number, y: number, radius: number]

interface Form {
  /** `null` for a circle. */
  corners: Corner[] | null
  /** Degrees the shape leans. */
  lean: number
  /** Where the middle of the face sits, off the centre. */
  face: [x: number, y: number]
}

const radians = (degrees: number) => (degrees * Math.PI) / 180

/** A regular shape standing on its base, its corners cut to `radius`. */
const regular = (sides: number, radius: number): Corner[] =>
  Array.from({ length: sides }, (_, index) => {
    const angle = radians(-90 + (index * 360) / sides)
    return [Math.cos(angle), Math.sin(angle), radius]
  })

/** A square, its corners cut from the top left, clockwise. */
const square = (radii: [number, number, number, number]): Corner[] => [
  [-1, -1, radii[0]],
  [1, -1, radii[1]],
  [1, 1, radii[2]],
  [-1, 1, radii[3]]
]

const forms = {
  circle: { corners: null, lean: 0, face: [4.2, -4] },
  hexagon: { corners: regular(6, 0.3), lean: 10, face: [3.6, -1.6] },
  square: { corners: square([0.54, 0.54, 0.54, 0.54]), lean: -9, face: [4, -3.4] },
  pentagon: { corners: regular(5, 0.34), lean: -7, face: [3, -1] },
  pick: { corners: regular(3, 0.27), lean: 176, face: [2.6, -5.4] },
  arch: { corners: square([1, 1, 0.38, 0.38]), lean: 0, face: [4, -2.6] },
  drop: { corners: square([1, 0.3, 1, 1]), lean: 0, face: [3, -2.4] }
} satisfies Record<string, Form>

export type GlyphForm = 'main' | keyof typeof forms
/** The shapes a Bot's face can have, in the order the picker shows them. */
export const formNames = Object.keys(forms) as (keyof typeof forms)[]

const pair = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`

/** The form's outline as a closed path of straight sides and round corners, leaned, centred and scaled to fill the box. */
function outline({ corners, lean }: Form): string {
  const middle = GLYPH_BOX / 2
  if (!corners) return `M${pair(middle - REACH, middle)}a${REACH} ${REACH} 0 1 1 ${2 * REACH} 0a${REACH} ${REACH} 0 1 1 ${-2 * REACH} 0Z`
  const [cos, sin] = [Math.cos(radians(lean)), Math.sin(radians(lean))]
  const points = corners.map(([x, y, radius]) => ({ x: x * cos - y * sin, y: x * sin + y * cos, radius }))
  const cuts = points.map((corner, index) => {
    const toward = (other: { x: number; y: number }) => {
      const length = Math.hypot(other.x - corner.x, other.y - corner.y)
      return { x: (other.x - corner.x) / length, y: (other.y - corner.y) / length }
    }
    const back = toward(points[(index + points.length - 1) % points.length])
    const on = toward(points[(index + 1) % points.length])
    const half = Math.acos(back.x * on.x + back.y * on.y) / 2
    const reach = corner.radius / Math.tan(half)
    const bisector = Math.hypot(back.x + on.x, back.y + on.y)
    const deep = corner.radius / Math.sin(half) / bisector
    return {
      radius: corner.radius,
      from: { x: corner.x + back.x * reach, y: corner.y + back.y * reach },
      to: { x: corner.x + on.x * reach, y: corner.y + on.y * reach },
      centre: { x: corner.x + (back.x + on.x) * deep, y: corner.y + (back.y + on.y) * deep }
    }
  })
  // Every corner is an arc and the sides join them, so the arcs' own reach is the shape's.
  const left = Math.min(...cuts.map(({ centre, radius }) => centre.x - radius))
  const right = Math.max(...cuts.map(({ centre, radius }) => centre.x + radius))
  const top = Math.min(...cuts.map(({ centre, radius }) => centre.y - radius))
  const bottom = Math.max(...cuts.map(({ centre, radius }) => centre.y + radius))
  const scale = (2 * REACH) / Math.max(right - left, bottom - top)
  const placed = (point: { x: number; y: number }) => pair((point.x - (left + right) / 2) * scale + middle, (point.y - (top + bottom) / 2) * scale + middle)
  return `${cuts
    .map(({ from, to, radius }, index) => {
      const round = (radius * scale).toFixed(2)
      return `${index ? 'L' : 'M'}${placed(from)}A${round} ${round} 0 0 1 ${placed(to)}`
    })
    .join('')}Z`
}

const main: Form = { corners: null, lean: 0, face: [4.6, -5.2] }
const drawn = Object.fromEntries(Object.entries<Form>({ main, ...forms }).map(([name, form]) => [name, { path: outline(form), face: form.face }])) as Record<
  GlyphForm,
  { path: string; face: [number, number] }
>

/** An eye's size and how far apart the two are, in the box's units. */
export interface GlyphEyes {
  width: number
  length: number
  apart: number
}

/** Bolder on a small glyph, where a true-to-scale eye would blur to a grey hair; finer on a large one. */
export function glyphEyes(size: number): GlyphEyes {
  if (size <= 20) return { width: 6.6, length: 14, apart: 14.4 }
  if (size <= 26) return { width: 6, length: 13.6, apart: 13.8 }
  if (size <= 40) return { width: 5.6, length: 13.2, apart: 13.2 }
  if (size <= 64) return { width: 5.2, length: 12.8, apart: 12.6 }
  return { width: 4.8, length: 12.4, apart: 12.2 }
}

/** Dark eyes, or pale ones on a colour too dark to show them. */
function eyeColor(red: number, green: number, blue: number): string {
  return 0.299 * red + 0.587 * green + 0.114 * blue < 0.3 ? '#fff8f0' : '#1b1411'
}

export interface BotGlyphStyle {
  form: GlyphForm
  path: string
  face: [x: number, y: number]
  body: string
  eyes: string
}

/** `shape` is the one chosen for the Bot; one this version doesn't draw falls back to its ID's. */
export function botGlyph(id: string, tint: string | undefined, main: boolean, shape?: string): BotGlyphStyle {
  if (main) return { form: 'main', ...drawn.main, body: `#${mainBotColor.toString(16)}`, eyes: eyeColor(1, 0.42, 0.17) }
  const form = formNames.find((name) => name === shape) ?? formNames[(fnv1a(id) >>> 24) % formNames.length]
  const body = agentTint(id, tint)
  const [red, green, blue] = (body.match(/\d+/g) ?? []).map((channel) => Number(channel) / 255)
  return { form, ...drawn[form], body, eyes: eyeColor(red, green, blue) }
}
