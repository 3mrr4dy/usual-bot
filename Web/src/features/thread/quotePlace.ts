/** Where Add to chat goes for a selection, inside the conversation's own box. */

export interface Box {
  top: number
  bottom: number
  left: number
  right: number
}

/** Between the button and the words. */
const gap = 5
/** And between it and the conversation's edges. */
const edge = 8
/** A finger's handles hang under the last line, and the phone's own Copy menu is over the first. */
const handleGap = 30

/**
 * Its top left corner, or `null` when the picked words are scrolled out of sight. With a pointer it
 * sits over the first line, or under the last when there's no room; by touch the other way round.
 * `lines` are the selection's rectangles, `view` is what you see of the conversation.
 */
export function quotePlace(lines: readonly Box[], view: Box, button: { width: number; height: number }, touch: boolean): { x: number; y: number } | null {
  const seen = lines.filter((line) => line.right > line.left && line.bottom > view.top && line.top < view.bottom)
  if (seen.length === 0) return null
  const first = seen.reduce((best, line) => (line.top < best.top ? line : best))
  const last = seen.reduce((best, line) => (line.bottom > best.bottom ? line : best))
  const over = first.top - gap - button.height
  const under = last.bottom + (touch ? handleGap : gap)
  const fitsOver = over >= view.top + edge
  const fitsUnder = under + button.height <= view.bottom - edge
  const isUnder = touch ? fitsUnder || !fitsOver : !fitsOver && fitsUnder
  // One line can be several rectangles, a run of Arabic and one of Latin say: centred on them all.
  const beside = isUnder ? last : first
  const row = seen.filter((line) => line.top < beside.bottom && line.bottom > beside.top)
  const middle = (Math.max(view.left, Math.min(...row.map((line) => line.left))) + Math.min(view.right, Math.max(...row.map((line) => line.right)))) / 2
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
  return {
    x: clamp(middle - button.width / 2, view.left + edge, view.right - edge - button.width),
    // Words taller than the screen leave no room either side: it stays over them, in sight.
    y: clamp(isUnder ? under : over, view.top + edge, view.bottom - edge - button.height)
  }
}
