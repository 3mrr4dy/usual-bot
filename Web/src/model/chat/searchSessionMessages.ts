/** Search independently of the Bot Chat registry. Only rows issued by this gateway and
 * still visible in this workspace can be searched, even when two profiles share a stored ID. */
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { sessionContact, workspaceOf, type WorkspaceRow } from '@/model/chat/workspace'
import { makeContact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { MessageIndex } from '@/model/search/messageSearch'
import { batchSize, HistorySearch, limitsSaid, pageBatch, parsed, readLimit, snippetOf, transcriptReader } from '@/model/search/searchHistory'

interface SessionMatch {
  author: 'you' | 'agent'
  snippet: string
}

/** What a search found so far. */
export interface SessionMessageFinds {
  /** By row ID. */
  hits: Map<string, SessionMatch>
  /** What wasn't covered, one sentence each. */
  limits: string[]
  /** Sessions that can still be read. */
  more: number
  /** Sessions whose older messages can still be read, once there are no `more`. */
  older: number
}

export interface SessionMessageScan extends SessionMessageFinds {
  /** Reads the next batch of those. What it found, also after a stop or a failure, is in `latest`. */
  deeper: (stopped?: () => boolean) => Promise<void>
  latest: () => SessionMessageFinds
}

export async function searchSessionMessages(
  gateway: GatewayModel,
  rows: readonly WorkspaceRow[],
  query: string,
  stopped: () => boolean = () => false,
  read = transcriptReader(gateway)
): Promise<SessionMessageScan> {
  const hits = new Map<string, SessionMatch>()
  const limits: string[] = []
  const search = parsed(query)
  if (!search || stopped()) return only(hits, limits)
  const generation = gateway.connection
  const stale = () => stopped() || generation !== gateway.connection
  const words = searchWords(query)
  const workspace = workspaceOf(gateway)
  const current = new Map(workspace.rows.map(row => [row.id, row]))
  const profiles = workspace.profiles
  const pending = new Map<string, Map<string, WorkspaceRow>>()
  const index = new MessageIndex()
  for (const row of rows) {
    const live = current.get(row.id)
    if (!live?.storedId || live.unavailable || row.unavailable || row.profile !== live.profile ||
        row.storedId !== live.storedId || !profiles.has(live.profile)) continue
    const thread = gateway.existingThread(sessionContact(live.id))
    // A just-sent message may not be in the gateway search index yet. Reading an
    // already loaded thread also keeps local search usable during a disconnect.
    if (thread) {
      const match = index.messages(live.id, thread.state.items)
        .findLast(message => message.author.kind !== 'member' && search.matches(foldForSearch(message.plain)))
      if (match) {
        hits.set(live.id, { author: match.author.kind === 'you' ? 'you' : 'agent', snippet: snippetOf(match.plain, words).text })
        continue
      }
    }
    if (gateway.isDemo) continue
    let group = pending.get(live.profile)
    if (!group) pending.set(live.profile, (group = new Map()))
    group.set(live.storedId, live)
  }
  if (!gateway.onlineLink && pending.size) {
    limits.push('Offline. Only messages loaded on this device were searched.')
    return only(hits, limits)
  }
  const scans: { name: string; group: Map<string, WorkspaceRow>; search: HistorySearch }[] = []
  let failures = 0
  let remaining = readLimit
  let profilesLeft = pending.size
  // Each profile gets one index query, and all profiles share a capped fallback
  // for Arabic spelling variants and older versions of Hermes.
  for (const [profile, group] of pending) {
    if (stale()) break
    const name = profiles.get(profile) ?? profile
    const contact = gateway.contacts.find(bot => bot.kind === 'agent' && profileOf(bot) === profile)
      ?? makeContact({ id: profile, name })
    const entries: SessionEntry[] = [...group].map(([id, row]) => ({
      id, current: false, source: 'gateway', preview: null, startedAt: null, endedAt: row.updatedAt
    }))
    const budget = Math.min(entries.length, Math.ceil(remaining / profilesLeft--))
    remaining -= budget
    const scan = new HistorySearch(gateway, contact, entries, query, read(contact))
    try {
      await scan.start(stale, budget)
      scans.push({ name, group, search: scan })
    } catch {
      failures++
      limits.push(name + ' · Couldn’t search these messages.')
    }
  }
  if (stale()) return only(new Map(), stopped() ? [] : ['Connection changed. Search again.'])
  if (failures && failures === pending.size && !hits.size) throw new Error('Couldn’t search messages.')

  const latest = (): SessionMessageFinds => {
    const all = new Map(hits)
    for (const { group, search } of scans) {
      for (const hit of search.hits) {
        const row = group.get(hit.sessionId)
        if (row) all.set(row.id, { author: hit.author, snippet: hit.snippet })
      }
    }
    return {
      hits: all,
      limits: [...limits, ...scans.flatMap(({ name, search }) => limitsSaid(search).map(text => name + ' · ' + text))],
      more: scans.reduce((total, { search }) => total + search.more, 0),
      older: scans.reduce((total, { search }) => total + search.older, 0)
    }
  }
  const deeper = async (halted: () => boolean = () => false) => {
    const ended = () => halted() || generation !== gateway.connection
    // Every session once, then the older messages of long ones.
    const kind = scans.some(({ search }) => search.more > 0) ? 'more' : 'older'
    const open = scans.filter(({ search }) => search[kind] > 0)
    let left = kind === 'more' ? batchSize : pageBatch
    // Fewest first, so what a small profile doesn't use goes to the others.
    open.sort((a, b) => a.search[kind] - b.search[kind])
    for (const [at, { search }] of open.entries()) {
      if (ended()) break
      const share = Math.ceil(left / (open.length - at))
      const budget = kind === 'more' ? Math.min(search.more, share) : share
      left -= budget
      if (budget > 0) await search.deeper(ended, budget)
    }
    if (generation !== gateway.connection) throw new Error('Connection changed. Search again.')
  }
  return { ...latest(), latest, deeper }
}

/** Finds with nothing left to read. */
function only(hits: Map<string, SessionMatch>, limits: string[]): SessionMessageScan {
  const finds = { hits, limits, more: 0, older: 0 }
  return { ...finds, latest: () => finds, deeper: async () => undefined }
}
