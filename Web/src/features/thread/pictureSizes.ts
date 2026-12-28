/**
 * Pictures' and videos' own sizes, by file, so one shown again takes its place before it has
 * loaded and nothing under it moves. Kept in this browser between visits: the gateway doesn't say
 * a picture's size until it sends the picture.
 */
import { local } from '@/lib/storage'
import { GatewayStore } from '@/model/gateway/store'

export interface PictureSize {
  width: number
  height: number
}

const key = 'pictureSizes'
const limit = 400
let sizes: Map<string, [number, number]> | null = null
let saving: ReturnType<typeof setTimeout> | undefined

function kept(): Map<string, [number, number]> {
  if (!sizes) {
    const saved = local.getJSON<unknown>(key, [])
    sizes = new Map(Array.isArray(saved) ? (saved as [string, [number, number]][]).filter((entry) => Array.isArray(entry) && Array.isArray(entry[1])) : [])
  }
  return sizes
}

function save() {
  clearTimeout(saving)
  // Several pictures of a message load together: written once.
  saving = setTimeout(() => local.setJSON(key, [...kept()]), 300)
}

export function knownSize(file: string | null): PictureSize | null {
  const found = file === null ? undefined : kept().get(file)
  return found ? { width: found[0], height: found[1] } : null
}

export function keepSize(file: string | null, { width, height }: PictureSize) {
  if (file === null || !width || !height) return
  const all = kept()
  const known = all.get(file)
  if (known?.[0] === width && known[1] === height) return
  all.delete(file)
  all.set(file, [width, height])
  if (all.size > limit) all.delete(all.keys().next().value!)
  save()
}

GatewayStore.onWipe((gatewayId) => {
  const all = kept()
  for (const file of all.keys()) if (file.startsWith(`${gatewayId}\u0000`)) all.delete(file)
  clearTimeout(saving)
  local.setJSON(key, all.size > 0 ? [...all] : undefined)
})
