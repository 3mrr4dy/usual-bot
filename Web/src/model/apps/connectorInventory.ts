import { isObject, nonBlank } from '@/model/routines/routine'

export interface ConnectorAccount {
  id: string
  label: string
  alias: string
  status: string
  active: boolean
}

export interface ConnectorTool {
  slug: string
  name: string
  description: string
  facet: 'read' | 'write' | 'destructive' | 'unclassified'
  deprecated: boolean
}

export interface ConnectorCatalog {
  tools: ConnectorTool[]
  stale: boolean
}

/** Neither arbitrary provider fields nor credentials belong in a view model. */
export function byConnector(reply: unknown) {
  const accounts = new Map<string, ConnectorAccount[]>()
  for (const row of isObject(reply) && Array.isArray(reply.accounts) ? reply.accounts : []) {
    if (!isObject(row) || row.disabled === true) continue
    const slug = nonBlank(row.connector)?.toLowerCase()
    const id = nonBlank(row.connection_id)
    if (!slug || !id) continue
    const group = accounts.get(slug) ?? []
    if (group.some(a => a.id === id)) continue
    const status = nonBlank(row.status) ?? (row.active ? 'active' : 'unknown')
    const label = nonBlank(row.label)
    const alias = nonBlank(row.alias)
    group.push({
      id, label: label && label !== id ? label : '', alias: alias && alias !== id ? alias : '',
      status, active: status === 'active' && row.active !== false
    })
    accounts.set(slug, group)
  }
  return accounts
}

export function parseConnectorTools(reply: unknown, connector: string): ConnectorCatalog {
  if (!isObject(reply) || reply.connector !== connector || !Array.isArray(reply.tools)) throw new Error('The tool catalog is unavailable.')
  const tools = new Map<string, ConnectorTool>()
  for (const row of reply.tools) {
    if (!isObject(row)) continue
    const slug = nonBlank(row.slug)
    const name = nonBlank(row.name)
    if (!slug || !name || tools.has(slug)) continue
    const facet = row.facet === 'read' || row.facet === 'write' || row.facet === 'destructive' ? row.facet : 'unclassified'
    tools.set(slug, { slug, name, description: nonBlank(row.description) ?? '', facet, deprecated: row.deprecated === true })
  }
  return { stale: reply.stale === true, tools: [...tools.values()] }
}
