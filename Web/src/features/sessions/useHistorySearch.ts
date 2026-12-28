/**
 * The message search behind the Sessions search field: it runs a moment after you stop typing, and
 * while the next one is on its way the finds that still match stay. Chats read for one search are
 * kept for the next, as long as the dialog is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type HistoryHit, type HistoryResults, limitsSaid, parsed, searchable, searchHistory } from '@/features/sessions/searchHistory'
import { describeError } from '@/gateway/errors'
import { foldForSearch, searchRanges, searchWords } from '@/lib/arabicSearch'
import type { EarlierTranscript } from '@/model/chat/earlierChat'
import { readEarlierChat } from '@/model/chat/freshChat'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import type { Contact } from '@/model/contact'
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
}

type Answer = { key: string; results: HistoryResults } | { key: string; problem: string }

export function useHistorySearch(gateway: GatewayModel, contact: Contact, entries: readonly SessionEntry[], query: string): HistoryFinds {
  const wanted = query.trim()
  const chats = searchable(entries)
  const chatIds = chats.map((chat) => chat.id).join('\n')
  const [attempt, setAttempt] = useState(0)
  const key = parsed(wanted) && chats.length ? JSON.stringify([wanted, chatIds, attempt]) : null
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [found, setFound] = useState<HistoryHit[]>([])
  const transcripts = useRef(new Map<string, Promise<EarlierTranscript>>())
  const latest = useRef(entries)
  useEffect(() => {
    latest.current = entries
  })

  useEffect(() => {
    if (key === null) return
    let stopped = false
    const read = (chat: SessionEntry) => {
      const kept = transcripts.current.get(chat.id)
      if (kept) return kept
      const reading = readEarlierChat(gateway, contact, chat)
      transcripts.current.set(chat.id, reading)
      reading.catch(() => transcripts.current.delete(chat.id))
      return reading
    }
    const timer = setTimeout(() => {
      searchHistory(gateway, contact, latest.current, wanted, () => stopped, read).then(
        (results) => {
          if (stopped) return
          setAnswer({ key, results })
          setFound(results.hits)
        },
        (error: unknown) => {
          if (stopped) return
          setAnswer({ key, problem: describeError(error) })
          setFound([])
        }
      )
    }, typingPause)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [gateway, contact, key, wanted])

  const answered = key !== null && answer?.key === key ? answer : null
  const hits = useMemo(() => {
    if (key === null) return new Map<string, HistoryHit>()
    if (answered) return new Map(found.map((hit) => [hit.sessionId, hit]))
    const words = searchWords(wanted)
    return new Map(found.flatMap((hit) => (words.every((word) => foldForSearch(hit.snippet).includes(word)) ? [[hit.sessionId, { ...hit, matches: searchRanges(words, hit.snippet) }] as const] : [])))
  }, [key, answered, found, wanted])

  return {
    hits,
    searching: key !== null && !answered,
    problem: answered && 'problem' in answered ? answered.problem : null,
    limits: answered && 'results' in answered ? limitsSaid(answered.results) : [],
    retry: useCallback(() => setAttempt((count) => count + 1), [])
  }
}
