/** Which messages of one author stand together as a group, and the corners where they meet. */
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isToolActivity } from '@/features/thread/transcriptRows'

export interface BubbleJoins {
  above: boolean
  below: boolean
}

/**
 * Whether a message joins those either side of it: yours with yours, a reply with a reply. A date
 * or the NEW line above a message parts it from the one before; a hidden tool line doesn't.
 */
export function bubbleJoins(items: readonly TranscriptItem[], index: number, { dates, newLine, showingTools }: { dates: ReadonlyMap<number, string>; newLine: number | null; showingTools: boolean }): BubbleJoins {
  const item = items[index]
  const kind = item?.content.kind
  if (kind !== 'user' && kind !== 'assistant') return { above: false, below: false }
  const shown = (other: TranscriptItem) => showingTools || !isToolActivity(other)
  const parted = (other: TranscriptItem) => dates.has(other.id) || newLine === other.id
  // Loops, not slices: this runs for every row with each word of a reply.
  let before = index - 1
  while (before >= 0 && !shown(items[before])) before--
  let after = index + 1
  while (after < items.length && !shown(items[after])) after++
  return {
    above: items[before]?.content.kind === kind && !parted(item),
    below: items[after]?.content.kind === kind && !parted(items[after])
  }
}

/** A bubble's corners: tight where it meets its neighbour, on the side it sits on. Physical sides, as bubbles keep theirs in Arabic too. */
export function bubbleCorners(side: 'left' | 'right', { above, below }: BubbleJoins): string {
  const full = side === 'left' ? 'var(--radius-bubble)' : 'var(--radius-bubble-mine)'
  const top = above ? 'var(--radius-bubble-joined)' : full
  const bottom = below ? 'var(--radius-bubble-joined)' : full
  return side === 'left' ? `${top} ${full} ${full} ${bottom}` : `${full} ${top} ${bottom} ${full}`
}
