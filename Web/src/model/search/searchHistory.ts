/**
 * What was said in a Bot's earlier chats, for the search in Sessions. `MessageSearcher` looks only in
 * the chat in use and drops every other session's finds; this keeps the finds in the chats it was
 * given and drops the rest, so another Bot's chat or a session the list doesn't have never shows.
 */
import { errorWords } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { field, str } from '@/gateway/json'
import { foldForSearch, searchRanges, searchWords } from '@/lib/arabicSearch'
import type { EarlierTranscript } from '@/model/chat/earlierChat'
import { readEarlierChat } from '@/model/chat/freshChat'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewaySearch, gatewayHit, type GatewaySearchResult, leadingUpTo, parseSearchPage } from '@/model/search/gatewaySearch'
import { MessageIndex, MessageSearch, type TextRange } from '@/model/search/messageSearch'
import { messageSearcher } from '@/model/search/MessageSearcher'

/** Chats read message by message in one search, when the gateway's own search can't answer for them. */
export const readLimit = 12
const readsAtOnce = 3
const snippetLength = 160

/** The best match in one chat. */
export interface HistoryHit {
  sessionId: string
  author: 'you' | 'agent'
  snippet: string
  matches: TextRange[]
  /** Messages that match, where the chat was read here. The gateway reports only its best match. */
  count: number | null
}

export interface HistoryResults {
  /** One per chat, newest chat first. */
  hits: HistoryHit[]
  /** The gateway's page was full, so it may have left out more matches. */
  isCapped: boolean
  /** Chats not searched, past `readLimit`. */
  skipped: number
  /** Chats past `readLimit` that only the gateway searched, for the query's exact Arabic spelling. */
  exactOnly: number
  /** Chats that couldn't be read. */
  failed: number
  /** Chats of which only the newest messages were searched. */
  cut: number
}

/** The chats a search covers: each once, newest first, without the one in use. */
export function searchable(entries: readonly SessionEntry[]): SessionEntry[] {
  const current = new Set(entries.filter((entry) => entry.current).map((entry) => entry.id))
  const byId = new Map<string, SessionEntry>()
  for (const entry of entries) if (!current.has(entry.id) && !byId.has(entry.id)) byId.set(entry.id, entry)
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt)
}

/**
 * Asks the gateway once for the Bot's profile. Chats are read (at most `readLimit`) only in the demo,
 * on a Hermes without the search, or where the gateway's best match was a tool's output or a title,
 * which can hide a message that matches too. An Arabic query also reads chats the gateway found nothing
 * in, since it isn't known to match other spellings (ى for ي, ه for ة). `stopped` ends the reads early;
 * `read` lets one search use the chats an earlier one read.
 */
export async function searchHistory(
  model: GatewayModel,
  contact: Contact,
  entries: readonly SessionEntry[],
  query: string,
  stopped: () => boolean = () => false,
  read: (chat: SessionEntry) => Promise<EarlierTranscript> = (chat) => readEarlierChat(model, contact, chat),
  budget = readLimit
): Promise<HistoryResults> {
  const results: HistoryResults = { hits: [], isCapped: false, skipped: 0, exactOnly: 0, failed: 0, cut: 0 }
  const search = parsed(query)
  const chats = searchable(entries)
  if (!search || !chats.length) return results

  const found = new Map<string, HistoryHit>()
  const words = searchWords(query)
  let unread = chats
  let exact: SessionEntry[] = []
  const page = await askGateway(model, contact, query.trim())
  if (page && !stopped()) {
    results.isCapped = page.length >= GatewaySearch.resultLimit
    const listed = new Set(entries.map((entry) => entry.id))
    const hidden = new Set<string>()
    for (const result of page) {
      // A long chat's compressed parts share its first session's ID. The part's own ID goes first, so
      // a match in the chat in use isn't put under an earlier part of it.
      const id = listed.has(result.sessionId) ? result.sessionId : result.lineageRoot
      if (id === null || found.has(id)) continue
      const hit = gatewayHit(result, contact.id, search)
      if (hit) found.set(id, { sessionId: id, author: hit.author.kind === 'you' ? 'you' : 'agent', snippet: hit.snippet, matches: hit.matches.length ? hit.matches : searchRanges(words, hit.snippet), count: null })
      else hidden.add(id)
    }
    unread = chats.filter((chat) => hidden.has(chat.id) && !found.has(chat.id))
    if (/\p{Script=Arabic}/u.test(query)) exact = chats.filter((chat) => !hidden.has(chat.id) && !found.has(chat.id))
  }

  const queue = [...unread, ...exact].slice(0, budget)
  results.skipped = Math.max(0, unread.length - budget)
  results.exactOnly = unread.length + exact.length - queue.length - results.skipped
  let problem: unknown
  let readable = 0
  const worker = async () => {
    for (let chat = queue.shift(); chat && !stopped(); chat = queue.shift()) {
      try {
        const transcript = await read(chat)
        readable += 1
        if (transcript.isCut) results.cut += 1
        const matching = new MessageIndex().messages(chat.id, transcript.items).filter((message) => message.author.kind !== 'member' && search.matches(foldForSearch(message.plain)))
        const newest = matching.at(-1)
        if (!newest) continue
        const snippet = snippetOf(newest.plain, words)
        found.set(chat.id, { sessionId: chat.id, author: newest.author.kind === 'you' ? 'you' : 'agent', snippet: snippet.text, matches: snippet.matches, count: matching.length })
      } catch (error) {
        problem = error
        results.failed += 1
      }
    }
  }
  await Promise.all(Array.from({ length: readsAtOnce }, worker))
  // Nothing could be searched: that's a failure, not "no matches".
  if (!page && results.failed > 0 && readable === 0) throw problem

  results.hits = chats.flatMap((chat) => found.get(chat.id) ?? [])
  return results
}

/** `null` when the query is too short to search messages with. */
export const parsed = (query: string) => MessageSearch.parse(foldForSearch(query))

/** The part of a message around its first match, as `MessageSearch.snippet` cuts it. */
export function snippetOf(plain: string, words: readonly string[]): { text: string; matches: TextRange[] } {
  const ranges = searchRanges(words, plain)
  const { text, matches } = leadingUpTo(ranges[0]?.start ?? null, plain, ranges)
  if (text.length <= snippetLength) return { text, matches }
  // Not between the halves of an emoji.
  const cut = text.slice(0, snippetLength).replace(/[\ud800-\udbff]$/, '')
  return { text: `${cut}…`, matches: matches.filter((range) => range.end <= cut.length) }
}

/** The gateway's finds in the Bot's profile, or `null` when it can't search and the chats must be read. */
async function askGateway(model: GatewayModel, contact: Contact, query: string): Promise<GatewaySearchResult[] | null> {
  // The demo's earlier chats are in this browser only.
  if (model.isDemo) return null
  const http = model.onlineLink ? model.http : null
  if (!http) throw new Error(errorWords.disconnected)
  // Known for this sign-in, by this search or the sidebar's.
  const shared = messageSearcher(model).gatewaySearch
  if (shared.isUnsupported) return null
  const params = new URLSearchParams({ q: query, profile: profileOf(contact), limit: String(GatewaySearch.resultLimit) })
  try {
    return parseSearchPage(await http<unknown>(`/api/sessions/search?${params}`))
  } catch (error) {
    if (!isMissingSearch(error)) throw error
    shared.isUnsupported = true
    return null
  }
}

/** An older Hermes without the search, rather than a profile that's gone (as in `MessageSearcher`). */
function isMissingSearch(error: unknown): boolean {
  if (!(error instanceof GatewayHTTPFailure)) return false
  return error.status === 405 || (error.status === 404 && !(str(field(error.body, 'detail')) ?? '').startsWith('Profile'))
}

const chatsSaid = (count: number) => (count === 1 ? '1 chat' : `${count} chats`)

/** What a search didn't cover, one sentence each. */
export function limitsSaid(results: HistoryResults): string[] {
  const said: string[] = []
  if (results.isCapped) said.push('There may be more matches. Add a word to narrow the search.')
  if (results.skipped) said.push(`${chatsSaid(results.skipped)} not searched, to keep this quick.`)
  if (results.exactOnly) said.push(`${chatsSaid(results.exactOnly)} searched for this exact spelling only.`)
  if (results.cut) said.push(`Only the newest messages of ${chatsSaid(results.cut)} were searched.`)
  if (results.failed) said.push(`${chatsSaid(results.failed)} couldn’t be read.`)
  return said
}
