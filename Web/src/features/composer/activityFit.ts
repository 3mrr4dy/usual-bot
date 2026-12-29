/**
 * How what's above the message box fits, so the box and the conversation keep their room. Down the
 * page (`planStack`): each thing has a strip of its own; when they'd take too much, a list in one
 * closes to a line first, then the least pressing become chips in one row. Across it (`fitRow`):
 * chips drop their words from the end, then the last ones go behind "+N".
 */
export interface StackPlan {
  /** How many of the most pressing have a strip; the rest are chips in one row. */
  shown: number
  /** Whether a list, such as the queue, shows its rows. */
  expanded: boolean
}

/** More strips than this read as a page of their own. */
const mostStrips = 4

/** `items` by what presses most, each with how tall it is with its list open, if it has one. `row`: the chips are there anyway. No `room` yet: only `mostStrips` holds. */
export function planStack({ room, strip, chips, gap, row = false, items }: { room: number; strip: number; chips: number; gap: number; row?: boolean; items: readonly { open?: number }[] }): StackPlan {
  const count = items.length
  const space = room > 0 ? room : Infinity
  for (let shown = Math.min(count, mostStrips); shown > 0; shown--) {
    const strips = items.slice(0, shown)
    const rest = (shown - 1) * gap + (row || shown < count ? chips + gap : 0)
    if (strips.reduce((sum, item) => sum + (item.open ?? strip), rest) <= space) return { shown, expanded: true }
    if (shown * strip + rest <= space) return { shown, expanded: false }
  }
  // One thing alone is a strip however little room there is.
  return { shown: count === 1 ? 1 : 0, expanded: false }
}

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

export function fitRow({ room, gap, more, chips }: { room: number; gap: number; more: number; chips: readonly ChipWidths[] }): RowFit {
  const count = chips.length
  // Not laid out yet, or nothing to fit.
  if (room <= 0 || count === 0) return { compactFrom: count, shown: count }
  const width = (compactFrom: number, shown: number) =>
    chips.slice(0, shown).reduce((sum, chip, index) => sum + (index < compactFrom ? chip.full : chip.compact) + (index > 0 ? gap : 0), 0)
  for (let compactFrom = count; compactFrom >= 0; compactFrom--) {
    if (width(compactFrom, count) <= room) return { compactFrom, shown: count }
  }
  for (let shown = count - 1; shown > 0; shown--) {
    if (width(0, shown) + gap + more <= room) return { compactFrom: 0, shown }
  }
  return { compactFrom: 0, shown: 0 }
}
