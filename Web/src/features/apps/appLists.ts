/**
 * What the Apps page lists for one Bot, from its three sources: hosted accounts (`ConnectorList`),
 * the MCP servers it has, and Hermes's catalog of more. "Yours" is what's set up; the rest are offers.
 */
import { accountCount, connectorStatus, lapsedAccounts } from '@/features/apps/ConnectorConnect'
import { serviceMark } from '@/features/apps/ServiceIcon'
import { matchesSearch } from '@/features/settings/settingsIndex'
import { targetTitle } from '@/model/apps/connectionTarget'
import type { Connector, ConnectorList } from '@/model/apps/ConnectorList'
import { type MCPServerList, serverStatus } from '@/model/apps/MCPServerList'
import { catalogTitle, entryUsesSignIn, isFromPlugin, type MCPCatalogEntry, type MCPServer, serverLocation } from '@/model/apps/mcpServer'

interface Item {
  key: string
  /** What its icon goes by. */
  service: string
  title: string
  /** Its account, where it runs, what it's for, or what's wrong. Never just "Connected": where it's listed says so. */
  detail?: string
  isProblem: boolean
  /** Other words a search finds it by. */
  words: string
}

export type YourApp = Item & ({ kind: 'account'; connector: Connector } | { kind: 'server'; server: MCPServer })
export type Offer = Item & { category?: string } & ({ kind: 'account'; connector: Connector } | { kind: 'catalog'; entry: MCPCatalogEntry })

export interface OfferGroup {
  /** `null`: Hermes gives them no kind. */
  category: string | null
  offers: Offer[]
}

/** Hermes's name for a kind of app, such as `developer-tools`, as words. */
export function categoryName(category: string): string {
  const words = category.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const connectorNames = (list: ConnectorList | null): ReadonlyMap<string, string> => new Map((list?.connectors ?? []).map((connector) => [connector.slug, connector.name]))

/** Has an account, working or not. One being connected for the first time stays among the offers until it's done. */
const isYours = (connector: Connector) => connector.isConnected || (connector.statusReason !== undefined && connector.accountIds.length > 0)
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const markWords = (service: string) => serviceMark(service)?.words ?? ''
const byTitle = (a: Item, b: Item) => a.title.localeCompare(b.title, undefined, { numeric: true })

function accountDetail(list: ConnectorList, connector: Connector): Pick<Item, 'detail' | 'isProblem'> {
  const status = connectorStatus(list, connector)
  if (list.connecting.has(connector.slug) || status.isProblem || lapsedAccounts(connector) > 0) return { detail: status.words, isProblem: status.isProblem }
  const count = accountCount(connector)
  if (count > 1) return { detail: `${count} accounts`, isProblem: false }
  const account = connector.accounts?.[0]
  return { detail: account?.alias || account?.label || connector.summary, isProblem: false }
}

/** What the Bot has: accounts and MCP servers together, the ones that need something first. */
export function yourApps(accounts: ConnectorList | null, apps: MCPServerList): YourApp[] {
  const names = connectorNames(accounts)
  const items: YourApp[] = [
    ...(accounts?.connectors ?? []).filter(isYours).map(
      (connector): YourApp => ({
        kind: 'account',
        key: `account/${connector.slug}`,
        service: connector.slug,
        title: connector.name,
        ...accountDetail(accounts!, connector),
        words: [connector.slug, connector.summary, connector.category, markWords(connector.slug), ...(connector.accounts ?? []).flatMap((account) => [account.alias, account.label])].join(' '),
        connector
      })
    ),
    ...apps.servers.map((server): YourApp => {
      const status = serverStatus(apps, server)
      const location = serverLocation(server)
      return {
        kind: 'server',
        key: `server/${server.name}`,
        service: server.name,
        // A name typed with capitals or spaces is kept as it is.
        title: names.get(server.name) ?? (/^[a-z0-9_-]+$/.test(server.name) ? targetTitle(server.name) : server.name),
        // Its switch says Off.
        detail: isFromPlugin(server) ? `Comes with the ${server.plugin} plugin` : status.words && status.words !== 'Off' ? status.words : location,
        isProblem: status.isProblem,
        words: `mcp ${server.name} ${location} ${markWords(server.name)}`,
        server
      }
    })
  ]
  return items.sort((a, b) => Number(b.isProblem) - Number(a.isProblem) || byTitle(a, b))
}

/** What it could have. A catalog server is left out once it's added, or when the same service connects with an account. */
export function offers(accounts: ConnectorList | null, apps: MCPServerList): Offer[] {
  const connectors = accounts?.connectors ?? []
  const names = connectorNames(accounts)
  const taken = new Set([...connectors.flatMap((connector) => [plain(connector.slug), plain(connector.name)]), ...apps.servers.map((server) => plain(server.name))])
  const items: Offer[] = [
    ...connectors
      .filter((connector) => !isYours(connector))
      .map((connector): Offer => {
        const status = connectorStatus(accounts!, connector)
        const connecting = accounts!.connecting.has(connector.slug)
        return {
          kind: 'account',
          key: `account/${connector.slug}`,
          service: connector.slug,
          title: connector.name,
          // Without an account a reason is no problem: it's an offer like the rest.
          detail: connecting ? status.words : (connector.summary ?? connector.statusReason),
          isProblem: connecting && status.isProblem,
          words: [connector.slug, connector.category, markWords(connector.slug)].join(' '),
          category: connector.category,
          connector
        }
      }),
    ...apps.catalog
      .filter((entry) => !entry.installed && !taken.has(plain(entry.name)) && !(entry.connectorSlug && taken.has(plain(entry.connectorSlug))))
      .map(
        (entry): Offer => ({
          kind: 'catalog',
          key: `catalog/${entry.name}`,
          service: entry.name,
          title: catalogTitle(entry, names),
          detail: entry.description || (entry.requiredEnv.length > 0 ? 'Needs a key' : entryUsesSignIn(entry) ? 'Needs sign-in' : undefined),
          isProblem: false,
          words: `mcp ${entry.name} ${markWords(entry.name)}`,
          entry
        })
      )
  ]
  return items.sort(byTitle)
}

export function searchApps<T extends Item>(items: T[], query: string): T[] {
  return items.filter((item) => matchesSearch(query, item.title, item.detail, item.words))
}

/** By Hermes's kinds, in order, then the ones without one. */
export function groupOffers(items: Offer[]): OfferGroup[] {
  const groups = new Map<string | null, Offer[]>()
  for (const item of items) {
    const category = item.category ? categoryName(item.category) : null
    const group = groups.get(category)
    if (group) group.push(item)
    else groups.set(category, [item])
  }
  return [...groups].map(([category, offers]) => ({ category, offers })).sort((a, b) => (a.category === null ? 1 : b.category === null ? -1 : a.category.localeCompare(b.category)))
}
