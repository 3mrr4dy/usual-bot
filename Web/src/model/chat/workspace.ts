/** Regular, visible Hermes sessions, kept separate from each profile's hidden Bot Chat. */
import { describeError } from '@/gateway/errors'
import { field, isObject, rows, str } from '@/gateway/json'
import { local } from '@/lib/storage'
import { makeContact } from '@/model/contact'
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
}

const profile = 'default'
const prefix = 'session:'
export const sessionContact = (id: string) => prefix + id
const interactiveSources = new Set(['web', 'webui', 'webapp', 'tui', 'cli', 'desktop', 'local', 'gui'])
const validId = (id: string | undefined): id is string => !!id?.trim() && id !== '.' && id !== '..' && !id.includes('/')
const prefKey = (gateway: string) => `sessionWorkspace.${gateway}`
GatewayStore.onWipe((gateway) => local.set(prefKey(gateway), null))
type Labels = Partial<Pick<WorkspaceRow, 'title' | 'pinned' | 'archived'>>
type Stored = Record<string, Labels>

function entry(id: string, title: string, preview: string, updatedAt: number): WorkspaceRow {
  return { id, title: title.trim() || preview.trim().slice(0, 80) || 'New session', preview, updatedAt, pinned: false, archived: false, running: false, profile }
}

/** Only list interactive conversations. Never open a hidden Bot Chat, integration or job by its URL. */
export function regularSessions(result: unknown): WorkspaceRow[] {
  const sessions = field(result, 'sessions')
  if (!Array.isArray(sessions)) throw new Error('The gateway did not return a session list.')
  const found = new Map<string, WorkspaceRow>()
  for (const row of rows(sessions)) {
    if (!isObject(row) || row.hidden || row.archived || row.title === 'Bot Chat' || !interactiveSources.has(str(row.source) ?? '')) continue
    if (row.message_count === 0 && !str(row.title)?.trim() && !str(row.preview)?.trim()) continue
    const id = str(row.resolved_id) || str(row.id)
    if (!validId(id) || found.has(id)) continue
    const timestamp = Number(row.last_active_at ?? row.last_active ?? row.started_at)
    const item = entry(id, str(row.title) || str(row.root_title) || '', str(row.preview) || '', Number.isFinite(timestamp) ? timestamp * 1000 : 0)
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
  constructor(private readonly gateway: GatewayModel) {
    super()
    const labels = gateway.isDemo ? null : local.getJSON<unknown>(prefKey(gateway.id), null)
    this.labels = isObject(labels) ? labels as Stored : {}
  }

  get rows(): WorkspaceRow[] {
    return [...this.entries.values()].map((item) => {
      const thread = this.gateway.existingThread(sessionContact(item.id))
      const line = thread?.sidebar.line
      const first = thread?.state.items.find((message) => message.content.kind === 'user')?.content
      const name = item.title === 'New session' && first?.kind === 'user' ? first.text.split('\n')[0].trim().slice(0, 80) : ''
      const label = this.labels[sessionContact(item.id)]
      return {
        ...item, title: str(label?.title)?.trim() || name || item.title, preview: line?.text ?? item.preview,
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

  async refresh() {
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
    try {
      // Hermes lists open local sessions separately from closed conversations. A second
      // browser may still have a session open when this browser reloads.
      const entries = new Map<string, WorkspaceRow>()
      const seen = new Set<string>()
      let cursor: string | undefined
      do {
        const reply = await link.request('session.list', {
          profile, scope: 'stored', picker: true, include_hidden: false, limit: 100, ...(cursor ? { cursor } : {})
        })
        if (generation !== this.generation || link !== gateway.onlineLink) return
        for (const row of regularSessions(reply)) if (!entries.has(row.id)) entries.set(row.id, row)
        cursor = str(field(reply, 'next_cursor'))
        if (!cursor || seen.has(cursor)) break
        seen.add(cursor)
      } while (seen.size < 5)
      const live = await link.request('session.list', { profile, scope: 'live', picker: true, include_hidden: false, limit: 200 })
      if (generation !== this.generation || link !== gateway.onlineLink) return
      for (const row of regularSessions(live)) entries.set(row.id, row)
      // A new session may have no stored row until its first prompt.
      for (const id of this.unpublished) {
        const draft = this.entries.get(id)
        if (entries.has(id) || !draft) this.unpublished.delete(id)
        else entries.set(id, draft)
      }
      if (this.last && !entries.has(this.last)) this.last = null
      this.entries = entries
    } catch (error) {
      if (generation === this.generation) this.error = describeError(error)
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
    this.creating = true
    this.error = null
    this.changed()
    try {
      let opened: Opened | undefined
      if (!gateway.isDemo) {
        if (!link) throw new Error('Reconnect before starting a session.')
        // No title lookup, no hidden flag and no Bot Chat registration.
        opened = openedFrom(await link.request('session.create', { profile, source: 'tui', hidden: false, follow_profile_config: true }))
        if (gateway.onlineLink !== link) throw new Error('Connection changed. Refresh the session list.')
      }
      const id = opened?.storedId || opened?.sessionId || crypto.randomUUID()
      if (!validId(id) || this.entries.has(id) || gateway.contacts.some((bot) => bot.chatId === id)) throw new Error('The gateway did not create a distinct session.')
      if (!gateway.isDemo) this.unpublished.add(id)
      this.entries.set(id, entry(id, '', '', Date.now()))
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
    if (!this.entries.has(id)) return
    const gateway = this.gateway
    const key = sessionContact(id)
    if (!gateway.sessionContacts.has(key)) {
      gateway.sessionContacts.set(key, makeContact({ id: key, name: 'Session', chatId: id, details: { profile } }))
    }
    const thread = gateway.thread(key)
    if (gateway.isDemo) {
      if (!thread.isDemo) thread.showDemoChat(new ThreadState())
    } else if (opened) thread.attachOpened(opened)
    else if (thread.needsOpening) thread.open(id)
    this.last = id
  }
}
