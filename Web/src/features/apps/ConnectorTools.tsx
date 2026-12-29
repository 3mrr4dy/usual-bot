/** What a hosted app's tools can do, grouped by what they do to your things. Asked for as its sheet opens, before it's connected too. */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SheetSection } from '@/features/profile/SheetForm'
import { SearchField } from '@/features/settings/SearchField'
import { matchesSearch } from '@/features/settings/settingsIndex'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import type { Connector, ConnectorCatalog, ConnectorList, ConnectorTool } from '@/model/apps/ConnectorList'

const facets: Array<{ id: ConnectorTool['facet']; title: string }> = [
  { id: 'read', title: 'Reads only' },
  { id: 'write', title: 'Can change things' },
  { id: 'destructive', title: 'Can delete or overwrite' },
  { id: 'unclassified', title: 'Not said what it does' }
]
const shownAtFirst = 6

export function ConnectorTools({ list, connector }: { list: ConnectorList; connector: Connector }) {
  const [attempt, setAttempt] = useState(0)
  const [connectedAtFirst] = useState(connector.isConnected)
  const [catalog, setCatalog] = useState<ConnectorCatalog | null>(null)
  const [answer, setAnswer] = useState<{ asked: string; error: string | null } | null>(null)
  const [query, setQuery] = useState('')
  // Connecting asks again: some apps name their tools only to an account.
  const asked = `${connector.isConnected}/${attempt}`
  const loading = answer?.asked !== asked
  const error = loading ? null : answer.error

  useEffect(() => {
    let left = false
    list.loadTools(connector, attempt > 0 || connector.isConnected !== connectedAtFirst).then(
      (loaded) => {
        if (left) return
        setCatalog(loaded)
        setAnswer({ asked, error: null })
      },
      (reason: unknown) => {
        if (!left) setAnswer({ asked, error: reason instanceof Error && reason.message ? reason.message : 'Its tools didn’t load. Try again.' })
      }
    )
    return () => {
      left = true
    }
    // `asked` says when to ask again; the connector itself is a new object with every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, connector.slug, asked])

  const tools = catalog?.tools ?? []
  const found = tools.filter((tool) => matchesSearch(query, tool.name, tool.slug, tool.description))
  const again = (title: string) => (
    <Button type="button" variant="outline" size="sm" className="self-start" aria-disabled={loading} onClick={() => !loading && setAttempt(attempt + 1)}>
      {loading && catalog ? 'Checking…' : title}
    </Button>
  )
  return (
    <SheetSection title={tools.length > 0 ? `Tools · ${tools.length}` : 'Tools'}>
      {loading && !catalog && (
        <div className="rounded-xl border border-border bg-surface">
          <SettingsSkeleton label={`Loading ${connector.name}’s tools`} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] leading-snug text-danger">
          {error}
        </p>
      )}
      {!loading && !error && catalog && tools.length === 0 && <p className="text-[13px] text-secondary-ink">Hermes lists no tools for {connector.name}.</p>}
      {!loading && tools.length === 0 && !connector.isConnected && (
        <p className="text-[13px] leading-snug text-secondary-ink">Some apps name their tools only once connected. Connect {connector.name} above, and this checks again.</p>
      )}
      {!loading && catalog?.stale && tools.length > 0 && <p className="text-[12.5px] leading-snug text-needs-you-ink">This list was saved earlier and may be out of date.</p>}
      {tools.length > shownAtFirst && (
        // Return would press the sheet's Done.
        <div onKeyDown={(event) => event.key === 'Enter' && event.target instanceof HTMLInputElement && event.preventDefault()}>
          <SearchField label="Search tools" value={query} onChange={setQuery} />
        </div>
      )}
      {tools.length > 0 && found.length === 0 && (
        <p role="status" className="text-[13px] text-secondary-ink">
          No tools match “{query.trim()}”.
        </p>
      )}
      {facets.map(({ id, title }) => {
        const group = found.filter((tool) => tool.facet === id)
        return group.length > 0 && <ToolGroup key={id} title={title} tools={group} />
      })}
      {(error || (catalog && (catalog.stale || tools.length === 0))) && again(error ? 'Try Again' : 'Check Again')}
    </SheetSection>
  )
}

function ToolGroup({ title, tools }: { title: string; tools: ConnectorTool[] }) {
  const [showsAll, setShowsAll] = useState(false)
  const shown = showsAll ? tools : tools.slice(0, shownAtFirst)
  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <h4 className="text-[13px] font-medium text-ink">
        {title} <span className="font-normal text-secondary-ink">{tools.length}</span>
      </h4>
      <div className="rounded-xl border border-border bg-surface">
        <ul className="flex flex-col divide-y divide-border">
          {shown.map((tool) => (
            <li key={tool.slug} className="flex flex-col gap-0.5 px-3.5 py-2">
              <span className="flex items-baseline gap-2">
                <span dir="auto" className="min-w-0 text-[13.5px] [overflow-wrap:anywhere] text-ink">
                  {tool.name}
                </span>
                {tool.deprecated && <span className="shrink-0 text-[11.5px] text-needs-you-ink">Being retired</span>}
              </span>
              {tool.description && (
                <span dir="auto" className="line-clamp-2 text-[12.5px] leading-snug text-secondary-ink">
                  {tool.description}
                </span>
              )}
            </li>
          ))}
        </ul>
        {shown.length < tools.length && (
          <div className="border-t border-border px-2 py-1">
            <Button type="button" variant="ghost" size="sm" aria-label={`Show all ${tools.length}: ${title}`} onClick={() => setShowsAll(true)}>
              Show All {tools.length}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
