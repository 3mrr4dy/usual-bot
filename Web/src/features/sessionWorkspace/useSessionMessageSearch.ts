/**
 * Searching what was said in the listed sessions. The list's own search needs no gateway; this reads
 * their history, so it waits to be asked. From then it follows what you type, once you pause, until
 * the field is emptied or you stop it. The words stay in memory: never in an address or a log.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDeeperSearch } from '@/features/search/useDeeperSearch'
import { searchSessionMessages, type SessionMessageFinds, type SessionMessageScan } from '@/model/chat/searchSessionMessages'
import type { WorkspaceRow } from '@/model/chat/workspace'
import { useActiveGateway } from '@/model/react'
import { transcriptReader } from '@/model/search/searchHistory'

export interface SessionMessageHit {
  row: WorkspaceRow
  snippet: string
  author: 'you' | 'agent'
}
export type SessionMessageSearch = ReturnType<typeof useSessionMessageSearch>

const pause = 450

export function useSessionMessageSearch(rows: readonly WorkspaceRow[], search: string) {
  const gateway = useActiveGateway()
  const term = search.trim()
  const [on, setOn] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<{ term: string; source: string; scan: SessionMessageScan | null; found: SessionMessageFinds | null } | null>(null)
  // An answer is good only for the connection it came over: another gateway, a drop or a reconnect asks again.
  const source = gateway ? JSON.stringify([gateway.id, gateway.connection, !!gateway.onlineLink]) : ''
  // Sessions read for one search serve the next words, until the field is emptied or the connection changes.
  const read = useMemo(() => (gateway && on && source ? transcriptReader(gateway) : null), [gateway, source, on])
  // Read as a search starts: the list changes often, and each change mustn't start it again.
  const latest = useRef(rows)
  latest.current = rows
  const atOnce = useRef(false)

  if (!term && (on || answer)) {
    setOn(false)
    setAnswer(null)
  }

  useEffect(() => {
    if (!on || !term || !gateway || !read) return
    let stopped = false
    const timer = setTimeout(() => {
      atOnce.current = false
      searchSessionMessages(gateway, latest.current.filter(row => !row.unavailable), term, () => stopped, read).then(
        scan => { if (!stopped) setAnswer({ term, source, scan, found: scan }) },
        () => { if (!stopped) setAnswer({ term, source, scan: null, found: null }) }
      )
    }, atOnce.current ? 0 : pause)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [gateway, source, read, term, on, attempt])

  const current = on && answer?.term === term && answer.source === source ? answer : null
  const found = current?.found ?? null
  const scan = current?.scan ?? null
  const progress = useDeeperSearch(scan, () => {
    if (scan) setAnswer(now => (now?.scan === scan ? { ...now, found: scan.latest() } : now))
  })
  const hits: SessionMessageHit[] = found
    ? rows.flatMap(row => {
        const hit = found.hits.get(row.id)
        return hit && !row.unavailable ? [{ row, ...hit }] : []
      }).sort((a, b) => b.row.updatedAt - a.row.updatedAt)
    : []
  return {
    term,
    on,
    searching: on && !current,
    failed: current !== null && !found,
    hits,
    limits: found?.limits ?? [],
    older: { ...progress, more: found?.more ?? 0, older: found?.older ?? 0 },
    start: () => {
      atOnce.current = true
      setAnswer(null)
      setOn(true)
      setAttempt(value => value + 1)
    },
    stop: () => setOn(false)
  }
}
