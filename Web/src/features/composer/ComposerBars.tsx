/**
 * Port of UsualUI/Thread/ComposerBars.swift and ComposerFloor.swift: what goes between a
 * conversation and its message box. On the web it's a short stack of strips (`ActivityRow`), of
 * which the least pressing fold into one row of chips before they push the box off the screen.
 */
import type { ReactNode } from 'react'
import type { Chip } from '@/features/composer/activityChips'

/** What presses most, by kind: what waits on you, what went wrong, then work under way, and last the notices, which fold away first. */
const ranks: Record<string, number> = {
  computerAsk: 0,
  stopFailed: 1,
  connection: 2,
  queue: 3,
  paused: 4,
  sideQuestionAnswered: 5,
  goal: 6,
  backgroundTasks: 7,
  processes: 8,
  branches: 9,
  sideQuestions: 10,
  planLimit: 11,
  allowed: 12
}

export interface ComposerBar {
  /** Unique among the bars, for React. */
  key: string
  /** Its kind, which decides its place (`ranks`); a kind not listed goes last. */
  kind: string
  chip: Chip
  /** What its chip opens. */
  node: ReactNode
}

/** `bars` in their order, those with a line of their own first, and those of one rank as they came. */
export function orderedBars<Bar extends { kind: string; chip: Pick<Chip, 'line'> }>(bars: readonly Bar[]): Bar[] {
  const place = (bar: Bar) => (bar.chip.line ? 0 : 100) + (ranks[bar.kind] ?? 99)
  return bars.toSorted((lhs, rhs) => place(lhs) - place(rhs))
}

/** From the top down: what went wrong and the notices, then work under way, and the queue beside the box its messages came from. */
const heights = ['computerAsk', 'stopFailed', 'connection', 'planLimit', 'paused', 'allowed', 'sideQuestionAnswered', 'goal', 'backgroundTasks', 'processes', 'branches', 'sideQuestions']

/** The strips as they stand, whichever of them press most. */
export function stackedBars<Bar extends { kind: string }>(bars: readonly Bar[]): Bar[] {
  const place = (bar: Bar) => (bar.kind === 'queue' ? heights.length + 1 : (heights.indexOf(bar.kind) + 1 || heights.length + 1) - 1)
  return bars.toSorted((lhs, rhs) => place(lhs) - place(rhs))
}

/**
 * The room above the box (UsualUI/Thread/ThreadPane.swift, PR #178): in a wide window 28 px with
 * nothing over the box and 8 px over the strips, so the conversation stays as close to it as to the
 * box; 8 px on a phone.
 */
export function composerFrameRoom(phone: boolean): string {
  return phone ? 'pt-2' : 'pt-7 has-[[data-activity-row]]:pt-2'
}

/**
 * The pane's colour from the frame's top fading out over 24 px of the conversation's end, so the
 * chat fades out behind the strips and box rather than stopping at a line. Clicks and scrolls go
 * through to the conversation.
 */
export function ComposerFloor() {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-linear-to-b from-pane/0 to-pane" />
}
