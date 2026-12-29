/**
 * Port of UsualUI/Profile/ConnectorsSection.swift: the apps the Bot reaches through your Nous
 * Portal account (Hermes's hosted connectors), on the Apps page under its MCP servers. Shown only
 * when the gateway offers them. The Apps page loads it: a section can be empty, with nothing to
 * hang a load on. Hermes offers dozens: what's connected comes first, then a few, with a search and
 * a filter by kind for the rest.
 */
import { ChevronRight, LoaderCircle } from 'lucide-react'
import { useId, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchField } from '@/features/settings/SearchField'
import { matchesSearch } from '@/features/settings/settingsIndex'
import { useModel } from '@/model/observable'
import type { Connector, ConnectorList } from '@/model/apps/ConnectorList'
import { ProfileFailure, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { accountCount, ConnectButton, connectorStatus, lapsedAccounts } from '@/features/apps/ConnectorConnect'
import { ConnectorDetail } from '@/features/apps/ConnectorDetail'

const shownAtFirst = 8
const everything = 'all'
const connectedOnly = 'connected'

/** Hermes's name for a kind of app, such as `developer-tools`, as words. */
function categoryName(category: string): string {
  const words = category.replace(/[-_]+/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function ConnectorsSection({ list: shared, agentName, initialQuery = '', onQueryEdited }: { list: ConnectorList; agentName: string; /** Searches for this as it opens. */ initialQuery?: string; /** The search is no longer the one it opened with. */ onQueryEdited?: () => void }) {
  const list = useModel(shared)
  const [query, setQuery] = useState(initialQuery)
  const [openedOnSearch] = useState(initialQuery !== '')
  const editQuery = (next: string) => {
    setQuery(next)
    onQueryEdited?.()
  }
  const [filter, setFilter] = useState(everything)
  const [showsAll, setShowsAll] = useState(false)
  // Kept here, not in the row: a search or a new order can take the row away under its sheet.
  const [opened, setOpened] = useState<string | null>(null)
  if (list.phase === 'loading' || list.phase === 'unavailable') return null
  if (list.phase === 'failed') {
    return (
      <ProfileSection title="Connected accounts">
        <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />
      </ProfileSection>
    )
  }
  const all = list.connectors
  const detail = all.find((connector) => connector.slug === opened)
  const comesFirst = (connector: Connector) => connector.isConnected || (connector.statusReason !== undefined && connector.accountIds.length > 0) || list.connecting.has(connector.slug)
  const ordered = [...all.filter(comesFirst), ...all.filter((connector) => !comesFirst(connector))]
  const categories = [...new Set(all.flatMap((connector) => connector.category ?? []))].sort((a, b) => a.localeCompare(b))
  const connected = all.filter((connector) => connector.isConnected).length
  const found = ordered.filter(
    (connector) =>
      (filter === everything || (filter === connectedOnly ? connector.isConnected : `category:${connector.category}` === filter)) &&
      matchesSearch(query, connector.name, connector.slug, connector.summary, connector.category)
  )
  const narrowed = query.trim() !== '' || filter !== everything
  const shown = showsAll || narrowed ? found : found.slice(0, Math.max(shownAtFirst, all.filter(comesFirst).length))
  return (
    <div className="flex flex-col gap-3">
      {/* Opened on a search, it stays however short the list, so the search can be cleared. */}
      {(all.length > shownAtFirst || narrowed || openedOnSearch) && (
        <div className="flex flex-wrap gap-2">
          <SearchField label="Search accounts" value={query} onChange={editQuery} className="min-w-40 flex-1" />
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger aria-label="Show" className="h-[38px]! max-w-full rounded-xl pointer-coarse:h-11!">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value={everything}>All</SelectItem>
              <SelectItem value={connectedOnly}>Connected</SelectItem>
              {categories.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Kind</SelectLabel>
                  {categories.map((category) => (
                    <SelectItem key={category} value={`category:${category}`}>
                      {categoryName(category)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        </div>
      )}
      <ProfileSection
        title={all.length > 0 ? `Connected accounts · ${connected} of ${all.length}` : 'Connected accounts'}
        footer={`These sign in through your Nous Portal account, which Hermes uses for ${agentName}. ${agentName} can also ask to connect one from the chat.`}
      >
        {all.length === 0 && <ProfileNote>No apps to connect yet.</ProfileNote>}
        {all.length > 0 && found.length === 0 && (
          <ProfileNote>{query.trim() ? `No accounts match “${query.trim()}”.` : filter === connectedOnly ? 'No accounts connected yet.' : 'No accounts of this kind.'}</ProfileNote>
        )}
        {shown.map((connector) => (
          <ConnectorRow key={connector.slug} connector={connector} list={list} open={() => setOpened(connector.slug)} />
        ))}
        {narrowed && found.length < all.length && (
          <div className="px-2 py-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                editQuery('')
                setFilter(everything)
              }}
            >
              Clear Search and Filter
            </Button>
          </div>
        )}
        {shown.length < found.length && (
          <div className="px-2 py-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowsAll(true)}>
              Show All {found.length} Accounts
            </Button>
          </div>
        )}
        {list.notice && <ProfileNote>{list.notice}</ProfileNote>}
        {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
      </ProfileSection>
      {detail && <ConnectorDetail key={detail.slug} list={list} connector={detail} agentName={agentName} close={() => setOpened(null)} />}
    </div>
  )
}

function ConnectorRow({ connector, list, open }: { connector: Connector; list: ConnectorList; open: () => void }) {
  const statusId = useId()
  const [confirming, setConfirming] = useState(false)
  /** The one account the question is about: another could join it while the question is open. */
  const [asked, setAsked] = useState<string | null>(null)
  const status = connectorStatus(list, connector)
  const connecting = list.connecting.get(connector.slug)
  const busy = connecting?.kind === 'starting' || connecting?.kind === 'waiting'
  const several = accountCount(connector) > 1
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      {/* Its own button, so Connect beside it doesn't open the sheet too. */}
      <button
        type="button"
        onClick={open}
        aria-label={`${connector.name} details`}
        aria-describedby={status.words ? statusId : undefined}
        className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-selection text-[13px] font-semibold text-ink" aria-hidden="true">
          {connector.name.charAt(0)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1 text-[14px] text-ink">
            <span className="truncate">{connector.name}</span>
            <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink transition-colors duration-100 group-hover:text-ink rtl:-scale-x-100" />
          </span>
          {/* A problem shows whole: it says what to do next. */}
          {status.words && (
            <span id={statusId} className={`text-[12.5px] ${status.isProblem ? 'text-danger' : 'line-clamp-2 text-secondary-ink'}`}>
              {status.words}
            </span>
          )}
        </span>
      </button>
      {list.disconnecting.has(connector.slug) ? (
        <LoaderCircle className="size-4 animate-spin text-secondary-ink" role="status" aria-label={`Disconnecting ${connector.name}`} />
      ) : !connector.isConnected || busy ? (
        <ConnectButton connector={connector} list={list} />
      ) : !several && lapsedAccounts(connector) > 0 ? (
        <ConnectButton connector={connector} list={list} title="Reconnect" />
      ) : several || !connector.accounts?.length ? (
        <Button type="button" variant="outline" size="xs" onClick={open} aria-label={`Manage ${connector.name}`}>
          Manage
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => {
            setAsked(connector.accounts?.[0]?.id ?? null)
            setConfirming(true)
          }}
          aria-label={`Disconnect ${connector.name}`}
        >
          Disconnect
        </Button>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {connector.name}?</AlertDialogTitle>
            <AlertDialogDescription>The account is removed from your Nous Portal, so every Bot that uses it loses it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-on-color hover:bg-danger/90"
              onClick={() => {
                if (asked && connector.accountIds.includes(asked)) void list.disconnectAccount(connector, asked)
                else open()
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
