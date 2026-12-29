/**
 * The message search behind the Sessions search field: it runs a moment after you stop typing, and
 * while the next one is on its way the finds that still match stay. Chats read for one search are
 * kept for the next, as long as the dialog is open. `deeper` goes on into chats not read yet.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type HistoryHit, type HistorySearch, limitsSaid, parsed, searchable, searchHistory, transcriptReader } from '@/model/search/searchHistory'
import { describeError } from '@/gateway/errors'
import { foldForSearch, searchRanges, searchWords } from '@/lib/arabicSearch'
import { useDeeperSearch, type DeeperSearch } from '@/features/search/useDeeperSearch'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** Long enough that a word being typed is one request, short enough not to be waited for. */
export const typingPause = 250

export interface HistoryFinds {
  hits: Map<string, HistoryHit>
  searching: boolean
  problem: string | null
  /** What the search didn't cover. */
  limits: string[]
  retry: () => void
  /** Reading the chats left out so far. */
  older: DeeperSearch
}

type Answer = { key: string; search: HistorySearch } | { key: string; problem: string }

export function useHistorySearch(gateway: GatewayModel, contact: Contact, entries: readonly SessionEntry[], query: string): HistoryFinds {
  const wanted = query.trim()
  const chats = searchable(entries)
  const chatIds = chats.map((chat) => chat.id).join('\n')
  const [attempt, setAttempt] = useState(0)
  const key = parsed(wanted) && chats.length ? JSON.stringify([wanted, chatIds, attempt]) : null
  const [answer, setAnswer] = useState<Answer | null>(null)
  const profile = profileOf(contact)
  // Another gateway or Bot starts with nothing read and nothing found.
  const reader = useMemo(() => ({ profile, read: transcriptReader(gateway) }), [gateway, profile])
  const [found, setFound] = useState<{ reader: unknown; hits: HistoryHit[] }>({ reader, hits: [] })
  const latest = useRef(entries)
  useEffect(() => {
    latest.current = entries
  })

  useEffect(() => {
    if (key === null) return
    let stopped = false
    const timer = setTimeout(() => {
      searchHistory(gateway, contact, latest.current, wanted, () => stopped, reader.read(contact)).then(
        (search) => {
          if (stopped) return
          setAnswer({ key, search })
          setFound({ reader, hits: search.hits })
        },
        (error: unknown) => {
          if (stopped) return
          setAnswer({ key, problem: describeError(error) })
          setFound({ reader, hits: [] })
        }
      )
    }, typingPause)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [gateway, contact, reader, key, wanted])

  const answered = key !== null && found.reader === reader && answer?.key === key ? answer : null
  const search = answered && 'search' in answered ? answered.search : null
  const older = useDeeperSearch(search, () => search && setFound({ reader, hits: search.hits }))
  const hits = useMemo(() => {
    if (key === null || found.reader !== reader) return new Map<string, HistoryHit>()
    if (answered) return new Map(found.hits.map((hit) => [hit.sessionId, hit]))
    const words = searchWords(wanted)
    return new Map(found.hits.flatMap((hit) => (words.every((word) => foldForSearch(hit.snippet).includes(word)) ? [[hit.sessionId, { ...hit, matches: searchRanges(words, hit.snippet) }] as const] : [])))
  }, [key, answered, found, reader, wanted])

  return {
    hits,
    searching: key !== null && !answered,
    problem: answered && 'problem' in answered ? answered.problem : null,
    limits: search ? limitsSaid(search) : [],
    older,
    retry: useCallback(() => setAttempt((count) => count + 1), [])
  }
}
