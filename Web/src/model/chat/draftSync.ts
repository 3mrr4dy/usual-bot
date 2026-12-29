/**
 * Per-browser opt-in to sharing the unsent text of standalone Sessions through this account's own
 * server (`shared/sessionDrafts.ts`). Off until asked. Only sessions the gateway lists take part, and
 * only what's typed in their message box: no quotes, files or messages waiting to send, no Bot's
 * chat, and not the copied conversation a branch starts with.
 *
 * Each draft remembers the server revision it was last the same as. Text changed only elsewhere
 * replaces this browser's; text changed in both places is a conflict, and both stay until you choose.
 */
import { type DraftChange, type DraftRecord, type DraftSyncRequest, type DraftSyncResponse, draftBytes, isDraftKey, maxDraftBatch, maxDraftBytes } from '@shared/sessionDrafts'
import { local } from '@/lib/storage'
import { sessionContact, workspaceOf } from '@/model/chat/workspace'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

const choiceKey = (gateway: string) => 'draftSync.' + gateway
const basesKey = (gateway: string) => 'draftSyncBases.' + gateway
const hereKey = (gateway: string) => 'draftSyncHere.' + gateway

const inUse = new Map<string, DraftSync>()
GatewayStore.onWipe((id) => {
  inUse.get(id)?.stop()
  inUse.delete(id)
  for (const key of [choiceKey, basesKey, hereKey]) local.set(key(id), null)
})

interface Choice {
  userId: string
  provider: string
  epoch: string | null
  /** Asked to delete the server's copies, and not yet told it did. */
  deleting?: boolean
}

/** The server revision a draft was last the same as, and that text's hash. */
interface Base {
  revision: number
  hash: string
}

/** `local`: the hash of the text this browser kept with it. Another tab may have written a newer text since. */
type SavedBases = { epoch: string | null; drafts: Record<string, Base & { local: string }> }

export interface DraftConflict {
  /** The other browser's text. */
  text: string
  revision: number
  updatedAt: number
}

export type DraftChoice = 'mine' | 'theirs' | 'both'

const none: Base = { revision: 0, hash: '' }

/** 53 bits (cyrb53) and the length: enough to tell a text from its next version. Empty stays empty. */
function hashOf(text: string): string {
  if (text === '') return ''
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}.${text.length}`
}

class Refused extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

export class DraftSync extends Observable {
  busy = false
  problem: string | null = null
  /** Sessions whose draft is over the size the server takes: they stay in this browser. */
  tooLong = 0
  readonly conflicts = new Map<string, DraftConflict>()
  private bases = new Map<string, Base>()
  /** The server's records as last read, texts included. */
  private remote = new Map<string, DraftRecord & { text: string }>()
  private since = 0
  private epoch: string | null = null
  private generation = 0
  private again = false
  private active = true
  private soon: ReturnType<typeof setTimeout> | undefined
  /** Shown by the switch, so a choice made in another tab redraws it. */
  private shownOn = false

  constructor(private readonly gateway: GatewayModel) {
    super()
    if (gateway.isDemo) return
    inUse.get(gateway.id)?.stop()
    inUse.set(gateway.id, this)
    this.shownOn = this.enabled
  }

  /** Read each time: another tab can turn it off, or sign out. */
  private get choice(): Choice | null {
    const { gateway } = this
    const { userId, provider, signedIn } = gateway.summary
    if (!this.active || gateway.isDemo || !signedIn || !userId || !provider) return null
    const saved = local.getJSON<Choice | null>(choiceKey(gateway.id), null)
    return saved && saved.userId === userId && saved.provider === provider ? saved : null
  }

  get enabled(): boolean {
    const choice = this.choice
    return choice !== null && !choice.deleting
  }

  /** The server hasn't confirmed deleting its copies. */
  get deleting(): boolean {
    return this.choice?.deleting === true
  }

  private choose(choice: Partial<Choice> | null) {
    const { userId, provider } = this.gateway.summary
    local.setJSON(choiceKey(this.gateway.id), choice === null ? undefined : { userId, provider, epoch: null, ...choice })
    this.shownOn = this.enabled
  }

  stop() {
    this.active = false
    clearTimeout(this.soon)
    this.reset()
    this.conflicts.clear()
    this.changed()
  }

  private reset() {
    this.generation++
    this.busy = false
    this.again = false
    this.tooLong = 0
    this.bases.clear()
    this.remote.clear()
    this.since = 0
    this.epoch = null
  }

  /** Off leaves the server's copies for your other browsers; `deleteEverywhere` takes those too. */
  setEnabled(on: boolean) {
    if (on === this.enabled) return
    this.reset()
    this.problem = null
    // Unresolved ones stay on screen: turning this off mustn't lose the other text.
    if (on) {
      const { drafts } = this.gateway
      // A branch made before this was here starts with its conversation's words too.
      for (const key of drafts.pendingIds()) {
        const id = key.slice(sessionContact('').length)
        if (key.startsWith(sessionContact('')) && drafts.text(key).trim() && workspaceOf(this.gateway).hasGeneratedName(id)) this.keepHere(id)
      }
      this.choose({})
      if (!this.enabled) this.problem = 'Draft sync couldn’t be turned on. Sign in to this gateway and allow this site to keep data, then try again.'
    } else {
      this.choose(null)
      local.set(basesKey(this.gateway.id), null)
    }
    this.changed()
    if (this.enabled) void this.refresh()
  }

  /** Off in every browser, with the server's copies deleted. Each browser's own text stays. */
  async deleteEverywhere(): Promise<void> {
    if (!this.choice) return
    this.reset()
    this.conflicts.clear()
    this.problem = null
    this.choose({ deleting: true })
    local.set(basesKey(this.gateway.id), null)
    const generation = this.generation
    this.busy = true
    this.changed()
    try {
      const { userId, provider } = this.gateway.summary
      await this.call('DELETE', { userId, provider })
      if (generation === this.generation && this.deleting) this.choose(null)
    } catch {
      if (generation === this.generation) this.problem = 'Draft sync is off in this browser, but the server’s copies couldn’t be deleted. Try again when connected.'
    } finally {
      if (generation === this.generation) {
        this.busy = false
        this.changed()
      }
    }
  }

  /** A branch's first draft is a copy of another conversation, so it never leaves this browser. */
  keepHere(id: string) {
    if (this.gateway.isDemo) return
    const kept = this.here()
    if (!kept.includes(id)) local.setJSON(hereKey(this.gateway.id), [...kept, id].slice(-500))
  }

  private here(): string[] {
    const kept = local.getJSON<unknown>(hereKey(this.gateway.id), [])
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : []
  }

  /** Follows what's typed in the open session, and reads what other browsers wrote while the page shows. */
  watch(id: string | null): () => void {
    if (this.gateway.isDemo) return () => {}
    const { drafts } = this.gateway
    const entry = id === null ? null : drafts.entry(sessionContact(id))
    let text = entry?.text
    let saving: ReturnType<typeof setTimeout> | undefined
    const off = entry?.subscribe(() => {
      if (entry.text === text) return
      text = entry.text
      // Sent or cleared: what's typed next is yours, not the branch's copy.
      if (id !== null && !text.trim()) this.release(id)
      if (!this.enabled) return
      clearTimeout(saving)
      saving = setTimeout(() => id !== null && this.keep([id]), 600)
      this.refreshSoon()
    })
    const look = () => {
      // As the page goes away too, so the last words are on the server before another browser opens.
      void this.refresh()
    }
    const stored = () => {
      if (this.enabled === this.shownOn) return
      this.shownOn = this.enabled
      this.reset()
      this.changed()
      look()
    }
    const timer = setInterval(() => !document.hidden && look(), 15_000)
    document.addEventListener('visibilitychange', look)
    window.addEventListener('storage', stored)
    look()
    return () => {
      off?.()
      clearTimeout(saving)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
      window.removeEventListener('storage', stored)
      // Leaving it: what's waiting goes now.
      look()
    }
  }

  private release(id: string) {
    const kept = this.here()
    if (kept.includes(id)) local.setJSON(hereKey(this.gateway.id), kept.filter((item) => item !== id))
  }

  private refreshSoon() {
    clearTimeout(this.soon)
    this.soon = setTimeout(() => void this.refresh(), 1500)
  }

  private text(id: string): string {
    const text = this.gateway.drafts.text(sessionContact(id))
    return text.trim() ? text : ''
  }

  private base(id: string): Base {
    let base = this.bases.get(id)
    if (!base) {
      const saved = local.getJSON<Partial<SavedBases> | null>(basesKey(this.gateway.id), null)
      const kept = saved?.epoch === this.choice?.epoch ? saved?.drafts?.[id] : undefined
      // Only with the very text it was kept with. Otherwise it's unknown, and a difference asks you.
      base = kept && kept.local === hashOf(this.text(id)) ? { revision: kept.revision, hash: kept.hash } : none
      this.bases.set(id, base)
    }
    return base
  }

  /** Writes a draft and its base together, so a reload never pairs one with another's. */
  private keep(ids: string[]) {
    if (ids.length === 0 || !this.enabled) return
    this.gateway.drafts.save()
    const epoch = this.choice?.epoch ?? null
    const saved = local.getJSON<Partial<SavedBases> | null>(basesKey(this.gateway.id), null)
    const drafts = { ...(saved?.epoch === epoch ? saved.drafts : {}) }
    for (const id of ids) {
      const base = this.base(id)
      if (base.revision === 0 && base.hash === '') delete drafts[id]
      else drafts[id] = { ...base, local: hashOf(this.text(id)) }
    }
    local.setJSON(basesKey(this.gateway.id), { epoch, drafts } satisfies SavedBases)
  }

  /** The sessions that take part: listed by the gateway, so their IDs mean the same in every browser. */
  private sessions() {
    const workspace = workspaceOf(this.gateway)
    const here = new Set(this.here())
    return workspace.rows.flatMap((row) => (row.storedId && !here.has(row.id) && workspace.isListed(row.id) && isDraftKey(row.profile, row.storedId) ? [{ id: row.id, profile: row.profile, session: row.storedId }] : []))
  }

  private changes(): { id: string; change: DraftChange }[] {
    let tooLong = 0
    const found: { id: string; change: DraftChange }[] = []
    for (const { id, profile, session } of this.sessions()) {
      if (this.conflicts.has(id)) continue
      const text = this.text(id)
      const base = this.base(id)
      if (hashOf(text) === base.hash) continue
      if (draftBytes(text) > maxDraftBytes) tooLong++
      else found.push({ id, change: { profile, session, text, base: base.revision } })
    }
    this.tooLong = tooLong
    // Cleared and shorter ones first: they make the room a full server needs for the rest.
    return found.sort((a, b) => a.change.text.length - b.change.text.length).slice(0, maxDraftBatch)
  }

  async refresh(): Promise<void> {
    if (!this.enabled) return
    if (this.busy) {
      this.again = true
      return
    }
    clearTimeout(this.soon)
    const generation = this.generation
    const current = () => generation === this.generation && this.enabled
    this.busy = true
    this.changed()
    try {
      // Every draft there can be fits in this many; past it, the next read carries on.
      for (let round = 0; round < 40; round++) {
        this.again = false
        const sent = this.changes()
        const { userId = '', provider = '' } = this.gateway.summary
        const body: DraftSyncRequest = { userId, provider, epoch: this.choice?.epoch ?? null, since: this.since, changes: sent.map((item) => item.change) }
        const answer = (await this.call('POST', body)) as DraftSyncResponse | null
        if (!current()) return
        if (typeof answer?.epoch !== 'string' || !Array.isArray(answer.drafts)) throw new Error()
        this.adopt(answer, sent)
        if (sent.length === 0 && !this.again) break
      }
      this.problem = null
    } catch (error) {
      if (!current()) return
      const code = error instanceof Refused ? error.code : ''
      if (code === 'drafts_deleted') {
        this.reset()
        this.choose(null)
        local.set(basesKey(this.gateway.id), null)
        this.problem = 'Synced drafts were deleted from the server, so draft sync is off here too. What you wrote in this browser is still here.'
        this.changed()
      } else {
        this.problem =
          code === 'draft_limit'
            ? 'The server has no room for more synced drafts. Send or clear some; the rest stay in this browser.'
            : 'Couldn’t sync drafts. They’re kept in this browser. Try again when connected.'
      }
    } finally {
      if (generation === this.generation) {
        this.busy = false
        this.changed()
      }
    }
  }

  private async call(method: 'POST' | 'DELETE', body: object): Promise<unknown> {
    const response = await fetch('/api/gateways/' + encodeURIComponent(this.gateway.id) + '/session-drafts', {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000)
    })
    if (response.status === 204) return null
    const answer: unknown = await response.json().catch(() => null)
    if (!response.ok) throw new Refused(String((answer as { error?: unknown } | null)?.error ?? ''))
    return answer
  }

  private adopt({ epoch, drafts }: DraftSyncResponse, sent: { id: string; change: DraftChange }[]) {
    if (this.choice?.epoch !== epoch) this.choose({ epoch })
    if (this.epoch !== epoch) this.remote.clear()
    this.epoch = epoch
    const records = new Map<string, DraftRecord & { text: string }>()
    for (const record of drafts) {
      const key = record.profile + '\n' + record.session
      const text = record.text ?? this.remote.get(key)?.text
      if (text === undefined) continue
      records.set(key, { ...record, text })
      this.since = Math.max(this.since, record.revision)
    }
    this.remote = records

    const wrote = new Map(sent.map((item) => [item.id, item.change.text]))
    const touched: string[] = []
    for (const { id, profile, session } of this.sessions()) {
      const record = records.get(profile + '\n' + session)
      const before = this.base(id)
      if (this.merge(id, record, wrote.get(id)) || this.base(id) !== before) touched.push(id)
    }
    this.keep(touched)
  }

  /** Brings one session up to `record`. `wrote`: what this request sent for it. True when its text changed. */
  private merge(id: string, record: (DraftRecord & { text: string }) | undefined, wrote: string | undefined): boolean {
    const base = this.base(id)
    if (!record) {
      // Aged out on the server. This browser's text stays, and goes back only once it's changed.
      if (base.revision !== 0) this.bases.set(id, { revision: 0, hash: base.hash })
      return false
    }
    if (record.revision <= base.revision) return false
    const text = this.text(id)
    const seen = { revision: record.revision, hash: hashOf(record.text) }
    // The same words, or the ones just sent, with anything typed since still to go.
    if (record.text === text || record.text === wrote || record.text === '') {
      const unchanged = hashOf(text) === base.hash
      this.conflicts.delete(id)
      this.bases.set(id, seen)
      if (record.text !== '' || text === '' || !unchanged || wrote !== undefined) return false
      // Sent or cleared in the other browser, and not touched here since.
      this.gateway.drafts.setText(sessionContact(id), '')
      return true
    }
    if (hashOf(text) === base.hash && !this.conflicts.has(id)) {
      this.bases.set(id, seen)
      this.gateway.drafts.setText(sessionContact(id), record.text)
      return true
    }
    this.conflicts.set(id, { text: record.text, revision: record.revision, updatedAt: record.updatedAt })
    return false
  }

  /** Settles a conflict as you chose. False when the other text has changed since it was shown. */
  resolve(id: string, choice: DraftChoice, shown: DraftConflict): boolean {
    const conflict = this.conflicts.get(id)
    if (!conflict || conflict.revision !== shown.revision) return false
    const key = sessionContact(id)
    const mine = this.text(id)
    if (choice === 'theirs') this.gateway.drafts.setText(key, conflict.text)
    if (choice === 'both') this.gateway.drafts.setText(key, mine ? `${mine.trimEnd()}\n\n${conflict.text}` : conflict.text)
    this.conflicts.delete(id)
    this.bases.set(id, { revision: conflict.revision, hash: hashOf(conflict.text) })
    this.gateway.drafts.save()
    this.keep([id])
    this.changed()
    void this.refresh()
    return true
  }
}

const syncs = new WeakMap<GatewayModel, DraftSync>()

export function draftSyncOf(gateway: GatewayModel): DraftSync {
  let sync = syncs.get(gateway)
  if (!sync) {
    sync = new DraftSync(gateway)
    syncs.set(gateway, sync)
  }
  return sync
}
