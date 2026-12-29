/**
 * Browse with skills.manage and search through the profile's HTTP hub, which also reports the source.
 *
 * Only reading. Its `install` skips Hermes's own questions and answers `installed` before anyone
 * has seen what the skill says, so adding one is asked of the main Bot instead (Ask Hermes).
 */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import { isObject, nonBlank } from '@/model/routines/routine'
import type { Contact } from '@/model/contact'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { escapePart, profilePath, type RPCSource } from '@/model/profile/http'

export interface HubSkill {
  name: string
  description?: string
  source?: string
  trust?: string
  /** What Hermes installs it by. A search doesn't say. */
  identifier?: string
}

/** Rows of `items` or `results`; one without a name, or said twice, is left out. */
export function hubSkills(value: unknown): HubSkill[] {
  const found = new Map<string, HubSkill>()
  for (const row of Array.isArray(value) ? value : []) {
    const name = isObject(row) ? nonBlank(row.name) : undefined
    if (!name || !isObject(row)) continue
    const skill = { name, description: nonBlank(row.description), source: nonBlank(row.source), trust: nonBlank(row.trust_level) ?? nonBlank(row.trust), identifier: nonBlank(row.identifier) }
    found.set(skill.identifier ?? skill.name, skill)
  }
  return [...found.values()]
}

const demoItems: HubSkill[] = [
  { name: 'meeting-notes', description: 'Turn a transcript into decisions and next steps', source: 'official', trust: 'builtin', identifier: 'demo/meeting-notes' },
  { name: 'arabic-editor', description: 'مراجعة النصوص العربية وتحسين صياغتها', source: 'community', trust: 'community', identifier: 'demo/arabic-editor' }
]

function matches(skill: HubSkill, words: string): boolean {
  const text = foldForSearch(`${skill.name} ${skill.description ?? ''}`)
  return searchWords(words).every((word) => text.includes(word))
}

/** What was browsed that matches, then what the search found. A search says less of a skill, so one browsed already isn't listed again. */
function merged(browsed: HubSkill[], found: HubSkill[]): HubSkill[] {
  const same = (one: HubSkill, other: HubSkill) =>
    one.name === other.name && (one.identifier && other.identifier ? one.identifier === other.identifier : !one.source || !other.source || one.source === other.source)
  return [...browsed, ...found.filter((skill) => !browsed.some((known) => same(known, skill)))]
}

/**
 * One profile's look through the hub. A search asks sites that can be slow or fail, so what was
 * browsed is kept for as long as the app is open and searched here at once: the hub's own
 * matches join it when they come.
 */
export class SkillHub extends Observable {
  /** Of what's shown: the search while there are words, or the browse. `items` can have some in any of them. */
  phase: 'loading' | 'ready' | 'failed' = 'loading'
  items: HubSkill[] = []
  failure: string | null = null
  /** The next page didn't come; what's here stays. */
  problem: string | null = null
  loadingMore = false
  hasMore = false
  private words = ''
  private browsed: HubSkill[] = []
  private browse: { phase: 'loading' | 'ready' | 'failed'; failure: string | null } = { phase: 'loading', failure: null }
  private browsing: Promise<void> | null = null
  private search: { phase: 'loading' | 'ready' | 'failed'; failure: string | null; found: HubSkill[] } = { phase: 'loading', failure: null, found: [] }
  private page = 0
  private pages = 0
  private asked = 0

  constructor(
    readonly profile: string,
    private readonly rpc: RPCSource,
    private readonly isDemo = false,
    private readonly http?: GatewayHTTP | null
  ) {
    super()
  }

  /** Shows what's here already that matches `query`, asking the hub nothing. */
  filter(query: string): void {
    this.asked += 1
    this.words = query.trim()
    this.search = { phase: 'loading', failure: null, found: [] }
    this.show()
  }

  /** Looks for `query`, or browses without one. Only the latest search counts. */
  async look(query = ''): Promise<void> {
    this.filter(query)
    const words = this.words
    if (!words) return this.start()
    const asked = this.asked
    let search: typeof this.search
    try {
      const result = await this.ask({ action: 'search', query: words }, words)
      search = result.partial ? { phase: 'failed', failure: 'Some sources timed out.', found: result.items }
        : { phase: 'ready', failure: null, found: result.items }
    } catch (error) {
      search = { phase: 'failed', failure: describeError(error), found: [] }
    }
    if (asked !== this.asked) return
    this.search = search
    this.show()
  }

  /** The next page while browsing. A search has only one. */
  async more(): Promise<void> {
    if (!this.hasMore || this.loadingMore) return
    this.loadingMore = true
    this.problem = null
    this.changed()
    try {
      const answer = await this.ask({ action: 'browse', page: this.page + 1 }, '')
      this.page += 1
      this.pages = answer.pages
      this.browsed = hubSkills([...this.browsed, ...answer.items])
    } catch (error) {
      this.problem = describeError(error)
    }
    this.loadingMore = false
    this.show()
  }

  /** The first page, once: kept even when a search started meanwhile. */
  private start(): Promise<void> {
    if (this.browse.phase === 'ready' && this.browsed.length > 0) return Promise.resolve()
    this.browsing ??= this.firstPage().finally(() => (this.browsing = null))
    return this.browsing
  }

  private async firstPage(): Promise<void> {
    this.browse = { phase: 'loading', failure: null }
    this.show()
    try {
      const answer = await this.ask({ action: 'browse', page: 1 }, '')
      this.browsed = answer.items
      this.page = 1
      this.pages = answer.pages
      this.browse = { phase: 'ready', failure: null }
    } catch (error) {
      this.browse = { phase: 'failed', failure: describeError(error) }
    }
    this.show()
  }

  private show(): void {
    const { words, browsed } = this
    const now = words ? this.search : this.browse
    this.phase = now.phase
    this.failure = now.failure
    this.items = words ? merged(browsed.filter((skill) => matches(skill, words)), this.search.found) : browsed
    this.hasMore = !words && this.browse.phase === 'ready' && this.pages > this.page
    this.changed()
  }

  private async ask(params: Record<string, unknown>, words: string): Promise<{ items: HubSkill[]; pages: number; partial?: boolean }> {
    if (this.isDemo) {
      const text = words.toLowerCase()
      return { items: demoItems.filter((item) => `${item.name} ${item.description}`.toLowerCase().includes(text)), pages: 1 }
    }
    const rpc = this.rpc()
    if (!rpc) throw new Error('Reconnect to Hermes and try again.')
    // Some releases call a missing SkillMeta.describe() in the RPC search formatter.
    // The web API returns structured fields. Only older gateways without this route need RPC.
    if (params.action === 'search' && this.http) {
      try {
        const reply = await this.http<unknown>(profilePath('/api/skills/hub/search', this.profile, '&q=' + escapePart(words) + '&limit=20'))
        if (!isObject(reply) || !Array.isArray(reply.results)) throw new Error('Invalid search response.')
        return { items: hubSkills(reply.results), pages: 1, partial: Array.isArray(reply.timed_out) && reply.timed_out.length > 0 }
      } catch (error) {
        if (!(error instanceof GatewayHTTPFailure) || ![404, 405].includes(error.status)) throw error
      }
    }
    const answer = await rpc.request<unknown>('skills.manage', { ...params, profile: this.profile }, 60_000)
    const rows = isObject(answer) ? (params.action === 'search' ? answer.results : answer.items) : undefined
    if (!isObject(answer) || !Array.isArray(rows)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
    return { items: hubSkills(rows), pages: typeof answer.total_pages === 'number' ? answer.total_pages : 1 }
  }
}

const hubs = new WeakMap<GatewayModel, Map<string, SkillHub>>()

export function skillHub(gateway: GatewayModel, contact: Contact): SkillHub {
  let found = hubs.get(gateway)
  if (!found) hubs.set(gateway, (found = new Map()))
  const profile = profileOf(contact)
  let hub = found.get(profile)
  if (!hub) found.set(profile, (hub = new SkillHub(profile, () => gateway.onlineLink, gateway.isDemo, gateway.http)))
  return hub
}
