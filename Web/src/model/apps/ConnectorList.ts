/**
 * Port of HermesKit/Apps/ConnectorList.swift.
 *
 * The apps a Bot can connect through the Nous Portal (Hermes's hosted connectors, such as Gmail or
 * Slack), apart from its MCP servers. The accounts belong to the Nous Portal sign-in of the Bot's
 * profile, and the Bot uses them through Hermes's own tools. Everything goes through the socket's
 * `connectors.*` methods with an account owner.
 */
import { type ConnectionTarget, describeConnectorError, parseTarget, rpcCode, targetTitle, type TargetState } from '@/model/apps/connectionTarget'
import { byConnector, parseConnectorTools, type ConnectorAccount, type ConnectorCatalog } from './connectorInventory'
export type { ConnectorAccount, ConnectorCatalog, ConnectorTool } from './connectorInventory'
import { Observable } from '@/model/observable'
import type { RPCSource } from '@/model/profile/http'
import { isObject, nonBlank, str } from '@/model/routines/routine'

/** `unavailable`: this gateway or profile has no hosted connectors (no Nous Portal account). */
export type ConnectorPhase = 'loading' | 'ready' | 'unavailable' | 'failed'

export interface Connector {
  slug: string
  name: string
  summary?: string
  category?: string
  isConnected: boolean
  /** The vendor's words when the account needs attention. */
  statusReason?: string
  /** Its accounts' IDs, which Disconnect removes. Retired ones are left alone. */
  accountIds: string[]
  accounts?: ConnectorAccount[]
}

/** A connect under way (`waiting`: the vendor's page is open; Hermes reports when you're done), or why the last one didn't finish. */
export type Connecting = { kind: 'starting' } | { kind: 'waiting' } | { kind: 'failed'; message: string }

const owner = { type: 'account' }
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class ConnectorList extends Observable {
  readonly profile: string
  phase: ConnectorPhase = 'loading'
  failure: string | null = null
  connectors: Connector[] = []
  connecting = new Map<string, Connecting>()
  disconnecting = new Set<string>()
  notice: string | null = null
  problem: string | null = null
  private noticeSlug: string | null = null
  private problemSlug: string | null = null

  /** Concurrent sign-ins share the list. A detail sheet announces only its own results. */
  noticeFor(slug: string) { return this.noticeSlug === slug ? this.notice : null }
  problemFor(slug: string) { return this.problemSlug === slug ? this.problem : null }
  /** The demo connects without a gateway. */
  isDemo = false

  /** Connects under way, by app: Hermes's operation for each. */
  private operations = new Map<string, string>()
  private refreshing = false
  private refreshPending = false
  private generation = 0
  private catalogs = new Map<string, Promise<ConnectorCatalog>>()
  private editing = new Set<string>()

  constructor(
    profile: string,
    private readonly rpc: RPCSource,
    private readonly pollIntervalMs = 2000
  ) {
    super()
    this.profile = profile
  }

  /** Reloads the apps and which are connected. Keeps the old list if the reload fails. */
  async refresh() {
    const rpc = this.rpc()
    if (this.isDemo || !rpc) return
    if (this.refreshing) {
      this.refreshPending = true
      return
    }
    this.refreshing = true
    const generation = this.generation
    try {
      const listed = await rpc.request<unknown>('connectors.list', { owner, profile: this.profile }, 45_000)
      if (generation !== this.generation || this.rpc() !== rpc) return
      if (!isObject(listed) || listed.available !== true) {
        this.connectors = []
        this.phase = 'unavailable'
        return
      }
      const [catalog, accounts] = await Promise.all([
        rpc.request<unknown>('connectors.catalog', { profile: this.profile }).catch(() => null),
        rpc.request<unknown>('connectors.accounts', { profile: this.profile }).catch(() => null)
      ])
      if (generation !== this.generation || this.rpc() !== rpc) return
      this.connectors = mergeConnectors(listed, catalog, accounts)
      this.phase = 'ready'
    } catch (error) {
      if (generation !== this.generation || this.rpc() !== rpc) return
      if (rpcCode(error) === 4031) {
        this.connectors = []
        this.phase = 'unavailable'
      } else if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeConnectorError(error)
      }
    } finally {
      this.refreshing = false
      // A sign-in can finish while an older snapshot is still on its way.
      if (this.refreshPending) {
        this.refreshPending = false
        void this.refresh()
      }
      this.changed()
    }
  }

  /**
   * Starts connecting `connector`, opens the vendor's page with `open`, and waits until Hermes says
   * it's connected, the attempt fails or five minutes pass. `open(null)`: no page is coming.
   */
  async connect(connector: Connector, open: (url: string | null) => void) {
    const current = this.connecting.get(connector.slug)
    if (current?.kind === 'starting' || current?.kind === 'waiting') return
    this.notice = null
    this.problem = null
    const starting: Connecting = { kind: 'starting' }
    this.setConnecting(connector.slug, starting)
    if (this.isDemo) {
      open(null)
      const waiting: Connecting = { kind: 'waiting' }
      this.setConnecting(connector.slug, waiting)
      await sleep(2000)
      if (this.connecting.get(connector.slug) === waiting) this.finish(connector, 'connected')
      return
    }
    const rpc = this.rpc()
    if (!rpc) {
      open(null)
      this.setConnecting(connector.slug, { kind: 'failed', message: 'Reconnect to Hermes and try again.' })
      return
    }
    let opened = false
    const openOnce = (url: string | null) => {
      if (opened) return
      opened = true
      open(url)
    }
    try {
      const started = await rpc.request<unknown>('connectors.connect', { owner, profile: this.profile, connectors: [connector.slug] }, 45_000)
      const id = isObject(started) ? str(started.op_id) : undefined
      if (!id) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
      if (this.connecting.get(connector.slug) !== starting) {
        const result = { targets: [{ name: connector.slug, status: 'skipped' }] }
        await rpc.request('connection.respond', { owner, profile: this.profile, op_id: id, result }).catch(() => undefined)
        return
      }
      this.operations.set(connector.slug, id)
      if (this.settle(connector, started, openOnce)) return
      await this.wait(connector, id, openOnce)
    } catch (error) {
      if (this.connecting.get(connector.slug) === starting) this.setConnecting(connector.slug, { kind: 'failed', message: describeConnectorError(error) })
    } finally {
      openOnce(null)
    }
  }

  /** Reads the app's row in an operation snapshot. Returns whether the connect is over; opens the page the first time one comes. */
  private settle(connector: Connector, snapshot: unknown, open: (url: string | null) => void): boolean {
    const rows = isObject(snapshot) && Array.isArray(snapshot.targets) ? snapshot.targets : null
    const target = rows?.map(parseTarget).find((item): item is ConnectionTarget => item?.name === connector.slug)
    if (!target) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
    switch (target.state) {
      case 'connected':
        this.finish(connector, 'connected')
        return true
      case 'failed':
      case 'expired':
      case 'skipped':
      case 'not_connected':
        this.finish(connector, target.state, target.detail)
        return true
      default:
        if (isObject(snapshot) && snapshot.settled === true) {
          this.finish(connector, 'not_connected')
          return true
        }
        if (target.connectURL && this.connecting.get(connector.slug)?.kind === 'starting') {
          this.setConnecting(connector.slug, { kind: 'waiting' })
          open(target.connectURL)
        }
        return false
    }
  }

  private async wait(connector: Connector, operation: string, open: (url: string | null) => void) {
    const params = { owner, profile: this.profile, op_id: operation }
    const deadline = Date.now() + 6 * 60_000
    let first = true
    while (this.operations.get(connector.slug) === operation && Date.now() < deadline) {
      if (!first) await sleep(this.pollIntervalMs)
      first = false
      const rpc = this.rpc()
      if (this.operations.get(connector.slug) !== operation) return
      if (!rpc) continue
      try {
        const snapshot = await rpc.request<unknown>('connectors.operation.status', params)
        if (this.operations.get(connector.slug) !== operation) return
        if (this.settle(connector, snapshot, open)) return
      } catch (error) {
        if (this.operations.get(connector.slug) !== operation) return
        if (rpcCode(error) === 4004) {
          // Hermes let go of it; the list says how it ended.
          this.operations.delete(connector.slug)
          this.setConnecting(connector.slug, null)
          await this.refresh()
          return
        }
      }
    }
    if (this.operations.get(connector.slug) === operation) this.finish(connector, 'expired')
  }

  private finish(connector: Connector, state: TargetState, detail?: string) {
    this.operations.delete(connector.slug)
    if (state === 'connected') {
      this.connecting.delete(connector.slug)
      this.generation++
      this.connectors = this.connectors.map(item => {
        if (item.slug !== connector.slug) return item
        const changed = { ...item, isConnected: true, statusReason: undefined }
        if (!this.isDemo) return changed
        const id = 'demo-' + item.slug
        return { ...changed, accountIds: [id], accounts: [{ id, label: item.name, alias: '', active: true, status: 'active' }] }
      })
      this.noticeSlug = connector.slug
      this.notice = `Connected ${connector.name}.`
      if (!this.isDemo) void this.refresh()
    } else if (state === 'skipped') {
      this.connecting.delete(connector.slug)
    } else if (state === 'expired' || state === 'not_connected') {
      this.connecting.set(connector.slug, { kind: 'failed', message: 'The sign-in wasn’t finished in time. Try again.' })
    } else {
      this.connecting.set(connector.slug, { kind: 'failed', message: detail ?? 'The sign-in didn’t finish. Try again.' })
    }
    this.changed()
  }

  /** Stops waiting for a connect here and on the gateway. */
  async cancelConnecting(connector: Connector) {
    this.setConnecting(connector.slug, null)
    const operation = this.operations.get(connector.slug)
    this.operations.delete(connector.slug)
    const rpc = this.rpc()
    if (!operation || !rpc) return
    const result = { targets: [{ name: connector.slug, status: 'skipped' }] }
    await rpc.request('connection.respond', { owner, profile: this.profile, op_id: operation, result }).catch(() => undefined)
  }

  /** Never expand one confirmation to every account on the service. */
  async disconnect(connector: Connector) {
    const id = connector.accountIds.length === 1 ? connector.accountIds[0] : null
    if (!id) {
      this.problemSlug = connector.slug
      this.problem = connector.accountIds.length ? 'Choose one account to disconnect.' : 'Refresh to find the account to disconnect.'
      this.changed()
      return
    }
    await this.disconnectAccount(connector, id)
  }

  disconnectAccount(connector: Connector, id: string) {
    return this.changeAccount(connector, id, null)
  }

  renameAccount(connector: Connector, id: string, alias: string) {
    return this.changeAccount(connector, id, alias.trim())
  }

  private async changeAccount(connector: Connector, id: string, alias: string | null): Promise<boolean> {
    const { slug } = connector
    const target = this.connectors.find(row => row.slug === slug)
    if (this.editing.has(slug) || !target?.accountIds.includes(id) || !connector.accountIds.includes(id) || alias === '') return false
    this.editing.add(slug)
    this.notice = null
    this.problem = null
    const remove = alias === null
    if (remove) this.disconnecting.add(slug)
    this.changed()
    try {
      if (!this.isDemo) {
        const rpc = this.rpc()
        if (!rpc) throw new Error()
        const params = { profile: this.profile, connection_id: id }
        const result = remove
          ? await rpc.request<unknown>('connectors.accounts.remove', params)
          : await rpc.request<unknown>('connectors.accounts.rename', { ...params, alias })
        if (!isObject(result) || rpc !== this.rpc() || result.ok === false ||
          (result.connector !== undefined && result.connector !== slug) ||
          (result.connection_id !== undefined && result.connection_id !== id)) throw new Error()
        if (remove ? result.status !== 'removed' && result.ok !== true : result.connection_id !== id || result.alias !== alias) throw new Error()
      }
      this.generation++
      this.connectors = this.connectors.map(row => {
        if (row.slug !== slug) return row
        const accounts = (row.accounts ?? []).flatMap(a => a.id !== id ? [a] : alias === null ? [] : [{ ...a, alias }])
        if (!remove) return { ...row, accounts }
        const accountIds = row.accountIds.filter(key => key !== id)
        return { ...row, accountIds, accounts, isConnected: accounts.some(a => a.active), statusReason: undefined }
      })
      this.noticeSlug = slug
      this.notice = remove ? 'Account disconnected.' : 'Account renamed.'
      return true
    } catch {
      this.problemSlug = slug
      this.problem = 'Couldn’t confirm the change. Refresh the accounts and try again.'
      return false
    } finally {
      this.editing.delete(slug)
      this.disconnecting.delete(slug)
      this.changed()
    }
  }

  /** The catalog describes potential capabilities, not the signed-in account's grants. */
  async loadTools(connector: Connector, refresh = false): Promise<ConnectorCatalog> {
    const { slug } = connector
    const pending = this.catalogs.get(slug)
    if (pending) return pending
    if (!this.connectors.some(row => row.slug === slug)) throw new Error('Refresh the accounts first.')
    if (this.isDemo) return { stale: false, tools: [
      { slug: 'search', name: 'Search', description: 'Find a record by name.', facet: 'read', deprecated: false },
      { slug: 'create', name: 'Create', description: 'Add a record.', facet: 'write', deprecated: false },
      { slug: 'delete', name: 'Delete', description: 'Remove a record.', facet: 'destructive', deprecated: false }
    ] }
    const rpc = this.rpc()
    if (!rpc) throw new Error('Reconnect to Hermes and try again.')
    const request = rpc.request<unknown>('connectors.tools', { profile: this.profile, slug, refresh }, 45_000)
      .then(reply => parseConnectorTools(reply, slug))
      .catch(() => { throw new Error('Hermes couldn’t load this tool catalog. Check the connection and try again.') })
      .finally(() => this.catalogs.delete(slug))
    this.catalogs.set(slug, request)
    return request
  }

  /** The demo's apps. */
  showDemo(connectors: Connector[]) {
    this.isDemo = true
    this.connectors = connectors.map(row => ({ ...row, accounts: row.accounts ?? row.accountIds.map(id => ({
      id, label: row.name, alias: '', active: row.isConnected, status: row.isConnected ? 'active' : 'inactive'
    })) }))
    this.phase = 'ready'
    this.changed()
  }

  private setConnecting(slug: string, connecting: Connecting | null) {
    if (connecting) this.connecting.set(slug, connecting)
    else this.connecting.delete(slug)
    this.changed()
  }
}

/** The catalog names every app on offer; the list says which are connected. Connected first. */
export function mergeConnectors(listed: unknown, catalog: unknown, accounts: unknown): Connector[] {
  const rows = new Map<string, { connected: boolean; reason?: string }>()
  for (const item of isObject(listed) && Array.isArray(listed.connectors) ? listed.connectors : []) {
    const slug = isObject(item) ? str(item.connector)?.toLowerCase() : undefined
    if (!slug || !isObject(item) || item.enabled === false) continue
    rows.set(slug, { connected: item.connected === true, reason: nonBlank(item.status_reason) })
  }
  const groups = byConnector(accounts)
  const entries: Array<{ slug: string; name: string; summary?: string; category?: string }> = []
  for (const item of isObject(catalog) && Array.isArray(catalog.connectors) ? catalog.connectors : []) {
    const slug = isObject(item) ? str(item.slug)?.toLowerCase() : undefined
    if (!slug || !isObject(item)) continue
    entries.push({ slug, name: nonBlank(item.name) ?? targetTitle(slug), summary: nonBlank(item.description), category: nonBlank(item.category) })
  }
  for (const slug of new Set([...rows.keys(), ...groups.keys()])) if (!entries.some((entry) => entry.slug === slug)) entries.push({ slug, name: targetTitle(slug) })
  return entries
    .map((entry) => ({
      ...entry,
      isConnected: rows.get(entry.slug)?.connected ?? groups.get(entry.slug)?.some(a => a.active) ?? false,
      statusReason: rows.get(entry.slug)?.reason,
      accountIds: groups.get(entry.slug)?.map(a => a.id) ?? [],
      accounts: groups.get(entry.slug) ?? []
    }))
    .sort((a, b) => (a.isConnected === b.isConnected ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.isConnected ? -1 : 1))
}
