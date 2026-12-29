/** Regular, visible Hermes sessions, kept separate from each profile's hidden Bot Chat. */
import { describeError } from '@/gateway/errors'
import { field, isObject, rows, str } from '@/gateway/json'
import { local } from '@/lib/storage'
import { makeContact, profileOf } from '@/model/contact'
import { openedFrom, type Opened } from '@/model/chat/botChat'
import { ThreadState } from '@/model/chat/threadState'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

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
}

const owner = 'default'
// Keep existing owner URLs and draft keys. Other profiles can have the same stored id.
const rowKey = (profile: string, storedId: string) => profile === owner ? storedId : '@' + encodeURIComponent(profile) + ':' + storedId
const prefix = 'session:'
export const sessionContact = (id: string) => prefix + id
const interactiveSources = new Set(['web', 'webui', 'webapp', 'tui', 'cli', 'desktop', 'local', 'gui'])
const validId = (id: string | undefined): id is string => !!id?.trim() && id !== '.' && id !== '..' && !id.includes('/')
const prefKey = (gateway: string) => `sessionWorkspace.${gateway}`
GatewayStore.onWipe((gateway) => local.set(prefKey(gateway), null))
type Labels = Partial<Pick<WorkspaceRow, 'title' | 'pinned' | 'archived'>> & { createdHere?: boolean }
type Stored = Record<string, Labels>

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
  private entries = new Map<string, WorkspaceRow>()
  private unpublished = new Set<string>()
  private labels: Stored
  private generation = 0
  creating = false
  loading = false
  error: string | null = null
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
    this.changed()
  }

  constructor(private readonly gateway: GatewayModel) {
    super()
    const labels = gateway.isDemo ? null : local.getJSON<unknown>(prefKey(gateway.id), null)
    this.labels = isObject(labels) ? labels as Stored : {}
  }

  get rows(): WorkspaceRow[] {
    const profiles = this.profiles
    return [...this.entries.values()].map((item) => {
      const thread = this.gateway.existingThread(sessionContact(item.id))
      const line = thread?.sidebar.line
      const first = thread?.state.items.find((message) => message.content.kind === 'user')?.content
      const name = item.title === 'New session' && first?.kind === 'user' ? first.text.split('\n')[0].trim().slice(0, 80) : ''
      const label = this.labels[sessionContact(item.id)]
      const draft = this.gateway.drafts.text(sessionContact(item.id)).trim()
      const title = name || (item.title === 'New session' && draft ? draft.split('\n')[0].slice(0, 80) : item.title)
      return {
        ...item, title: str(label?.title)?.trim() || title, preview: line?.text || item.preview,
        profileLabel: profiles.get(item.profile), draft: !!draft || this.gateway.drafts.quotes(sessionContact(item.id)).length > 0,
        updatedAt: line?.date ?? item.updatedAt, running: thread?.state.isRunning ?? item.running,
        pinned: label?.pinned === true, archived: label?.archived === true
      }
    })
  }

  change(id: string, patch: Labels) {
    if (!this.entries.has(id)) return
    const key = sessionContact(id)
    this.labels[key] = { ...this.labels[key], ...patch }
    if (!this.gateway.isDemo) local.setJSON(prefKey(this.gateway.id), this.labels)
    this.changed()
  }

  async refresh(selected?: string | null) {
    const { gateway } = this
    if (gateway.isDemo) return
    const link = gateway.onlineLink
    const generation = ++this.generation
    if (!link) {
      this.loading = false
      this.error = 'Waiting for the gateway to reconnect.'
      this.changed()
      return
    }
    this.loading = true
    this.error = null
    this.changed()
    const connection = gateway.connection
    const current = () => generation === this.generation && link === gateway.onlineLink && gateway.connection === connection
    const hasDraft = (key: string) => !!gateway.drafts.text(key).trim() || gateway.drafts.quotes(key).length > 0 || gateway.drafts.outbox(key).length > 0
    const keepEmpty = (id: string) => id === selected || this.labels[sessionContact(id)]?.createdHere === true || hasDraft(sessionContact(id))
    try {
      // Each profile has its own storage and live handle list. Publish the pair together.
      // A failed page must never clear a previously loaded list.
      const entries = new Map<string, WorkspaceRow>()
      const profiles = this.profiles
      const incomplete = new Set<string>()
      for (const [profile, label] of profiles) {
        const seen = new Set<string>()
        let cursor: string | undefined
        try {
          do {
            const reply = await link.request('session.list', {
              profile, scope: 'stored', picker: true, include_hidden: false, limit: 100, ...(cursor ? { cursor } : {})
            })
            if (!current()) return
            for (const row of regularSessions(reply, profile, keepEmpty)) if (!entries.has(row.id)) entries.set(row.id, row)
            cursor = str(field(reply, 'next_cursor'))
            if (!cursor || seen.has(cursor)) break
            seen.add(cursor)
          } while (seen.size < 5)
          const live = await link.request('session.list', { profile, scope: 'live', picker: true, include_hidden: false, limit: 200 })
          if (!current()) return
          for (const row of regularSessions(live, profile, keepEmpty)) entries.set(row.id, row)
        } catch (error) {
          if (!current()) return
          incomplete.add(profile)
          this.error = label + ' · ' + describeError(error)
        }
      }
      // While stored and live are read a conversation can move between them. Keep
      // the visible or unsent one intact. Do not trust an arbitrary URL as a session.
      for (const [id, previous] of this.entries) {
        if (entries.has(id)) {
          this.unpublished.delete(id)
          continue
        }
        if (!profiles.has(previous.profile)) continue
        const key = sessionContact(id)
        const thread = gateway.existingThread(key)
        if (incomplete.has(previous.profile) || this.unpublished.has(id) || gateway.visibleContactId === key || thread?.state.isRunning || selected === id) {
          entries.set(id, previous)
        } else if (hasDraft(key)) {
          entries.set(id, { ...previous, unavailable: !thread?.isAttached })
        }
      }
      if (this.last && !entries.has(this.last)) this.last = null
      this.entries = entries
    } catch (error) {
      if (current()) this.error = describeError(error)
    } finally {
      if (generation === this.generation) {
        this.loading = false
        this.changed()
      }
    }
  }

  async create(): Promise<string | null> {
    if (this.creating) return null
    const { gateway } = this
    const link = gateway.onlineLink
    const profile = this.newProfile
    const connection = gateway.connection
    this.creating = true
    this.error = null
    this.changed()
    try {
      let opened: Opened | undefined
      if (!gateway.isDemo) {
        if (!link) throw new Error('Reconnect before starting a session.')
        // No title lookup, no hidden flag and no Bot Chat registration.
        opened = openedFrom(await link.request('session.create', { profile, source: 'tui', hidden: false, follow_profile_config: true }))
        if (gateway.onlineLink !== link || connection !== gateway.connection) throw new Error('Connection changed. Refresh the session list.')
      }
      const storedId = opened?.storedId || opened?.sessionId || crypto.randomUUID()
      const id = rowKey(profile, storedId)
      if (!validId(storedId) || storedId.startsWith('@') || this.entries.has(id) || gateway.contacts.some((bot) => bot.chatId === storedId)) throw new Error('The gateway did not create a distinct session.')
      if (!gateway.isDemo) this.unpublished.add(id)
      this.entries.set(id, entry(storedId, '', '', Date.now(), profile))
      this.change(id, { createdHere: true })
      this.attach(id, opened)
      return id
    } catch (error) {
      this.error = describeError(error)
      return null
    } finally {
      this.creating = false
      this.changed()
    }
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
