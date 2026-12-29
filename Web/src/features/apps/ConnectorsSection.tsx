/**
 * Port of UsualUI/Profile/ConnectorsSection.swift: the apps the Bot reaches through your Nous
 * Portal account (Hermes's hosted connectors), on the Apps page under its MCP servers. Shown only
 * when the gateway offers them. The Apps page loads it: a section can be empty, with nothing to
 * hang a load on. Hermes offers dozens: what's connected comes first, then a few, with a search and
 * a filter by kind for the rest.
 */
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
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
import { openSignInPage } from '@/features/apps/signInPage'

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
  if (list.phase === 'loading' || list.phase === 'unavailable') return null
  if (list.phase === 'failed') {
    return (
      <ProfileSection title="Connected accounts">
        <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />
      </ProfileSection>
    )
  }
  const all = list.connectors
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
          <ConnectorRow key={connector.slug} connector={connector} list={list} />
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
    </div>
  )
}

function ConnectorRow({ connector, list }: { connector: Connector; list: ConnectorList }) {
  const [confirming, setConfirming] = useState(false)
  const connecting = list.connecting.get(connector.slug)
  const isProblem = connecting?.kind === 'failed' || (connector.statusReason !== undefined && !connector.isConnected)
  const status =
    connecting?.kind === 'starting'
      ? 'Getting the sign-in page…'
      : connecting?.kind === 'waiting'
        ? 'Waiting for you to finish signing in…'
        : connecting?.kind === 'failed'
          ? connecting.message
          : connector.isConnected
            ? 'Connected'
            : (connector.statusReason ?? connector.summary)
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-selection text-[13px] font-semibold text-ink" aria-hidden="true">
        {connector.name.charAt(0)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[14px] text-ink">{connector.name}</span>
        {/* A problem shows whole: it says what to do next. */}
        {status && <span className={`text-[12.5px] ${isProblem ? 'text-danger' : 'line-clamp-2 text-secondary-ink'}`}>{status}</span>}
      </span>
      {connecting?.kind === 'starting' || list.disconnecting.has(connector.slug) ? (
        <LoaderCircle
          className="size-4 animate-spin text-secondary-ink"
          role="status"
          aria-label={connecting ? `Connecting ${connector.name}` : `Disconnecting ${connector.name}`}
        />
      ) : connecting?.kind === 'waiting' ? (
        <Button type="button" variant="outline" size="xs" onClick={() => void list.cancelConnecting(connector)} aria-label={`Stop connecting ${connector.name}`}>
          Stop
        </Button>
      ) : connector.isConnected ? (
        <Button type="button" variant="outline" size="xs" onClick={() => setConfirming(true)} aria-label={`Disconnect ${connector.name}`}>
          Disconnect
        </Button>
      ) : (
        <Button
          type="button"
          size="xs"
          aria-label={`Connect ${connector.name}`}
          onClick={() => {
            // The demo opens no page.
            const open = list.isDemo ? () => undefined : openSignInPage()
            void list.connect(connector, open)
          }}
        >
          Connect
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
            <AlertDialogAction className="bg-danger text-on-color hover:bg-danger/90" onClick={() => void list.disconnect(connector)}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
