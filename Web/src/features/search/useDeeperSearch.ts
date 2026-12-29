/**
 * Going on with a search past its first answer, a batch each time you ask (`HistorySearch.deeper`).
 * What was found stays, stopping shows what came so far, and a new search leaves the old one's behind.
 */
import { useEffect, useRef, useState } from 'react'

interface Scan {
  /** Chats that can still be read. */
  more: number
  /** Chats whose older messages can still be read, once there are no `more`. */
  older: number
  deeper: (stopped: () => boolean) => Promise<void>
}

export type DeeperSearch = ReturnType<typeof useDeeperSearch>

/** `publish`: show what the scan has found by now. */
export function useDeeperSearch(scan: Scan | null, publish: () => void) {
  /** The batch being read, or how the last one ended. Of `scan` only. */
  const [state, setState] = useState<{ scan: Scan; phase: 'reading' | 'done' | 'failed'; reads: 'chats' | 'messages' } | null>(null)
  const run = useRef<{ stopped: boolean } | null>(null)
  const show = useRef(publish)
  useEffect(() => {
    show.current = publish
  })
  // Closed, or another search: nothing more is read for this one.
  useEffect(
    () => () => {
      if (run.current) run.current.stopped = true
      run.current = null
    },
    [scan]
  )
  const phase = state?.scan === scan ? state?.phase : undefined

  return {
    more: scan?.more ?? 0,
    older: scan?.older ?? 0,
    phase,
    /** What that batch reads. */
    reads: state?.reads,
    start: () => {
      if (!scan || run.current) return
      const mine = { stopped: false }
      run.current = mine
      const reads = scan.more > 0 ? 'chats' : 'messages'
      setState({ scan, phase: 'reading', reads })
      const end = (phase: 'done' | 'failed') => {
        if (run.current !== mine) return
        run.current = null
        show.current()
        setState({ scan, phase, reads })
      }
      scan.deeper(() => mine.stopped).then(() => end('done'), () => end('failed'))
    },
    stop: () => {
      if (!scan || !run.current) return
      run.current.stopped = true
      run.current = null
      show.current()
      setState(null)
    }
  }
}
