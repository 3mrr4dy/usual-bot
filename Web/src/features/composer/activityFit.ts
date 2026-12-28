/**
 * How the row above the message box fits its width: every chip whole; then the last ones drop their
 * words and keep icon and number; then the last ones go behind "+N". What blocks you (`line`) takes
 * its room first.
 */
export interface ChipWidths {
  full: number
  compact: number
}

export interface RowFit {
  /** Chips from this index on show without their words. */
  compactFrom: number
  /** How many chips show; the rest are behind "+N". */
  shown: number
}

export function fitRow({ room, gap, more, line, chips }: { room: number; gap: number; more: number; line: number; chips: readonly ChipWidths[] }): RowFit {
  const count = chips.length
  const all: RowFit = { compactFrom: count, shown: count }
  // Not laid out yet, or nothing to fit.
  if (room <= 0 || count === 0) return all
  // The line gives way only to the least that can stand beside it.
  const least = Math.min(more, count === 1 ? chips[0]!.compact : more)
  const left = line > 0 ? room - Math.min(line, room - gap - least) - gap : room
  const width = (compactFrom: number, shown: number) =>
    chips.slice(0, shown).reduce((sum, chip, index) => sum + (index < compactFrom ? chip.full : chip.compact) + (index > 0 ? gap : 0), 0)
  for (let compactFrom = count; compactFrom >= 0; compactFrom--) {
    if (width(compactFrom, count) <= left) return { compactFrom, shown: count }
  }
  for (let shown = count - 1; shown > 0; shown--) {
    if (width(0, shown) + gap + more <= left) return { compactFrom: 0, shown }
  }
  return { compactFrom: 0, shown: 0 }
}
