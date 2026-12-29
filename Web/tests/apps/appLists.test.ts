import { expect, it } from 'vitest'
import { groupOffers, offers, searchApps, yourApps } from '@/features/apps/appLists'
import { serviceMark } from '@/features/apps/ServiceIcon'
import { type Connector, ConnectorList } from '@/model/apps/ConnectorList'
import { type MCPCatalogEntry, makeServer } from '@/model/apps/mcpServer'
import { MCPServerList } from '@/model/apps/MCPServerList'

const connector = (slug: string, fields: Partial<Connector> = {}): Connector => ({ slug, name: slug, isConnected: false, accountIds: [], ...fields })
const account = (id: string, active = true) => ({ id, label: `${id} label`, alias: '', status: active ? 'active' : 'expired', active })
const entry = (name: string, fields: Partial<MCPCatalogEntry> = {}): MCPCatalogEntry => ({ name, description: '', authType: 'none', requiredEnv: [], needsInstall: false, installed: false, ...fields })

function lists(connectors: Connector[], servers = [makeServer({ name: 'docs', url: 'https://mcp.example.com/mcp' })], catalog: MCPCatalogEntry[] = []) {
  const accounts = new ConnectorList('default', () => null)
  accounts.connectors = connectors
  const apps = new MCPServerList('default', { http: () => null, rpc: () => null, sessionId: () => null, isUnencrypted: () => false })
  apps.servers = servers
  apps.catalog = catalog
  return { accounts, apps }
}

it('puts what needs signing in first, and says which account rather than “Connected”', () => {
  const { accounts, apps } = lists([
    connector('gmail', { name: 'Gmail', isConnected: true, accountIds: ['a'], accounts: [account('a')] }),
    connector('github', { name: 'GitHub', isConnected: true, accountIds: ['b', 'c'], accounts: [account('b'), account('c')] }),
    connector('slack', { name: 'Slack', isConnected: true, accountIds: ['d'], accounts: [account('d', false)] }),
    connector('notion', { name: 'Notion' })
  ])
  expect(yourApps(accounts, apps).map(({ title, detail, isProblem }) => [title, detail, isProblem])).toEqual([
    ['Slack', 'Needs signing in again', true],
    ['Docs', 'mcp.example.com', false],
    ['GitHub', '2 accounts', false],
    ['Gmail', 'a label', false]
  ])
})

it('keeps an app being connected among the offers, and one that was never connected out of the problems', () => {
  const { accounts, apps } = lists([connector('gmail'), connector('slack', { statusReason: 'Not authorized' })], [])
  accounts.connecting.set('gmail', { kind: 'waiting' })
  expect(yourApps(accounts, apps)).toEqual([])
  expect(offers(accounts, apps).map((item) => [item.service, item.isProblem])).toEqual([['gmail', false], ['slack', false]])
})

it('offers a catalog server only when it’s not added and the service has no account to connect', () => {
  const catalog = [entry('docs'), entry('notion'), entry('google-workspace', { connectorSlug: 'google' }), entry('linear', { installed: true }), entry('brave-search')]
  const { accounts, apps } = lists([connector('notion'), connector('google')], undefined, catalog)
  expect(offers(accounts, apps).filter((item) => item.kind === 'catalog').map((item) => item.title)).toEqual(['Brave Search'])
})

it('groups offers by kind, with the ones without a kind last', () => {
  const { accounts, apps } = lists([connector('a', { category: 'project-management' }), connector('b', { category: 'email' }), connector('c'), connector('d', { category: 'email' })], [])
  expect(groupOffers(offers(accounts, apps)).map((group) => [group.category, group.offers.map((item) => item.title)])).toEqual([
    ['Email', ['b', 'd']],
    ['Project management', ['a']],
    [null, ['c']]
  ])
})

it('finds an app by its Arabic name', () => {
  const { accounts, apps } = lists([connector('gmail', { name: 'Gmail' }), connector('acme', { name: 'Acme' })], [])
  expect(searchApps(offers(accounts, apps), 'جيميل').map((item) => item.title)).toEqual(['Gmail'])
})

it.each([
  ['google_drive', 'googledrive'],
  ['mcp-server-github', 'github'],
  ['Microsoft Teams', 'microsoftteams'],
  ['google_maps', 'google']
])('knows the mark of %s', (name, mark) => {
  expect(serviceMark(name)).toBe(serviceMark(mark))
  expect(serviceMark(name)).not.toBeNull()
})

it('has no mark for a service it doesn’t know, or a name in Arabic', () => {
  expect(serviceMark('acme')).toBeNull()
  expect(serviceMark('متجري')).toBeNull()
  expect(serviceMark('x_ray')).toBeNull()
})
