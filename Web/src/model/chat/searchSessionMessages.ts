/** Search independently of the Bot Chat registry. Only rows issued by this gateway and
 * still visible in this workspace can be searched, even when two profiles share a stored ID. */
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { sessionContact, workspaceOf, type WorkspaceRow } from '@/model/chat/workspace'
import { makeContact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { MessageIndex } from '@/model/search/messageSearch'
import { limitsSaid, parsed, readLimit, searchHistory, snippetOf } from '@/model/search/searchHistory'

interface SessionMatch {
  author: 'you' | 'agent'
  snippet: string
}

export async function searchSessionMessages(
  gateway: GatewayModel,
  rows: readonly WorkspaceRow[],
  query: string,
  stopped: () => boolean = () => false
): Promise<{ hits: Map<string, SessionMatch>; limits: string[] }> {
  const hits = new Map<string, SessionMatch>()
  const limits: string[] = []
  const search = parsed(query)
  if (!search || stopped()) return { hits, limits }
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
    return { hits, limits }
  }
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
    try {
      const result = await searchHistory(gateway, contact, entries, query, stale, undefined, budget)
      if (stale()) break
      for (const hit of result.hits) {
        const row = group.get(hit.sessionId)
        if (row) hits.set(row.id, { author: hit.author, snippet: hit.snippet })
      }
      limits.push(...limitsSaid(result).map(text => name + ' · ' + text))
    } catch {
      failures++
      limits.push(name + ' · Couldn’t search these messages.')
    }
  }
  if (stale()) return { hits: new Map(), limits: stopped() ? [] : ['Connection changed. Search again.'] }
  if (failures && failures === pending.size && !hits.size) throw new Error('Couldn’t search messages.')
  return { hits, limits }
}
