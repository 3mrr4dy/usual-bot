/**
 * Settings › Connections, the three kinds kept apart: the gateway this page talks to, each Bot's
 * apps (its profile's MCP servers), and the accounts Hermes hosts through the Nous Portal.
 *
 * By Bot has one row for each; searching, or Needs Attention, shows the connections themselves.
 * An app opens its own sheet in Settings › Bots, and an account is looked up in Accounts, where a
 * search also finds the ones not connected yet.
 * Accounts is one Bot's `ConnectorsSection`, the same as on its profile.
 */
import { ChevronRight, Network, TriangleAlert } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useReducer, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { activeAccounts } from '@/features/apps/ConnectorConnect'
import { ConnectorsSection } from '@/features/apps/ConnectorsSection'
import { BotPicker, PartPicker } from '@/features/settings/BotPicker'
import { botsOf, useSettingsQuery } from '@/features/settings/botSettings'
import { connectionStatus } from '@/features/settings/ConnectionSettings'
import { SettingsActions, SettingsNote, SettingsSection } from '@/features/settings/parts'
import { SearchField } from '@/features/settings/SearchField'
import { matchesSearch } from '@/features/settings/settingsIndex'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import { useShellNavigation } from '@/features/shell/navigation'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import type { Connector, ConnectorList } from '@/model/apps/ConnectorList'
import { type MCPServerList, serverStatus } from '@/model/apps/MCPServerList'
import { serverLocation } from '@/model/apps/mcpServer'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'

export function ConnectionsSettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <SettingsSection title="By Bot">
        <SettingsNote>You’re not connected to Hermes. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return <GatewayConnections key={gateway.id} gateway={gateway} />
}

const views = [
  { id: 'bots', title: 'Apps by Bot' },
  { id: 'accounts', title: 'Accounts' }
] as const

function GatewayConnections({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const navigation = useShellNavigation()
  const { view, change } = useSettingsQuery()
  return (
    <div className="flex flex-col gap-5">
      <SettingsSection title="Gateway" footer="The Hermes server your Bots run on. Switch or add one on its page.">
        <LinkRow leading={<Network aria-hidden="true" className="size-[18px] shrink-0 text-secondary-ink" />} title={gatewayName(gateway.summary)} onClick={() => navigation.openSettings('gateway')}>
          {connectionStatus(gateway)}
        </LinkRow>
      </SettingsSection>
      <PartPicker label="Connections" parts={views} value={view} onChange={(next) => change({ view: next })} />
      <div key={view} className="settings-arrive">
        {view === 'accounts' ? <Accounts gateway={gateway} /> : <ByBot gateway={gateway} />}
      </div>
    </div>
  )
}

/** The accounts one Bot's profile reaches through the Nous Portal. */
function Accounts({ gateway }: { gateway: GatewayModel }) {
  const { pick, change, find } = useSettingsQuery()
  const bots = botsOf(gateway)
  const bot = pick(bots)
  const list = useModel(bot ? profileFeatures(gateway).connectors(bot) : null)
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void list?.refresh()
  }, [list, online])
  if (!bot || !list) return <SettingsNote>{online ? 'No Bots to show. Hidden ones are in General.' : 'Bots show here once the gateway is back online.'}</SettingsNote>
  return (
    <div className="flex flex-col gap-5">
      <BotPicker bots={bots} bot={bot} onChange={(id) => change({ bot: id })} />
      {!online && <SettingsNote role="status">The gateway is offline. Accounts can be changed once it’s back.</SettingsNote>}
      {list.phase === 'loading' && online && (
        <SettingsSection title="Connected accounts">
          <SettingsSkeleton label="Loading accounts" rows={5} />
        </SettingsSection>
      )}
      {list.phase === 'unavailable' && (
        <SettingsSection title="Connected accounts">
          <SettingsNote>Hermes offers no hosted accounts for {bot.name}. They need a Nous Portal sign-in on the gateway. You can still add an app to {bot.name} under Apps by Bot.</SettingsNote>
        </SettingsSection>
      )}
      <div inert={!online}>
        {/* Not keyed by `find`: dropping it from the address mustn't remount the field being typed in. */}
        <ConnectorsSection key={bot.id} list={list} agentName={bot.name} initialQuery={find ?? ''} onQueryEdited={() => find !== null && change({ view: 'accounts' })} />
      </div>
    </div>
  )
}

interface BotConnections {
  bot: Contact
  apps: MCPServerList
  accounts: ConnectorList
}

interface Item {
  key: string
  kind: 'app' | 'account'
  bot: Contact
  name: string
  detail: string
  isProblem: boolean
  /** Other words a search finds it by. */
  words: string
}

function accountStatus(list: ConnectorList, connector: Connector): { words: string; isProblem: boolean } {
  const connecting = list.connecting.get(connector.slug)
  if (connecting?.kind === 'failed') return { words: connecting.message, isProblem: true }
  if (connecting) return { words: 'Signing in…', isProblem: false }
  if (connector.isConnected) return { words: 'Connected', isProblem: false }
  // Without an account it's an offer, whatever its reason says.
  return { words: connector.statusReason ?? 'Not connected', isProblem: connector.statusReason !== undefined && connector.accountIds.length > 0 }
}

function itemsOf({ bot, apps, accounts }: BotConnections): Item[] {
  return [
    ...apps.servers.map((server) => {
      const { words, isProblem } = serverStatus(apps, server)
      return { key: `${bot.id}/app/${server.name}`, kind: 'app' as const, bot, name: server.name, detail: words ?? 'On', isProblem, words: `mcp ${serverLocation(server)}` }
    }),
    // The rest are the same offers for every Bot; Accounts lists them.
    ...accounts.connectors.filter((connector) => connector.isConnected || accountStatus(accounts, connector).isProblem || accounts.connecting.has(connector.slug)).map((connector) => {
      const { words, isProblem } = accountStatus(accounts, connector)
      return { key: `${bot.id}/account/${connector.slug}`, kind: 'account' as const, bot, name: connector.name, detail: words, isProblem, words: `${connector.slug} ${connector.summary ?? ''} ${connector.category ?? ''}` }
    })
  ]
}

const shownAtFirst = 8
const offersAtFirst = 5

function ByBot({ gateway }: { gateway: GatewayModel }) {
  const { openBot, pick, change } = useSettingsQuery()
  const [query, setQuery] = useState('')
  const [showsAll, setShowsAll] = useState(false)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [checking, setChecking] = useState(false)
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const online = gateway.linkState.kind === 'online'
  const features = profileFeatures(gateway)
  const rows: BotConnections[] = botsOf(gateway).map((bot) => ({ bot, apps: features.apps(bot), accounts: features.connectors(bot) }))
  const botIds = rows.map((row) => row.bot.id).join('\n')

  useEffect(() => {
    const offs = rows.flatMap((row) => [row.apps.subscribe(redraw), row.accounts.subscribe(redraw)])
    return () => offs.forEach((off) => off())
    // The same Bots give the same lists: `botIds` says when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [features, botIds])

  /** A few Bots at a time: each account list is three calls, and Hermes asks the Nous Portal for them. */
  const load = useCallback(
    async (stopped: () => boolean = () => false) => {
      const waiting = botsOf(gateway)
      const next = async () => {
        for (let bot = waiting.shift(); bot && !stopped(); bot = waiting.shift()) {
          await Promise.all([features.apps(bot).refresh(), features.connectors(bot).refresh()])
        }
      }
      await Promise.all([next(), next(), next()])
    },
    [gateway, features]
  )
  useEffect(() => {
    if (!online) return
    let left = false
    void load(() => left)
    return () => {
      left = true
    }
  }, [load, online, botIds])

  const items = rows.flatMap(itemsOf)
  const problems = items.filter((item) => item.isProblem)
  const failed = rows.filter((row) => row.apps.phase === 'failed' || row.accounts.phase === 'failed')
  const loading = online && rows.some((row) => row.apps.phase === 'loading' || row.accounts.phase === 'loading')
  const attention = problems.length + failed.length
  // The last one put right: back to every Bot.
  const filtered = onlyProblems && attention > 0
  const searching = query.trim() !== ''
  const pool = filtered ? problems : items
  const found = pool.filter((item) => matchesSearch(query, item.name, item.bot.name, item.words))
  // A Bot with no apps is found by its name too: its page is where to add one.
  const bare = searching && !filtered ? rows.filter((row) => matchesSearch(query, row.bot.name) && !found.some((item) => item.bot.id === row.bot.id)) : []

  const openItem = (item: Item) => (item.kind === 'app' ? openBot(item.bot.id, 'apps', item.name) : change({ view: 'accounts', bot: item.bot.id, find: item.name }))
  const shown = showsAll ? found : found.slice(0, shownAtFirst)
  // What could be connected, for the Bot in hand: every Bot is offered much the same.
  const chosen = searching && !filtered ? rows.find((row) => row.bot.id === pick(rows.map((item) => item.bot))?.id) : undefined
  const offers = (chosen?.accounts.connectors ?? []).filter(
    (connector) => !found.some((item) => item.bot.id === chosen?.bot.id && item.kind === 'account' && item.name === connector.name) && matchesSearch(query, connector.name, connector.slug, connector.summary, connector.category)
  )

  return (
    <div className="flex flex-col gap-5">
      <SearchField
        label="Search connections and Bots"
        value={query}
        onChange={(next) => {
          setQuery(next)
          setShowsAll(false)
        }}
      />
      {attention > 0 && (
        <button
          type="button"
          aria-pressed={filtered}
          onClick={() => setOnlyProblems(!filtered)}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-needs-you-fill px-3.5 py-2 text-start text-[13.5px] text-needs-you-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
          <span className="flex-1">{attention === 1 ? '1 needs attention' : `${attention} need attention`}</span>
          <span className="font-medium">{filtered ? 'Show All' : 'Show'}</span>
        </button>
      )}
      {searching || filtered ? (
        <SettingsSection title={filtered ? 'Needs attention' : 'Matches'}>
          {shown.map((item) => (
            <BotRow key={item.key} bot={item.bot} title={item.name} onClick={() => openItem(item)}>
              <span dir="auto">{item.bot.name}</span> · {item.kind === 'app' ? 'App' : 'Account'} · <span className={item.isProblem ? 'text-danger' : undefined}>{item.detail}</span>
            </BotRow>
          ))}
          {shown.length < found.length && (
            <SettingsActions>
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowsAll(true)}>
                Show All {found.length} Connections
              </Button>
            </SettingsActions>
          )}
          {bare.map((row) => (
            <BotRow key={row.bot.id} bot={row.bot} title={row.bot.name} onClick={() => openBot(row.bot.id, 'apps')}>
              <Summary row={row} online={online} />
            </BotRow>
          ))}
          {filtered &&
            failed
              .filter((row) => matchesSearch(query, row.bot.name))
              .map((row) => (
                <BotRow key={`${row.bot.id}/failed`} bot={row.bot} title={row.bot.name} onClick={() => (row.apps.phase === 'failed' ? openBot(row.bot.id, 'apps') : change({ view: 'accounts', bot: row.bot.id }))}>
                  <span className="text-danger">{row.apps.failure ?? row.accounts.failure ?? 'Its connections didn’t load.'}</span>
                </BotRow>
              ))}
          {searching && found.length === 0 && bare.length === 0 && <SettingsNote role="status">{loading ? 'Still loading connections…' : offers.length > 0 ? 'No Bot has one yet.' : `No connections match “${query.trim()}”.`}</SettingsNote>}
        </SettingsSection>
      ) : (
        <SettingsSection title="By Bot" footer="Apps are MCP servers set up for one Bot. Open a Bot to add one, sign in, test it or turn it off.">
          {rows.length === 0 && <SettingsNote>{online ? 'No Bots to show. Hidden ones are in General.' : 'Bots show here once the gateway is back online.'}</SettingsNote>}
          {online && rows.length > 0 && rows.every((row) => row.apps.phase === 'loading') ? (
            <SettingsSkeleton label="Loading connections" rows={Math.min(rows.length, 5)} />
          ) : (
            rows.map((row) => (
              <BotRow key={row.bot.id} bot={row.bot} title={row.bot.name} onClick={() => openBot(row.bot.id, 'apps')}>
                <Summary row={row} online={online} />
              </BotRow>
            ))
          )}
        </SettingsSection>
      )}
      {chosen && offers.length > 0 && (
        <SettingsSection title={`Accounts you can connect for ${chosen.bot.name}`}>
          {offers.slice(0, offersAtFirst).map((connector) => (
            <LinkRow
              key={connector.slug}
              leading={
                <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-selection text-[13px] font-semibold text-ink">
                  {connector.name.charAt(0)}
                </span>
              }
              title={connector.name}
              onClick={() => change({ view: 'accounts', bot: chosen.bot.id, find: connector.name })}
            >
              {connector.summary ?? 'Not connected'}
            </LinkRow>
          ))}
          {offers.length > offersAtFirst && (
            <SettingsActions>
              <Button type="button" variant="ghost" size="sm" onClick={() => change({ view: 'accounts', bot: chosen.bot.id, find: query.trim() })}>
                Show All {offers.length} in Accounts
              </Button>
            </SettingsActions>
          )}
        </SettingsSection>
      )}
      <SettingsActions>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!online || checking}
          onClick={async () => {
            setChecking(true)
            await load()
            setChecking(false)
          }}
        >
          {checking ? 'Checking…' : 'Check Again'}
        </Button>
        {!online && <span className="text-[13px] text-secondary-ink">Checks again when you’re back online.</span>}
      </SettingsActions>
    </div>
  )
}

function Summary({ row: { apps, accounts }, online }: { row: BotConnections; online: boolean }) {
  if (apps.phase === 'loading') return <>{online ? 'Loading…' : 'Not loaded'}</>
  if (apps.phase === 'failed') return <span className="text-danger">Its apps didn’t load</span>
  const on = apps.servers.filter((server) => server.enabled).length
  const connected = activeAccounts(accounts.connectors)
  const parts = [apps.servers.length === 0 ? 'No apps' : `${on} of ${apps.servers.length} ${apps.servers.length === 1 ? 'app' : 'apps'} on`]
  if (accounts.phase === 'ready') parts.push(connected === 1 ? '1 account connected' : `${connected} accounts connected`)
  if (accounts.phase === 'failed') parts.push('accounts didn’t load')
  return <>{parts.join(' · ')}</>
}

function BotRow({ bot, ...row }: { bot: Contact; title: string; children: ReactNode; onClick: () => void }) {
  return <LinkRow leading={<AgentAvatar contact={bot} size={32} showsStatus={false} />} {...row} />
}

function LinkRow({ leading, title, children, onClick }: { leading: ReactNode; title: string; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-3.5 py-2 text-start outline-none transition-colors duration-100 first:rounded-t-xl last:rounded-b-xl hover:bg-selection focus-visible:bg-selection focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      {leading}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span dir="auto" className="truncate text-start text-[14px] text-ink">
          {title}
        </span>
        <span className="line-clamp-2 text-[12.5px] text-secondary-ink">{children}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-secondary-ink rtl:-scale-x-100" />
    </button>
  )
}
