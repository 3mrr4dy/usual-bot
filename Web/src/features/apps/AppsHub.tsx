/**
 * One Bot's apps in one place: what it has, then what it could have, by kind, with a search over
 * both. Connecting, managing, adding and removing are the same sheets as on its profile.
 */
import { LoaderCircle, Plus } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { AppAdd } from '@/features/apps/AppAdd'
import { AppDetail } from '@/features/apps/AppDetail'
import { connectorNames, groupOffers, type Offer, offers, searchApps, type YourApp, yourApps } from '@/features/apps/appLists'
import { appIcon, ApplyNote } from '@/features/apps/AppsPage'
import { AppTile, AppTiles, AppTilesLoading } from '@/features/apps/AppTiles'
import { accountCount, ConnectButton, lapsedAccounts } from '@/features/apps/ConnectorConnect'
import { ConnectorDetail } from '@/features/apps/ConnectorDetail'
import { RowSwitch } from '@/features/profile/ProfileParts'
import { SearchField } from '@/features/settings/SearchField'
import { cn } from '@/lib/utils'
import type { ConnectorList } from '@/model/apps/ConnectorList'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { isFromPlugin, type MCPCatalogEntry } from '@/model/apps/mcpServer'
import { useModel } from '@/model/observable'

/** How many of each kind show before Show All; more when there are no kinds. */
const shownOfKind = 4
const shownOfAll = 8

type Opened = { kind: 'account'; slug: string } | { kind: 'server'; name: string } | { kind: 'add'; entry: MCPCatalogEntry | null }

export function AppsHub({ accounts: sharedAccounts, apps: sharedApps, botName, online, initialQuery = '', onQueryEdited }: {
  accounts: ConnectorList
  apps: MCPServerList
  botName: string
  online: boolean
  /** Searches for this as it opens. */
  initialQuery?: string
  /** The search is no longer the one it opened with. */
  onQueryEdited?: () => void
}) {
  const accounts = useModel(sharedAccounts)
  const apps = useModel(sharedApps)
  const [query, setQuery] = useState(initialQuery)
  const [kind, setKind] = useState<string | null>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  useEffect(() => {
    if (!online) return
    void sharedAccounts.refresh()
    void sharedApps.refresh()
    void sharedApps.loadCatalog()
  }, [sharedAccounts, sharedApps, online])

  const editQuery = (next: string) => {
    setQuery(next)
    onQueryEdited?.()
  }
  const searching = query.trim() !== ''
  const allYours = yourApps(accounts, apps)
  const allOffers = offers(accounts, apps)
  const yours = searchApps(allYours, query)
  const found = searchApps(allOffers, query)
  const groups = groupOffers(allOffers)
  // The last of a kind connected: back to all of them.
  const chosen = groups.some((group) => group.category === kind) ? kind : null
  const loading = accounts.phase === 'loading' || apps.phase === 'loading'
  // A failed catalog is only worth a line when nothing else is offered.
  const catalogFailed = apps.catalogPhase === 'failed' && allOffers.length === 0
  const nothing = searching && yours.length === 0 && found.length === 0
  const detail = opened?.kind === 'account' ? accounts.connectors.find((connector) => connector.slug === opened.slug) : undefined
  const server = opened?.kind === 'server' ? apps.server(opened.name) : null

  if (!online && loading && allYours.length === 0 && allOffers.length === 0) return <Note role="status">The gateway is offline. Apps show here once it’s back.</Note>
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <SearchField label="Search apps" value={query} onChange={editQuery} />
        {!online && <Note role="status">The gateway is offline. You can look around, and change apps once it’s back.</Note>}
        <p role="status" className="sr-only">
          {searching && !loading ? `${yours.length + found.length} ${yours.length + found.length === 1 ? 'app' : 'apps'} found` : ''}
        </p>
      </div>

      <div inert={!online} className={cn('flex flex-col gap-6', !online && 'opacity-60')}>
        {(!searching || yours.length > 0) && (
          <HubSection title="Your apps">
            {apps.needsApply && (
              <div className="rounded-2xl border border-border bg-surface">
                <ApplyNote list={apps} agentName={botName} />
              </div>
            )}
            {yours.length > 0 && (
              <AppTiles>
                {yours.map((item) => (
                  <YourTile key={item.key} item={item} accounts={accounts} apps={apps} open={setOpened} />
                ))}
              </AppTiles>
            )}
            {loading && yours.length === 0 && <AppTilesLoading label="Loading apps" />}
            {!loading && allYours.length === 0 && apps.phase === 'ready' && accounts.phase !== 'failed' && <Note>No apps yet. Connect one below, and {botName} can use it in chat.</Note>}
            {apps.phase === 'failed' && <Failure words={`${botName}’s MCP servers didn’t load. ${apps.failure ?? ''}`} retry={() => apps.refresh()} />}
            <Messages list={apps} />
            <Messages list={accounts} />
          </HubSection>
        )}

        {accounts.phase === 'failed' && <Failure words={`The accounts you can connect didn’t load. ${accounts.failure ?? ''}`} retry={() => accounts.refresh()} />}

        {(searching ? found.length > 0 : allOffers.length > 0 || accounts.phase !== 'failed') && (
          <HubSection title="Discover">
            {!searching && groups.length > 1 && <Kinds kinds={groups.map((group) => group.category)} chosen={chosen} onChange={setKind} />}
            {searching ? (
              <Offers items={found} accounts={accounts} open={setOpened} />
            ) : (
              groups
                .filter((group) => chosen === null || group.category === chosen)
                .map((group) => (
                  <OfferGroupView
                    key={group.category ?? ''}
                    title={groups.length === 1 && group.category === null ? null : (group.category ?? 'More')}
                    items={group.offers}
                    limit={chosen !== null ? Infinity : groups.length === 1 ? shownOfAll : shownOfKind}
                    accounts={accounts}
                    open={setOpened}
                  />
                ))
            )}
            {accounts.phase === 'loading' && !searching && allOffers.length === 0 && <AppTilesLoading label="Loading apps to connect" count={6} />}
            {accounts.phase === 'unavailable' && !searching && (
              <Note>Hermes offers no hosted accounts for {botName}. They need a Nous Portal sign-in on the gateway. MCP servers work without one.</Note>
            )}
            {accounts.phase === 'ready' && !searching && allOffers.length === 0 && !catalogFailed && <Note>{botName} already has everything Hermes offers.</Note>}
            {catalogFailed && <Failure words={`Hermes’s catalog didn’t load. ${apps.catalogFailure ?? ''}`} retry={() => apps.loadCatalog()} />}
          </HubSection>
        )}

        {nothing && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-8 text-center">
            <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{loading ? 'Still loading apps…' : <>No apps match “<bdi>{query.trim()}</bdi>”.</>}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => editQuery('')}>
              Clear Search
            </Button>
          </div>
        )}

        <AppTiles>
          <AppTile service="" icon={Plus} title="Add your own app" detail="An MCP server, by address or as a program on the gateway" onOpen={() => setOpened({ kind: 'add', entry: null })} />
        </AppTiles>
      </div>

      {detail && <ConnectorDetail key={detail.slug} list={accounts} connector={detail} agentName={botName} close={() => setOpened(null)} />}
      {server && <AppDetail key={server.name} list={apps} server={server} agentName={botName} close={() => setOpened(null)} />}
      {opened?.kind === 'add' && (
        <AppAdd
          list={apps}
          connectorNames={connectorNames(accounts)}
          start={opened.entry ?? 'custom'}
          // A server just added that wants signing in opens next.
          close={(signInNext) => setOpened(signInNext ? { kind: 'server', name: signInNext } : null)}
        />
      )}
    </div>
  )
}

function YourTile({ item, accounts, apps, open }: { item: YourApp; accounts: ConnectorList; apps: MCPServerList; open: (what: Opened) => void }) {
  if (item.kind === 'server') {
    const { server } = item
    return (
      <AppTile
        {...tileOf(item)}
        icon={appIcon(server)}
        // Told apart from an account with the same name.
        label={`${item.title} app details`}
        quiet={!server.enabled}
        onOpen={() => open({ kind: 'server', name: server.name })}
      >
        {!isFromPlugin(server) && <RowSwitch label={`Use ${item.title}`} checked={server.enabled} onChange={(on) => void apps.setEnabled(on, server)} />}
      </AppTile>
    )
  }
  const { connector } = item
  const connecting = accounts.connecting.has(connector.slug)
  // With several accounts, which one needs it is in its sheet.
  const reconnects = accountCount(connector) <= 1 && (!connector.isConnected || lapsedAccounts(connector) > 0)
  return (
    <AppTile {...tileOf(item)} label={`${connector.name} details`} onOpen={() => open({ kind: 'account', slug: connector.slug })}>
      {accounts.disconnecting.has(connector.slug) ? (
        <LoaderCircle className="size-4 animate-spin text-secondary-ink" role="status" aria-label={`Disconnecting ${connector.name}`} />
      ) : (
        (connecting || reconnects) && <ConnectButton connector={connector} list={accounts} title="Reconnect" />
      )}
    </AppTile>
  )
}

const tileOf = ({ service, title, detail, isProblem }: YourApp | Offer) => ({ service, title, detail, isProblem })

function Offers({ items, accounts, open }: { items: Offer[]; accounts: ConnectorList; open: (what: Opened) => void }) {
  return (
    <AppTiles>
      {items.map((item) => {
        if (item.kind === 'account') {
          return (
            <AppTile key={item.key} {...tileOf(item)} label={`${item.title} details`} onOpen={() => open({ kind: 'account', slug: item.connector.slug })}>
              <ConnectButton connector={item.connector} list={accounts} variant="secondary" />
            </AppTile>
          )
        }
        const add = () => open({ kind: 'add', entry: item.entry })
        return (
          <AppTile key={item.key} {...tileOf(item)} label={`${item.title} details`} onOpen={add}>
            <Button type="button" variant="secondary" size="xs" className="pointer-coarse:h-9 pointer-coarse:px-3" aria-label={`Add ${item.title}`} onClick={add}>
              Add
            </Button>
          </AppTile>
        )
      })}
    </AppTiles>
  )
}

function OfferGroupView({ title, items, limit, ...rest }: { title: string | null; items: Offer[]; limit: number; accounts: ConnectorList; open: (what: Opened) => void }) {
  const [showsAll, setShowsAll] = useState(false)
  // One being connected stays in sight.
  const shown = showsAll ? items : items.filter((item, index) => index < limit || (item.kind === 'account' && rest.accounts.connecting.has(item.connector.slug)))
  return (
    <div className="flex flex-col gap-2">
      {title && <h4 className="px-1 text-[13px] text-secondary-ink">{title}</h4>}
      <Offers items={shown} {...rest} />
      {items.length > limit && (
        <Button type="button" variant="ghost" size="sm" className="self-start" aria-expanded={showsAll} aria-label={title ? `${showsAll ? 'Show fewer' : `Show all ${items.length}`} in ${title}` : undefined} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? 'Show Fewer' : `Show All ${items.length}`}
        </Button>
      )}
    </div>
  )
}

/** The kinds as buttons that wrap. `null` among them has no kind of its own, so only All shows it. */
function Kinds({ kinds, chosen, onChange }: { kinds: Array<string | null>; chosen: string | null; onChange: (kind: string | null) => void }) {
  return (
    <div role="group" aria-label="Kind of app" className="flex flex-wrap gap-1.5">
      {[null, ...kinds.filter((kind) => kind !== null)].map((kind) => (
        <button
          key={kind ?? ''}
          type="button"
          aria-pressed={chosen === kind}
          onClick={() => onChange(kind)}
          className={cn(
            'min-h-8 cursor-pointer rounded-full border px-3 text-[12.5px] outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:px-4',
            chosen === kind ? 'border-transparent bg-primary text-primary-foreground' : 'border-border text-secondary-ink hover:bg-selection hover:text-ink'
          )}
        >
          {kind ?? 'All'}
        </button>
      ))}
    </div>
  )
}

function HubSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="px-1 text-[15px] font-semibold text-ink">
        {title}
      </h3>
      {children}
    </section>
  )
}

function Note({ children, role }: { children: ReactNode; role?: 'status' }) {
  return (
    <p role={role} className="px-1 text-[13px] leading-snug text-secondary-ink">
      {children}
    </p>
  )
}

function Messages({ list }: { list: { notice: string | null; problem: string | null } }) {
  return (
    <>
      {list.notice && <Note role="status">{list.notice}</Note>}
      {list.problem && (
        <p role="alert" className="px-1 text-[13px] leading-snug text-danger">
          {list.problem}
        </p>
      )}
    </>
  )
}

function Failure({ words, retry }: { words: string; retry: () => Promise<void> }) {
  const [trying, setTrying] = useState(false)
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-3.5 py-3">
      <p className="min-w-40 flex-1 text-[13px] leading-snug text-danger">{words.trim()}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={trying}
        onClick={async () => {
          setTrying(true)
          await retry()
          setTrying(false)
        }}
      >
        {trying ? 'Trying…' : 'Try Again'}
      </Button>
    </div>
  )
}
