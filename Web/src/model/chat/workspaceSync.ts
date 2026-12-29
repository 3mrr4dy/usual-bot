/** Per-browser opt-in to sharing a session's explicit labels. The session list always comes from Hermes. */
import { labelOf, maxLabelBatch, type LabelRequest, type WorkspaceLabel } from '@shared/sessionLabels'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'

const key = (id: string) => 'workspaceSync.' + id
const inUse = new Map<string, WorkspaceSync>()
GatewayStore.onWipe(id => {
  inUse.get(id)?.stop()
  inUse.delete(id)
  local.set(key(id), null)
})

interface Saved {
  userId: string
  provider: string
  pending: WorkspaceLabel[]
  importing: boolean
}

export class WorkspaceSync {
  enabled = false
  busy = false
  problem: string | null = null
  private importing = false
  private pending = new Map<string, WorkspaceLabel>()
  private generation = 0
  private last = 0
  private readonly userId: string
  private readonly provider: string
  private active = true

  constructor(
    private readonly gateway: GatewayModel,
    private readonly snapshot: () => WorkspaceLabel[],
    private readonly merge: (incoming: WorkspaceLabel[]) => void,
    private readonly notify: () => void
  ) {
    const { id, isDemo, summary } = gateway
    this.userId = summary.userId ?? ''
    this.provider = summary.provider ?? ''
    if (isDemo) return
    inUse.get(id)?.stop()
    inUse.set(id, this)
    const saved = local.getJSON<Saved | null>(key(id), null)
    if (!saved || !this.userId || saved.userId !== this.userId || saved.provider !== this.provider) return
    this.enabled = true
    this.importing = saved.importing === true
    if (Array.isArray(saved.pending)) {
      for (const value of saved.pending) {
        const label = labelOf(value)
        if (label) this.pending.set(label.id, label)
      }
    }
  }

  private valid() {
    const { summary } = this.gateway
    return this.active && !this.gateway.isDemo && summary.signedIn && !!this.userId && this.userId === summary.userId &&
      !!this.provider && this.provider === summary.provider
  }

  stop() {
    this.active = false
    this.enabled = false
    this.generation++
    this.pending.clear()
  }

  private save() {
    if (!this.valid()) return
    local.setJSON(key(this.gateway.id), !this.enabled ? undefined : {
      provider: this.provider, userId: this.userId, pending: [...this.pending.values()], importing: this.importing
    } satisfies Saved)
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return
    if (!this.valid()) {
      this.problem = 'Sign in to this gateway to sync session names.'
      this.notify()
      return
    }
    this.generation++
    this.busy = false
    this.problem = null
    this.pending.clear()
    this.enabled = this.importing = enabled
    this.save()
    this.notify()
    if (enabled) void this.refresh()
  }

  edit(change: WorkspaceLabel) {
    if (!this.enabled || !this.valid()) return
    const value = labelOf(change)
    if (!value) {
      this.problem = 'This name couldn’t sync. Use a shorter name and try again.'
      this.notify()
      return
    }
    this.pending.set(value.id, { ...this.pending.get(value.id), ...value })
    this.save()
    void this.refresh()
  }

  onListRead() {
    if (this.enabled && (this.pending.size || Date.now() - this.last > 10_000)) void this.refresh()
  }

  async refresh() {
    if (!this.enabled || !this.valid() || this.busy) return
    this.busy = true
    this.notify()
    const generation = this.generation
    const current = () => generation === this.generation && this.enabled && this.valid()
    try {
      // First contribute only values that the server doesn't know. Later writes are field patches.
      const seed = this.importing ? this.snapshot() : []
      do {
        const changes = seed.length ? seed.splice(0, maxLabelBatch) : [...this.pending.values()].slice(0, maxLabelBatch)
        const body: LabelRequest = { provider: this.provider, userId: this.userId, initial: this.importing, changes }
        const response = await fetch('/api/gateways/' + encodeURIComponent(this.gateway.id) + '/session-labels', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000)
        })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (!current()) return
        if (!Array.isArray(result?.labels)) throw new Error()
        // Never acknowledge an edit made after this request went out.
        if (!body.initial) {
          for (const change of changes) if (this.pending.get(change.id) === change) this.pending.delete(change.id)
        }
        this.importing = seed.length > 0
        this.save()
        if (!this.importing) {
          const records: WorkspaceLabel[] = []
          for (const raw of result.labels) {
            const record = labelOf(raw)
            if (record) records.push({ ...record, ...this.pending.get(record.id) })
          }
          this.merge(records)
        }
      } while (current() && (seed.length || this.pending.size))
      this.last = Date.now()
      this.problem = null
    } catch {
      if (current()) this.problem = 'Couldn’t sync session names. Changes are saved in this browser. Try again when connected.'
    } finally {
      if (generation === this.generation) {
        this.busy = false
        this.notify()
      }
    }
  }
}
