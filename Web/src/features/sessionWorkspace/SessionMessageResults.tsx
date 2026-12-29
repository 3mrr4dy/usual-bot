/** Under the sessions a search found by name: a quiet way to search what was said in them, then those messages. */
import { LoaderCircle, MessageSquare, MessageSquareText, PanelTop } from 'lucide-react'
import { useRef } from 'react'
import { ContextMenuEntries, type MenuEntry } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Highlight } from '@/features/search/Highlight'
import { SearchOlder } from '@/features/search/SearchOlder'
import { searchWords } from '@/lib/arabicSearch'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { WorkspaceRow } from '@/model/chat/workspace'
import { openHandlers } from './openSession'
import { textButton } from './sessionLook'
import type { SessionMessageHit, SessionMessageSearch } from './useSessionMessageSearch'

interface Props {
  search: SessionMessageSearch
  /** Sessions show above these, so they need a heading. */
  below: boolean
  /** Some of those sessions match, so an empty result speaks only for messages. */
  sessionsMatch: boolean
  /** The open session, when only its row here says so. */
  selected: string | null
  /** A profile's name, when it isn't the usual one. */
  profileOf: (row: WorkspaceRow) => string
  onOpen: (id: string) => void
  onOpenTab?: (id: string) => void
}

export function SessionMessageResults({ search, below, sessionsMatch, selected, profileOf, onOpen, onOpenTab }: Props) {
  const root = useRef<HTMLElement>(null)
  const { term, on, searching, failed, hits, limits, older } = search
  const words = searchWords(term)
  // The button pressed goes away: the keyboard's place stays here.
  const press = (action: () => void) => () => {
    root.current?.focus({ preventScroll: true })
    action()
  }
  const count = `${hits.length} ${hits.length === 1 ? 'session has' : 'sessions have'} matching messages`
  return (
    <section ref={root} tabIndex={-1} aria-label="Messages" className={cn('outline-none', below ? 'mt-3' : 'mt-2')}>
      {!on ? (
        <button
          type="button"
          onClick={press(search.start)}
          className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-[10px] px-3 text-start text-[13px] text-secondary-ink outline-none hover:bg-ink/4 hover:text-ink focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-colors motion-safe:duration-100 pointer-coarse:min-h-11 pointer-coarse:text-[15px]"
        >
          <MessageSquareText size={15} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          Search messages
        </button>
      ) : below && (
        <h3 className="px-3 pt-1 pb-1.5 text-[12px] text-secondary-ink">Messages</h3>
      )}
      <div className="flex items-center gap-2 px-3 text-[13px] text-secondary-ink">
        {searching && <LoaderCircle size={14} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />}
        <span role="status" className={hits.length ? 'sr-only' : 'min-w-0 flex-1'}>
          {!on ? '' : searching ? 'Searching messages…' : failed ? 'Couldn’t search messages.' : hits.length ? count : sessionsMatch ? 'No matching messages' : 'No matching sessions or messages'}
        </span>
        {searching && <button type="button" onClick={press(search.stop)} className={textButton}>Stop</button>}
        {failed && <button type="button" onClick={press(search.start)} className={textButton}>Try again</button>}
      </div>
      {hits.length > 0 && (
        <div className="session-fade">
          {hits.map(hit => <Hit key={hit.row.id} hit={hit} active={hit.row.id === selected} words={words} profile={profileOf(hit.row)} onOpen={onOpen} onOpenTab={onOpenTab} />)}
        </div>
      )}
      {limits.map(limit => <p key={limit} dir="auto" className="px-3 pt-2 text-[12px] leading-4 wrap-anywhere text-secondary-ink">{limit}</p>)}
      <SearchOlder older={older} noun="session" className="px-3 pt-1" />
    </section>
  )
}

function Hit({ hit, active, words, profile, onOpen, onOpenTab }: { hit: SessionMessageHit; active: boolean; words: string[]; profile: string } & Pick<Props, 'onOpen' | 'onOpenTab'>) {
  const { row } = hit
  const title = row.title.trim() || 'Untitled session'
  const snippet = hit.snippet.replace(/\s+/g, ' ').trim()
  const you = hit.author === 'you'
  const open = () => onOpen(row.id)
  const openTab = onOpenTab && (() => onOpenTab(row.id))
  const button = (
    <button
      type="button"
      data-session-hit={row.id}
      aria-label={`Open session: ${title}. Message: ${you ? 'You: ' : ''}${snippet}`}
      aria-current={active ? 'true' : undefined}
      aria-description={[row.archived && 'Archived', profile && `Profile: ${profile}`].filter(Boolean).join('. ') || undefined}
      {...openHandlers(open, openTab)}
      className={cn('mb-px flex w-full cursor-pointer touch-manipulation flex-col items-start gap-0.5 rounded-[10px] px-3 py-1.5 text-start outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-colors motion-safe:duration-100 pointer-coarse:py-2.5', active ? 'bg-selection' : 'hover:bg-ink/4 data-[state=open]:bg-ink/4')}
    >
      <span dir={textDirection(title)} className="max-w-full truncate text-[17px] leading-[25px] text-ink sm:text-[14px] sm:leading-[20px]">{title}</span>
      {/* Its own language's side, though the row starts at the list's. */}
      <span dir={textDirection(snippet)} className="flex w-full gap-1.5 text-start text-[14px] leading-5 text-secondary-ink sm:text-[12px] sm:leading-[17px]">
        {/* Boxes of their own with a gap between: a space at the join of two directions can vanish. */}
        {you && <span dir="ltr" className="shrink-0">You:</span>}
        <span dir={textDirection(snippet)} className="line-clamp-2 min-w-0 wrap-anywhere"><Highlight text={snippet} words={words} /></span>
      </span>
      {profile && <bdi className="max-w-full truncate text-[12px] leading-4 text-secondary-ink">{profile}</bdi>}
    </button>
  )
  if (!openTab) return button
  const entries: MenuEntry[] = [
    { kind: 'item', label: 'Open', icon: MessageSquare, onSelect: open },
    { kind: 'item', label: 'Open in new tab', icon: PanelTop, onSelect: openTab }
  ]
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
      <ContextMenuContent><ContextMenuEntries entries={entries} /></ContextMenuContent>
    </ContextMenu>
  )
}
