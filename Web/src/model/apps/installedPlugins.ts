import { field, isObject, str } from '@/gateway/json'
import { profileOf, type Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { UsualPlugin } from '@/model/plugin'

export interface InstalledPlugin {
  key: string
  name: string
  version: string
  description: string
  bundled: boolean
  enabled: boolean
  canToggle: boolean
}

/** Keep install paths, schemas, environment values and diagnostics out of view state.
 * Canonical keys disambiguate plugins with the same name. Never toggle by a guessed name. */
export function pluginRows(result: unknown): InstalledPlugin[] {
  const plugins = field(result, 'plugins')
  if (!Array.isArray(plugins)) throw new Error('Missing plugin inventory')
  const byKey = new Map<string, InstalledPlugin>()
  for (const row of plugins) {
    if (!isObject(row)) continue
    const key = str(row.key)?.trim()
    const name = str(row.name)?.trim()
    if (!name || !key || byKey.has(key)) continue
    const enabled = row.status === 'enabled'
    const switchable = enabled || row.status === 'disabled' || row.status === 'not enabled'
    byKey.set(key, {
      key, name, version: str(row.version) ?? '', description: str(row.description)?.trim() ?? '',
      enabled, bundled: row.source === 'bundled',
      // This app's own integration has its own upgrade and recovery controls.
      canToggle: switchable && key !== UsualPlugin.name && name !== UsualPlugin.name
    })
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name))
}

const profiles = new WeakMap<GatewayModel, Map<string, InstalledPlugins>>()

export function installedPlugins(gateway: GatewayModel, contact: Contact): InstalledPlugins {
  let lists = profiles.get(gateway)
  if (!lists) profiles.set(gateway, (lists = new Map()))
  const profile = profileOf(contact)
  let list = lists.get(profile)
  if (!list) lists.set(profile, (list = new InstalledPlugins(gateway, profile)))
  return list
}

class InstalledPlugins extends Observable {
  phase: 'loading' | 'ready' | 'failed' = 'loading'
  error: string | null = null
  notice: string | null = null
  busy: string | null = null
  items: InstalledPlugin[] = []
  private reading: { generation: number; promise: Promise<void> } | null = null
  private revision = 0

  constructor(private gateway: GatewayModel, readonly profile: string) {
    super()
    if (gateway.isDemo) {
      this.phase = 'ready'
      this.items = pluginRows({ plugins: [
        { key: UsualPlugin.name, name: UsualPlugin.name, status: 'enabled', version: UsualPlugin.version, description: 'Push notifications, browser and computer controls.' },
        { key: 'example-calendar', name: 'Team calendar', status: 'enabled', source: 'bundled', version: '1.1', description: 'Find meetings in the demo work calendar.' },
        { key: 'example-notes', name: 'Project notes', status: 'disabled', version: '1.0', description: 'Look up a project in the demo notebook.' }
      ] })
    }
  }

  refresh(): Promise<void> {
    if (this.gateway.isDemo || this.busy) return Promise.resolve()
    const generation = this.gateway.connection
    if (this.reading?.generation === generation) return this.reading.promise
    const revision = ++this.revision
    const promise = this.load(revision, generation).finally(() => {
      if (revision === this.revision) this.reading = null
    })
    this.reading = { generation, promise }
    return promise
  }

  private async load(revision: number, generation: number) {
    const link = this.gateway.onlineLink
    const current = () => revision === this.revision && generation === this.gateway.connection && link === this.gateway.onlineLink
    try {
      if (!link) throw new Error('Disconnected')
      const data = await link.request('plugins.manage', { action: 'list', profile: this.profile }, 45_000)
      if (!current()) return
      this.items = pluginRows(data)
      this.phase = 'ready'
      this.error = null
    } catch {
      if (!current()) return
      if (!this.items.length) this.phase = 'failed'
      this.error = link ? 'Couldn’t refresh plugins. Check the gateway and try again.' : 'Reconnect to Hermes to check plugins.'
    } finally {
      if (current()) this.changed()
    }
  }

  /** Invoked only after the owner confirms a specific row in the current inventory. */
  async setEnabled(item: InstalledPlugin, enabled: boolean): Promise<boolean> {
    if (this.busy || !item.canToggle || !this.items.includes(item) || item.enabled === enabled) return false
    const generation = this.gateway.connection
    const link = this.gateway.onlineLink
    this.revision++
    this.reading = null
    this.busy = item.key
    this.error = null
    this.notice = null
    this.changed()
    try {
      if (!this.gateway.isDemo) {
        if (!link) throw new Error('Disconnected')
        const result = await link.request('plugins.manage', { action: 'toggle', profile: this.profile, key: item.key, enable: enabled }, 45_000)
        if (field(result, 'ok') !== true || generation !== this.gateway.connection || link !== this.gateway.onlineLink) throw new Error('Unconfirmed')
        if (field(result, 'restart_required') === true) this.notice = 'Saved. Restart Hermes to finish applying the change.'
      }
      this.items = this.items.map(row => row === item ? { ...row, enabled } : row)
      return true
    } catch {
      this.error = 'Couldn’t confirm the change. Refresh the list before trying again.'
      return false
    } finally {
      this.busy = null
      this.changed()
    }
  }
}
