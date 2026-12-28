/**
 * The geometry of a Bot's glyph: one flat, soft-edged form with two slanted eyes, free-standing on
 * whatever is behind it. Each outline is a circle bent by a few cosine waves, so every form shares
 * the same smooth, cornerless line. The main Bot's plump round form is its own; the others take
 * theirs from their ID, so a Bot looks the same everywhere.
 */
import { agentTint, fnv1a, mainBotColor } from '@/components/avatar/avatarStyle'

export const GLYPH_BOX = 48
/** How far an outline reaches from the centre: the box, less a hair for smooth edges. */
const REACH = 23
const SAMPLES = 72
/** The main Bot's colour. */
const PERSIMMON = `#${mainBotColor.toString(16)}`

/** One wave around the outline: how many bumps, how tall against the radius, and where they start, in degrees. */
type Wave = [bumps: number, height: number, turn: number]

interface Form {
  waves: Wave[]
  /** Degrees the whole form and its face lean. */
  lean: number
  /** Where the face sits, off the centre. */
  face: [x: number, y: number]
}

const mainForm: Form = { waves: [[2, 0.018, 0], [4, 0.012, 45]], lean: -14, face: [4.2, -4.6] }

const forms = {
  hexagon: { waves: [[6, 0.029, 30]], lean: -12, face: [1.2, -1.6] },
  squircle: { waves: [[4, 0.066, 45]], lean: -10, face: [1.4, -2] },
  clover: { waves: [[4, 0.095, 0]], lean: -14, face: [0.8, -1.2] },
  cookie: { waves: [[8, 0.032, 0]], lean: -8, face: [1.2, -1.6] },
  drop: { waves: [[1, 0.09, -90], [2, 0.05, 90], [3, 0.055, -90]], lean: 10, face: [0.4, 2.4] },
  blossom: { waves: [[5, 0.066, -90]], lean: -12, face: [0.8, -0.8] },
  pebble: { waves: [[2, 0.1, 0], [3, 0.035, 20]], lean: -14, face: [1.2, -1.2] }
} satisfies Record<string, Form>

export type GlyphForm = 'main' | keyof typeof forms
const formNames = Object.keys(forms) as (keyof typeof forms)[]

const radians = (degrees: number) => (degrees * Math.PI) / 180

/** The form's outline as a closed path of cubic curves, leaned, centred and scaled to fill the box. */
function outline({ waves, lean }: Form): string {
  const points = Array.from({ length: SAMPLES }, (_, index) => {
    const angle = (index / SAMPLES) * 2 * Math.PI
    const radius = waves.reduce((sum, [bumps, height, turn]) => sum + height * Math.cos(bumps * (angle - radians(turn))), 1)
    return [radius * Math.cos(angle + radians(lean)), radius * Math.sin(angle + radians(lean))]
  })
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const scale = (2 * REACH) / Math.max(right - left, bottom - top)
  const placed = points.map(([x, y]) => [(x - (left + right) / 2) * scale + GLYPH_BOX / 2, (y - (top + bottom) / 2) * scale + GLYPH_BOX / 2])
  const at = (index: number) => placed[(index + SAMPLES) % SAMPLES]
  const pair = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`
  // Catmull-Rom through the samples, as cubic curves.
  const curves = placed.map(([x, y], index) => {
    const [before, next, after] = [at(index - 1), at(index + 1), at(index + 2)]
    return `C${pair(x + (next[0] - before[0]) / 6, y + (next[1] - before[1]) / 6)} ${pair(next[0] - (after[0] - x) / 6, next[1] - (after[1] - y) / 6)} ${pair(next[0], next[1])}`
  })
  return `M${pair(placed[0][0], placed[0][1])}${curves.join('')}Z`
}

const drawn = Object.fromEntries(
  Object.entries<Form>({ main: mainForm, ...forms }).map(([name, form]) => [name, { path: outline(form), lean: form.lean, face: form.face }])
) as Record<GlyphForm, { path: string; lean: number; face: [number, number] }>

/** Dark eyes, or pale ones on a colour too dark to show them. */
function eyeColor(red: number, green: number, blue: number): string {
  return 0.299 * red + 0.587 * green + 0.114 * blue < 0.3 ? '#fff8f0' : '#21130d'
}

export interface BotGlyphStyle {
  form: GlyphForm
  path: string
  lean: number
  face: [x: number, y: number]
  body: string
  eyes: string
}

export function botGlyph(id: string, tint: string | undefined, main: boolean): BotGlyphStyle {
  if (main) return { form: 'main', ...drawn.main, body: PERSIMMON, eyes: eyeColor(1, 0.42, 0.17) }
  const form = formNames[(fnv1a(id) >>> 16) % formNames.length]
  const body = agentTint(id, tint)
  const [red, green, blue] = (body.match(/\d+/g) ?? []).map((channel) => Number(channel) / 255)
  return { form, ...drawn[form], body, eyes: eyeColor(red, green, blue) }
}
