/**
 * Motion for things that change place: `take` measures the page just before a change reaches it, and
 * `play` moves everything from there once it has. React has this only for classes. A new `key` is a
 * new start, and nothing moves.
 */
import { Component } from 'react'

interface Props<Before> {
  /** What the places depend on: it plays when this changes. */
  stamp: string
  take: () => Before
  play: (before: Before) => void
}

export class Snapshot<Before> extends Component<Props<Before>> {
  override getSnapshotBeforeUpdate(previous: Props<Before>): { before: Before } | null {
    return previous.stamp === this.props.stamp ? null : { before: previous.take() }
  }

  override componentDidUpdate(_previous: Props<Before>, _state: unknown, snapshot: { before: Before } | null) {
    if (snapshot) this.props.play(snapshot.before)
  }

  override render() {
    return null
  }
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The shell's settle: most of the way in the first frames. */
export const settleEasing = 'cubic-bezier(0.22, 1, 0.36, 1)'
