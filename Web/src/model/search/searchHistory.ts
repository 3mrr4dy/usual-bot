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
import { olderPlace, readEarlierChat, readOlderMessages } from '@/model/chat/freshChat'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewaySearch, gatewayHit, type GatewaySearchResult, leadingUpTo, parseSearchPage } from '@/model/search/gatewaySearch'
import { MessageIndex, MessageSearch, type TextRange } from '@/model/search/messageSearch'
import { messageSearcher } from '@/model/search/MessageSearcher'

/** Chats read message by message before the first answer, when the gateway's own search can't answer for them. */
export const readLimit = 12
/** Chats read each time you ask for more. */
export const batchSize = 24
/** Pages of older messages read each time you ask for those, across all the chats. */
export const pageBatch = 12
const readsAtOnce = 3
const transcriptsKept = 60
const snippetLength = 160

/** The best match in one chat. */
export interface HistoryHit {
  sessionId: string
  author: 'you' | 'agent'
  snippet: string
  matches: TextRange[]
  /** Messages that match in the part of the chat read here. The gateway reports only its best match. */
  count: number | null
}

export interface HistoryResults {
  /** One per chat, newest chat first. */
  hits: HistoryHit[]
  /** The gateway's page was full, so it may have left out matches in chats not read since. */
  isCapped: boolean
  /** Chats not searched yet. */
  skipped: number
  /** Chats that only the gateway searched, for the query's exact Arabic spelling. */
  exactOnly: number
  /** Chats that couldn't be read. */
  failed: number
  /** Chats without a match so far whose oldest messages weren't searched. */
  cut: number
  /** Chats that can still be read, a batch at a time (`HistorySearch.deeper`). */
  more: number
  /** Of the `cut` ones, those whose older messages the gateway can still send. */
  older: number
}

/** The chats a search covers: each once, newest first, without the one in use. */
export function searchable(entries: readonly SessionEntry[]): SessionEntry[] {
  const current = new Set(entries.filter((entry) => entry.current).map((entry) => entry.id))
  const byId = new Map<string, SessionEntry>()
  for (const entry of entries) if (!current.has(entry.id) && !byId.has(entry.id)) byId.set(entry.id, entry)
  return [...byId.values()].sort((a, b) => b.endedAt - a.endedAt)
}

/** Reads one chat's messages. `transcriptReader` keeps the ones it read. */
export type ReadChat = (chat: SessionEntry) => Promise<EarlierTranscript>

/**
 * Reads chats of one gateway, each once while it's among the last `transcriptsKept`: for the next
 * words typed. A chat used since is read again.
 */
export function transcriptReader(model: GatewayModel): (contact: Contact) => ReadChat {
  const kept = new Map<string, Promise<EarlierTranscript>>()
  return (contact) => (chat) => {
    const key = JSON.stringify([profileOf(contact), chat.id, chat.endedAt])
    const reading = kept.get(key) ?? readEarlierChat(model, contact, chat)
    // Last again, so the ones unused longest go first.
    kept.delete(key)
    kept.set(key, reading)
    reading.catch(() => kept.get(key) === reading && kept.delete(key))
    if (kept.size > transcriptsKept) kept.delete(kept.keys().next().value!)
    return reading
  }
}

/**
 * One search of a Bot's earlier chats. The first answer comes quickly: the gateway is asked once for
 * the Bot's profile, and at most `readLimit` chats are read. They're read only in the demo, on a
 * Hermes without the search, or where the gateway's best match was a tool's output or a title, which
 * can hide a message that matches too. An Arabic query also reads chats the gateway found nothing in,
 * since it isn't known to match other spellings (ى for ي, ه for ة). `deeper` reads the rest a batch at
 * a time, when asked, without asking the gateway again or reading a chat twice. After the last chat it
 * goes on into the older messages of long ones, until each matches or ends. Reading never opens a chat.
 */
export class HistorySearch implements HistoryResults {
  failed = 0
  private readonly chats: SessionEntry[]
  private readonly words: string[]
  private readonly found = new Map<string, HistoryHit>()
  /** Not read yet, newest first: those nothing has searched, then those the gateway searched for the exact spelling, then those a full page may have left out. */
  private unread: SessionEntry[] = []
  private exact: SessionEntry[] = []
  private beyond: SessionEntry[] = []
  /** Long chats without a match yet, and where to go on in each: only that place is kept, not what was read. */
  private places = new Map<SessionEntry, EarlierTranscript>()
  /** Long chats without a match whose older messages can't be had. */
  private ended = 0
  private running: Promise<void> = Promise.resolve()

  constructor(
    private readonly model: GatewayModel,
    private readonly contact: Contact,
    private readonly entries: readonly SessionEntry[],
    private readonly query: string,
    private readonly read: ReadChat = (chat) => readEarlierChat(model, contact, chat)
  ) {
    this.chats = searchable(entries)
    this.words = searchWords(query)
  }

  get hits(): HistoryHit[] {
    return this.chats.flatMap((chat) => this.found.get(chat.id) ?? [])
  }
  get isCapped(): boolean {
    return this.beyond.length > 0
  }
  get skipped(): number {
    return this.unread.length
  }
  get exactOnly(): number {
    return this.exact.length
  }
  get cut(): number {
    return this.places.size + this.ended
  }
  get older(): number {
    return this.places.size
  }
  get more(): number {
    return this.unread.length + this.exact.length + this.beyond.length
  }

  /** The first answer. `stopped` ends the reads early. */
  async start(stopped: () => boolean = () => false, budget = readLimit): Promise<void> {
    const search = parsed(this.query)
    if (!search || !this.chats.length) return
    const page = await askGateway(this.model, this.contact, this.query.trim())
    if (stopped()) return
    if (page) this.take(page, search)
    else this.unread = this.chats
    const { problem, readable } = await this.readNext([...this.unread, ...this.exact].slice(0, budget), search, stopped)
    // Nothing could be searched: that's a failure, not "no matches".
    if (!page && problem !== undefined && readable === 0) throw problem
  }

  /** Reads the next chats, or with none left the next pages of long ones. Stopped or cut off, those not read yet wait for the next time. One at a time, however often it's asked. */
  deeper(stopped: () => boolean = () => false, budget?: number): Promise<void> {
    const turn = this.running.then(async () => {
      const search = parsed(this.query)
      if (!search || stopped()) return
      if (!isReachable(this.model)) throw new Error(errorWords.disconnected)
      const { lost } = this.more > 0
        ? await this.readNext([...this.unread, ...this.exact, ...this.beyond].slice(0, budget ?? batchSize), search, stopped)
        : await this.readOlder(budget ?? pageBatch, search, stopped)
      if (lost !== undefined) throw lost
    })
    this.running = turn.catch(() => undefined)
    return turn
  }

  private take(page: GatewaySearchResult[], search: MessageSearch) {
    const listed = new Set(this.entries.map((entry) => entry.id))
    const hidden = new Set<string>()
    for (const result of page) {
      // A long chat's compressed parts share its first session's ID. The part's own ID goes first, so
      // a match in the chat in use isn't put under an earlier part of it.
      const id = listed.has(result.sessionId) ? result.sessionId : result.lineageRoot
      if (id === null || this.found.has(id)) continue
      const hit = gatewayHit(result, this.contact.id, search)
      if (hit) this.found.set(id, { sessionId: id, author: hit.author.kind === 'you' ? 'you' : 'agent', snippet: hit.snippet, matches: hit.matches.length ? hit.matches : searchRanges(this.words, hit.snippet), count: null })
      else hidden.add(id)
    }
    this.unread = this.chats.filter((chat) => hidden.has(chat.id) && !this.found.has(chat.id))
    const rest = this.chats.filter((chat) => !hidden.has(chat.id) && !this.found.has(chat.id))
    if (/\p{Script=Arabic}/u.test(this.query)) this.exact = rest
    else if (page.length >= GatewaySearch.resultLimit) this.beyond = rest
  }

  private async readNext(queue: SessionEntry[], search: MessageSearch, stopped: () => boolean) {
    const connection = this.model.connection
    let problem: unknown
    let lost: unknown
    let readable = 0
    const worker = async () => {
      for (let chat = queue.shift(); chat && lost === undefined && !stopped(); chat = queue.shift()) {
        try {
          const transcript = await this.read(chat)
          readable += 1
          if (!this.look(chat, transcript, search)) this.goOnFrom(chat, transcript)
        } catch (error) {
          problem = error
          // The connection went, not the chat: it can still be read later.
          if (!isReachable(this.model) || this.model.connection !== connection) {
            lost = error
            return
          }
          this.failed += 1
        }
        this.done(chat)
      }
    }
    await Promise.all(Array.from({ length: readsAtOnce }, worker))
    return { problem, lost, readable }
  }

  /** One page at a time from each long chat in turn, so one very long chat doesn't hold up the others. */
  private async readOlder(pages: number, search: MessageSearch, stopped: () => boolean) {
    const connection = this.model.connection
    const queue = [...this.places.keys()]
    let left = pages
    let lost: unknown
    const worker = async () => {
      while (left > 0 && lost === undefined && !stopped()) {
        const chat = queue.shift()
        const place = chat && this.places.get(chat)
        if (!chat || !place) return
        left -= 1
        try {
          const page = await readOlderMessages(this.model, this.contact, chat, place)
          this.places.delete(chat)
          // The newest match: pages come newest first.
          if (!this.look(chat, page, search) && this.goOnFrom(chat, page)) queue.push(chat)
        } catch (error) {
          if (!isReachable(this.model) || this.model.connection !== connection) {
            lost = error
            return
          }
          // An answer that leads nowhere, such as a cursor already used: this chat goes no further.
          this.places.delete(chat)
          this.ended += 1
        }
      }
    }
    await Promise.all(Array.from({ length: readsAtOnce }, worker))
    return { lost }
  }

  /** Keeps the newest match in what was read of a chat. */
  private look(chat: SessionEntry, transcript: EarlierTranscript, search: MessageSearch): boolean {
    const matching = new MessageIndex().messages(chat.id, transcript.items).filter((message) => message.author.kind !== 'member' && search.matches(foldForSearch(message.plain)))
    const newest = matching.at(-1)
    if (!newest) return false
    const snippet = snippetOf(newest.plain, this.words)
    this.found.set(chat.id, { sessionId: chat.id, author: newest.author.kind === 'you' ? 'you' : 'agent', snippet: snippet.text, matches: snippet.matches, count: matching.length })
    return true
  }

  /** Whether there are older messages to go on with. Last in line again, for the next batch too. */
  private goOnFrom(chat: SessionEntry, transcript: EarlierTranscript): boolean {
    if (!transcript.isCut) return false
    const place = olderPlace(transcript)
    if (place) this.places.set(chat, place)
    else this.ended += 1
    return place !== null
  }

  private done(chat: SessionEntry) {
    const others = (list: SessionEntry[]) => list.filter((one) => one !== chat)
    this.unread = others(this.unread)
    this.exact = others(this.exact)
    this.beyond = others(this.beyond)
  }
}

const isReachable = (model: GatewayModel) => model.isDemo || !!model.onlineLink

/** Starts a search, and answers with it once its first results are in. */
export async function searchHistory(model: GatewayModel, contact: Contact, entries: readonly SessionEntry[], query: string, stopped?: () => boolean, read?: ReadChat, budget?: number): Promise<HistorySearch> {
  const search = new HistorySearch(model, contact, entries, query, read)
  await search.start(stopped, budget)
  return search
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
