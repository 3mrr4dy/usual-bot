/** Regular, visible Hermes sessions, kept separate from each profile's hidden Bot Chat. */
import type { CanonicalCreateParams } from '@vendor/hermes/gateway-contract.generated'
import { GatewayRPCError } from '@/gateway/channel'
import { describeError } from '@/gateway/errors'
import { field, isObject, rows, str } from '@/gateway/json'
import { local } from '@/lib/storage'
import { makeContact, profileOf } from '@/model/contact'
import { openedFrom, type Opened } from '@/model/chat/botChat'
import { ThreadState } from '@/model/chat/threadState'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { sessionsChange } from '@/model/gateway/sessionsChanged'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'
import { labelOf, type WorkspaceLabel } from '@shared/sessionLabels'
import { WorkspaceSync } from './workspaceSync'

export interface WorkspaceRow {
  id: string
  title: string
  preview: string
  updatedAt: number
  pinned: boolean
  archived: boolean
  running: boolean
  profile: string
  profileLabel?: string
  storedId?: string
  draft?: boolean
  unavailable?: boolean
  /** Hermes has it saved, not only running. */
  stored?: boolean
  /** How many messages it has, when the gateway says. */
  messages?: number
}

const owner = 'default'
// Keep existing owner URLs and draft keys. Other profiles can have the same stored id.
const rowKey = (profile: string, storedId: string) => profile === owner ? storedId : '@' + encodeURIComponent(profile) + ':' + storedId
const prefix = 'session:'
export const sessionContact = (id: string) => prefix + id
const interactiveSources = new Set(['web', 'webui', 'webapp', 'tui', 'cli', 'desktop', 'local', 'gui'])
const validId = (id: string | undefined): id is string => !!id?.trim() && id !== '.' && id !== '..' && !id.includes('/')
const prefKey = (gateway: string) => `sessionWorkspace.${gateway}`
const choiceKey = (gateway: string) => 'sessionProfile.' + gateway
GatewayStore.onWipe((gateway) => {
  local.set(prefKey(gateway), null)
  local.set(choiceKey(gateway), null)
})
type Labels = Partial<Pick<WorkspaceRow, 'title' | 'pinned' | 'archived'>> & { createdHere?: boolean; generated?: boolean }
type Stored = Record<string, Labels>
type Continuation = { cursor: string; seen: Set<string> }
const listBatch = 5

function entry(storedId: string, title: string, preview: string, updatedAt: number, profile: string): WorkspaceRow {
  return { id: rowKey(profile, storedId), storedId, title: title.trim() || preview.trim().slice(0, 80) || 'New session', preview, updatedAt, pinned: false, archived: false, running: false, profile }
}

/** Only list interactive conversations. Never open a hidden Bot Chat, integration or job by its URL. */
export function regularSessions(result: unknown, profile = owner, keepEmpty?: (key: string) => boolean): WorkspaceRow[] {
  const sessions = field(result, 'sessions')
  if (!Array.isArray(sessions)) throw new Error('The gateway did not return a session list.')
  const found = new Map<string, WorkspaceRow>()
  for (const row of rows(sessions)) {
    if (!isObject(row) || row.hidden || row.archived || row.title === 'Bot Chat' || !interactiveSources.has(str(row.source) ?? '')) continue
    const id = str(row.resolved_id) || str(row.id)
    if (!validId(id) || id.startsWith('@') || found.has(id)) continue
    if (row.message_count === 0 && !row.running && !str(row.title)?.trim() && !str(row.preview)?.trim() && !keepEmpty?.(rowKey(profile, id))) continue
    const timestamp = Number(row.last_active_at ?? row.last_active ?? row.started_at)
    const item = entry(id, str(row.title) || str(row.root_title) || '', str(row.preview) || '', Number.isFinite(timestamp) ? timestamp * 1000 : 0, profile)
    item.running = row.running === true
    if (typeof row.message_count === 'number') item.messages = row.message_count
    found.set(id, item)
  }
  return [...found.values()]
}

const spaces = new WeakMap<GatewayModel, SessionWorkspace>()
export function workspaceOf(gateway: GatewayModel): SessionWorkspace {
  let current = spaces.get(gateway)
  if (!current) {
    current = new SessionWorkspace(gateway)
    spaces.set(gateway, current)
  }
  return current
}

export class SessionWorkspace extends Observable {
  readonly sync: WorkspaceSync
  private entries = new Map<string, WorkspaceRow>()
  private unpublished = new Set<string>()
  private labels: Stored
  private generation = 0
  /** Profiles whose whole list came back empty once, and not yet twice. */
  private emptied = new Set<string>()
  private continuations = new Map<string, Continuation>()
  private pages = listBatch
  get hasMore() { return this.continuations.size > 0 }
  creating = false
  loading = false
  listError: string | null = null
  createError: string | null = null
  /** What `createError` was before it was put in words. */
  createFailure: unknown = null
  loadedOn: number | null = null
  /** The connection whose Hermes turned out to have no `session.branch_stored`. */
  copiesMissingOn: number | null = null
  get error() { return this.createError ?? this.listError }

  /** Avoid fetching every profile's history on each Bot Chat activity update. */
  concerns(payload: unknown): boolean {
    const changes = sessionsChange(payload)
    if (!changes) return true
    const profiles = this.profiles
    for (const [profile, change] of changes) {
      if (!profiles.has(profile)) continue
      if (change.reshaped || !change.sessionIds.size) return true
      const botChat = this.gateway.contacts.find(bot => bot.kind === 'agent' && profileOf(bot) === profile)?.chatId
      for (const id of change.sessionIds) if (id !== botChat) return true
    }
    return false
  }
  last: string | null = null
  private profileChoice = owner
  get profiles() {
    const list = new Map([[owner, 'Default']])
    for (const contact of this.gateway.contacts) if (contact.kind === 'agent') list.set(profileOf(contact), contact.name)
    return list
  }
  get newProfile() {
    return this.profiles.has(this.profileChoice) ? this.profileChoice : owner
  }
  chooseProfile(profile: string) {
    if (!this.profiles.has(profile) || this.creating) return
    this.profileChoice = profile
    if (!this.gateway.isDemo) local.set(choiceKey(this.gateway.id), profile)
    this.createError = null
    this.changed()
  }

  constructor(private readonly gateway: GatewayModel) {
    super()
    const labels = gateway.isDemo ? null : local.getJSON<unknown>(prefKey(gateway.id), null)
    this.labels = isObject(labels) ? labels as Stored : {}
    this.sync = new WorkspaceSync(gateway, () => this.forSync(), records => this.adopt(records), () => this.changed())
    if (!gateway.isDemo) this.profileChoice = local.get(choiceKey(gateway.id)) || owner
    // Local text can be recovered immediately, even if this is an offline hard
    // reload. Only an authenticated listing can make a row attachable.
    for (const key of gateway.drafts.pendingIds()) {
      if (!key.startsWith(prefix)) continue
      const id = key.slice(prefix.length)
      const scoped = /^@([^:]+):(.+)$/.exec(id)
      const stored = scoped?.[2] ?? id
      if (!validId(stored) || stored.startsWith('@')) continue
      let profile = owner
      if (scoped) {
        try { profile = decodeURIComponent(scoped[1]) } catch { continue }
      }
      if (rowKey(profile, stored) === id) this.entries.set(id, { ...entry(stored, '', '', 0, profile), unavailable: true })
    }
  }

  get rows(): WorkspaceRow[] {
    const profiles = this.profiles
    return [...this.entries.values()].map((item) => {
      const thread = this.gateway.existingThread(sessionContact(item.id))
      const line = thread?.sidebar.line
      const first = item.title === 'New session' ? thread?.state.items.find((message) => message.content.kind === 'user')?.content : undefined
      const name = item.title === 'New session' && first?.kind === 'user' ? first.text.split('\n')[0].trim().slice(0, 80) : ''
      const label = this.labels[sessionContact(item.id)]
      const draft = this.gateway.drafts.text(sessionContact(item.id)).trim()
      const title = name || (item.title === 'New session' && draft ? draft.split('\n')[0].slice(0, 80) : item.title)
      return {
        ...item, title: str(label?.title)?.trim() || title, preview: line?.text || item.preview,
        profileLabel: profiles.get(item.profile), draft: !!draft || this.gateway.drafts.quotes(sessionContact(item.id)).length > 0 || this.gateway.drafts.outbox(sessionContact(item.id)).some((message) => message.outbox !== 'confirming'),
        updatedAt: line?.date ?? item.updatedAt, running: thread?.state.isRunning ?? item.running,
        pinned: label?.pinned === true, archived: label?.archived === true
      }
    })
  }

  private forSync(): WorkspaceLabel[] {
    return Object.entries(this.labels).flatMap(([key, value]) => {
      if (!key.startsWith(prefix) || !isObject(value)) return []
      const record = labelOf({ id: key.slice(prefix.length), title: value.generated ? undefined : value.title,
        pinned: value.pinned, archived: value.archived })
      return record ? [record] : []
    })
  }

  private adopt(records: WorkspaceLabel[]) {
    const latest = local.getJSON<unknown>(prefKey(this.gateway.id), null)
    if (isObject(latest)) this.labels = latest as Stored
    for (const { id, ...patch } of records) {
      const key = sessionContact(id)
      this.labels[key] = { ...this.labels[key], ...patch, ...(patch.title !== undefined ? { generated: false } : {}) }
    }
    if (records.length) local.setJSON(prefKey(this.gateway.id), this.labels)
  }

  /** Seen in the gateway's own list, so its ID means the same in every browser. */
  isListed(id: string): boolean {
    const row = this.entries.get(id)
    return this.loadedOn !== null && !!row?.storedId && !row.unavailable && !this.unpublished.has(id)
  }

  /** Still under the name a branch was given. */
  hasGeneratedName(id: string): boolean {
    return this.labels[sessionContact(id)]?.generated === true
  }

  /** A branch name can contain the original chat's preview. Never sync it automatically. */
  nameBranch(id: string, title: string) {
    this.change(id, { title, generated: true })
  }

  change(id: string, patch: Labels) {
    if (!this.entries.has(id)) return
    const key = sessionContact(id)
    if (!this.gateway.isDemo) {
      const latest = local.getJSON<unknown>(prefKey(this.gateway.id), null)
      if (isObject(latest)) this.labels = latest as Stored
    }
    this.labels[key] = { ...this.labels[key], ...patch, ...(patch.title !== undefined ? { generated: patch.generated === true } : {}) }
    if (!this.gateway.isDemo) local.setJSON(prefKey(this.gateway.id), this.labels)
    if (!patch.generated && (patch.title !== undefined || patch.pinned !== undefined || patch.archived !== undefined)) {
      this.sync.edit({ id, title: patch.title, pinned: patch.pinned, archived: patch.archived })
    }
    this.changed()
  }

  async loadMore(selected: string | null) {
    if (!this.hasMore || this.loading || this.creating) return
    await this.readList(selected, this.loadedOn === this.gateway.connection)
  }

  refresh(selected?: string | null) {
    return this.readList(selected, false)
  }

  private async readList(selected: string | null | undefined, append: boolean) {
    const { gateway } = this
    if (gateway.isDemo) return
    const link = gateway.onlineLink
    const generation = ++this.generation
    if (!link) {
      this.loading = false
      this.listError = 'Waiting for the gateway to reconnect.'
      this.changed()
      return
    }
    this.loading = true
    this.sync.onListRead()
    this.listError = null
    this.changed()
    const connection = gateway.connection
    const current = () => generation === this.generation && link === gateway.onlineLink && gateway.connection === connection
    const hasDraft = (key: string) => !!gateway.drafts.text(key).trim() || gateway.drafts.quotes(key).length > 0 || gateway.drafts.outbox(key).length > 0
    const keepEmpty = (id: string) => id === selected || this.labels[sessionContact(id)]?.createdHere === true || hasDraft(sessionContact(id))
    try {
      // Each profile has its own storage and live handle list. Publish the pair together.
      // A failed page must never clear a previously loaded list.
      const entries = new Map<string, WorkspaceRow>()
      const next = new Map<string, Continuation>()
      const profiles = this.profiles
      if (append) for (const [id, row] of this.entries) {
        if (profiles.has(row.profile) && !row.unavailable) entries.set(id, row)
      }
      const incomplete = new Set<string>()
      // A selected conversation can render as soon as its own profile answers.
      // Do not make it wait behind hundreds of older rows from another profile.
      const priority = selected && selected.startsWith('@') ? selected.split(':')[0] : null
      const order = [...profiles].sort(([a], [b]) => Number('@' + encodeURIComponent(b) === priority) - Number('@' + encodeURIComponent(a) === priority))
      for (const [profile, label] of order) {
        const botIds = new Set([...gateway.contacts, ...gateway.hiddenBots]
          .filter(c => c.kind === 'agent' && profileOf(c) === profile && c.chatId).map(c => c.chatId))
        const readPages = async (scope: 'stored' | 'live') => {
          const res = new Map<string, WorkspaceRow>()
          const key = profile + ':' + scope
          const continuation = append ? this.continuations.get(key) : undefined
          if (append && !continuation) return res
          if (continuation) next.set(key, continuation) // keep the cursor until all requests succeed
          const seen = new Set(continuation?.seen)
          let cursor = continuation?.cursor
          let remaining = append ? listBatch : this.pages
          do {
            const reply = await link.request('session.list', {
              profile, scope, picker: true, include_hidden: false, limit: scope === 'live' ? 200 : 100, ...(cursor ? { cursor } : {})
            })
            if (!current()) break
            for (const row of regularSessions(reply, profile, keepEmpty)) {
              if (botIds.has(row.storedId) || res.has(row.id)) continue
              res.set(row.id, row)
              if (selected === row.id && (!this.entries.has(selected) || this.entries.get(selected)?.unavailable)) {
                this.entries.set(selected, row)
                this.changed()
              }
            }
            cursor = str(field(reply, 'next_cursor'))
            if (!cursor || seen.has(cursor)) {
              cursor = undefined
              break
            }
            seen.add(cursor)
          } while (--remaining > 0)
          if (cursor) next.set(key, { cursor, seen })
          else next.delete(key)
          return res
        }
        // Either half can fail independently. Only two requests are ever outstanding.
        const results = await Promise.allSettled([readPages('stored'), readPages('live')])
        if (!current()) return
        // Several sessions gone at once is more often a gateway still starting than a clean-out: they
        // go only when it says so twice.
        const had = [...this.entries.values()].filter((row) => row.profile === profile && !row.unavailable && !this.unpublished.has(row.id)).length
        const emptied = !append && had > 1 && results.every((result) => result.status === 'fulfilled' && result.value.size === 0)
        if (emptied && !this.emptied.has(profile)) {
          this.emptied.add(profile)
          incomplete.add(profile)
          this.listError = label + ' · The gateway listed no sessions. The ones from before are still shown; try again to check.'
          continue
        }
        if (!append && results.every((result) => result.status === 'fulfilled')) this.emptied.delete(profile)
        for (const [index, result] of results.entries()) {
          if (result.status === 'rejected') {
            incomplete.add(profile)
            this.listError = label + ' · ' + describeError(result.reason)
            continue
          }
          for (const [id, row] of result.value) {
            const saved = entries.get(id)
            if (index === 0) row.stored = true
            else if (saved?.stored) {
              row.stored = true
              row.messages = saved.messages ?? row.messages
            }
            // Live summaries can omit the preview, title and last activity.
            if (saved && !saved.unavailable) {
              if (append && saved.running && !row.running) continue
              if (row.title === 'New session' || row.title === row.preview) row.title = saved.title
              row.preview ||= saved.preview
              row.updatedAt = Math.max(saved.updatedAt, row.updatedAt)
            }
            entries.set(id, row)
          }
        }
        if (this.loadedOn === null && profiles.size > 1 && entries.size) {
          for (const [id, row] of entries) this.entries.set(id, row)
          this.changed()
        }
      }
      // While stored and live are read a conversation can move between them. Keep
      // the visible or unsent one intact. Do not trust an arbitrary URL as a session.
      for (const [id, previous] of this.entries) {
        if (entries.has(id)) {
          this.unpublished.delete(id)
          continue
        }
        const key = sessionContact(id)
        if (!profiles.has(previous.profile)) {
          if (hasDraft(key)) entries.set(id, { ...previous, unavailable: true })
          continue
        }
        const thread = gateway.existingThread(key)
        if (incomplete.has(previous.profile) || this.unpublished.has(id) || gateway.visibleContactId === key || thread?.state.isRunning || selected === id) {
          entries.set(id, previous)
        } else if (hasDraft(key)) {
          entries.set(id, { ...previous, unavailable: !thread?.isAttached })
        }
      }
      if (this.last && !entries.has(this.last)) this.last = null
      if (append && [...this.continuations].some(([key, page]) => next.get(key) !== page)) this.pages += listBatch
      this.continuations = next
      this.entries = entries
      this.loadedOn = connection
    } catch (error) {
      if (current()) this.listError = describeError(error)
    } finally {
      if (generation === this.generation) {
        this.loading = false
        this.changed()
      }
    }
  }

  /** A start turned down before anything was asked of the gateway. */
  refuseStart(problem: string): string {
    this.createError = problem
    this.createFailure = null
    this.changed()
    return problem
  }

  /**
   * On the profile picked for new sessions, or on `profile` without changing that choice. Only for a
   * session that has something to hold: a first message (`newSession.ts`) or a branch. `start.key`
   * names this start; `again`, that an earlier try with it may have made the session.
   */
  async create(profile = this.newProfile, start?: { key: string; again: boolean }): Promise<string | null> {
    if (this.creating) return null
    const { gateway } = this
    const link = gateway.onlineLink
    const connection = gateway.connection
    this.creating = true
    this.createError = null
    this.createFailure = null
    this.changed()
    try {
      if (!this.profiles.has(profile)) throw new Error('This profile is no longer on the gateway.')
      let opened: Opened | undefined
      if (!gateway.isDemo) {
        if (!link) throw new Error('Reconnect before starting a session.')
        // No title lookup, no hidden flag and no Bot Chat registration.
        // The web gateway uses the canonical contract. A retry must carry the same
        // request_id through the channel, including after a lost resume response.
        const params: CanonicalCreateParams = { profile, source: 'tui', hidden: false, follow_profile_config: true }
        if (start) params.request_id = start.key
        opened = openedFrom(await link.request('session.create', { ...params }))
        if (!this.profiles.has(profile) || gateway.onlineLink !== link || connection !== gateway.connection) throw new Error('Connection changed. Refresh the session list.')
      }
      const storedId = opened?.storedId || opened?.sessionId || crypto.randomUUID()
      const id = rowKey(profile, storedId)
      if (!validId(storedId) || storedId.startsWith('@') || (this.entries.has(id) && !start?.again) || gateway.contacts.some((bot) => bot.chatId === storedId && profileOf(bot) === profile)) throw new Error('The gateway did not create a distinct session.')
      if (!gateway.isDemo) this.unpublished.add(id)
      this.entries.set(id, entry(storedId, '', '', Date.now(), profile))
      this.change(id, { createdHere: true })
      this.attach(id, opened)
      return id
    } catch (error) {
      this.createFailure = error
      this.createError = error instanceof GatewayRPCError && error.reason === 'invalid_params'
        ? 'Hermes rejected the session settings. Your message is still here. Check the selected profile and try again.'
        : describeError(error)
      return null
    } finally {
      this.creating = false
      this.changed()
    }
  }

  copiesAreMissing(connection: number) {
    this.copiesMissingOn = connection
    this.changed()
  }

  /** Lists the copy Hermes made of `from` (`sessionCopy.ts`). A retried copy can be listed already. */
  addCopy(from: WorkspaceRow, storedId: string, messages: number, title: string): string | null {
    const id = rowKey(from.profile, storedId)
    if (!validId(storedId) || storedId.startsWith('@') || id === from.id || !this.profiles.has(from.profile) || this.gateway.contacts.some((bot) => bot.chatId === storedId && profileOf(bot) === from.profile)) return null
    const known = this.entries.get(id)
    if (!known || known.unavailable) {
      this.unpublished.add(id)
      this.entries.set(id, { ...entry(storedId, '', from.preview, Date.now(), from.profile), stored: true, messages })
    }
    // The original's name can be its first words, so this one isn't synced until you change it.
    if (!this.labels[sessionContact(id)]?.title) this.change(id, { title, generated: true })
    this.changed()
    return id
  }

  /** Only an id returned by this gateway, for this profile, can become an open chat. */
  attach(id: string, opened?: Opened) {
    const row = this.entries.get(id)
    if (!row?.storedId || row.unavailable || !this.profiles.has(row.profile)) return
    const gateway = this.gateway
    const key = sessionContact(id)
    if (!gateway.sessionContacts.has(key)) {
      gateway.sessionContacts.set(key, makeContact({ id: key, name: 'Session', chatId: row.storedId, details: { profile: row.profile } }))
    }
    const thread = gateway.thread(key)
    if (gateway.isDemo) {
      if (!thread.isDemo) thread.showDemoChat(new ThreadState())
    } else if (opened) thread.attachOpened(opened)
    else if (thread.needsOpening) thread.open(row.storedId)
    this.last = id
  }
}
