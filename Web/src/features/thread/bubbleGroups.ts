/** Which messages of one author stand together as a group, and the corners where they meet. */
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isToolActivity } from '@/features/thread/transcriptRows'

export interface BubbleJoins {
  above: boolean
  below: boolean
}

/**
 * Whether a message joins those either side of it: yours with yours, a reply with a reply. A date
 * or the NEW line above a message parts it from the one before, as the line of a turn's work does; a
 * hidden tool line doesn't.
 */
export function bubbleJoins(items: readonly TranscriptItem[], index: number, { dates, newLine, showingTools, folded, worksAt }: { dates: ReadonlyMap<number, string>; newLine: number | null; showingTools: boolean; folded?: ReadonlySet<number>; worksAt?: ReadonlySet<number> }): BubbleJoins {
  const item = items[index]
  const kind = item?.content.kind
  if (kind !== 'user' && kind !== 'assistant') return { above: false, below: false }
  const shown = (at: number) => !folded?.has(at) && (showingTools || !isToolActivity(items[at]))
  const parted = (at: number) => dates.has(items[at].id) || newLine === items[at].id || worksAt?.has(at) === true
  // Loops, not slices: this runs for every row with each word of a reply.
  let before = index - 1
  while (before >= 0 && !shown(before)) before--
  let after = index + 1
  while (after < items.length && !shown(after)) after++
  return {
    above: items[before]?.content.kind === kind && !parted(index),
    below: items[after]?.content.kind === kind && !parted(after)
  }
}

/** A bubble's corners: tight where it meets its neighbour, on the side it sits on. Physical sides, as bubbles keep theirs in Arabic too. */
export function bubbleCorners(side: 'left' | 'right', { above, below }: BubbleJoins): string {
  const full = side === 'left' ? 'var(--radius-bubble)' : 'var(--radius-bubble-mine)'
  const top = above ? 'var(--radius-bubble-joined)' : full
  const bottom = below ? 'var(--radius-bubble-joined)' : full
  return side === 'left' ? `${top} ${full} ${full} ${bottom}` : `${full} ${top} ${bottom} ${full}`
}
